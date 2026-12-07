import { useEffect, useRef } from "react";

/**
 * Liquid Glass: renders the real desktop behind the notch through a refractive glass shader.
 *
 * Why a screen capture: in a transparent Electron window, CSS backdrop-filter only sees the page's own
 * pixels, never the desktop behind it. So we capture the display (on-device, never stored or sent) and
 * draw the region under the notch in WebGL with edge refraction, frosted blur, chromatic dispersion,
 * specular rim light and a tint that adapts to how bright the background is.
 *
 * The notch window is excluded from capture (WDA_EXCLUDEFROMCAPTURE), so the glass never sees itself.
 */

interface Geometry {
  display: { x: number; y: number; width: number; height: number };
  window: { x: number; y: number; width: number; height: number };
}

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_texSize;   // capture size in px
uniform vec4 u_rect;      // notch rect inside the capture, px (x, y, w, h)
uniform vec2 u_size;      // canvas size, px
uniform float u_radius;   // bottom corner radius, canvas px
uniform float u_dpr;
uniform float u_level;    // voice level 0..1
uniform vec3 u_accent;
uniform float u_tint;     // base darkening for legibility
varying vec2 v_uv;

// Rounded box whose top edge sits above the canvas: the notch hangs from the screen edge,
// so only the sides and bottom are glass edges.
float sdShape(vec2 p) {
  float r = u_radius;
  vec2 center = vec2(u_size.x * 0.5, (u_size.y - 2.0 * r) * 0.5);
  vec2 halfSize = vec2(u_size.x * 0.5, (u_size.y + 2.0 * r) * 0.5);
  vec2 q = abs(p - center) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 sampleAt(vec2 canvasPx) {
  vec2 px = u_rect.xy + canvasPx / u_size * u_rect.zw;
  return texture2D(u_tex, clamp(px / u_texSize, vec2(0.001), vec2(0.999))).rgb;
}

// 12-tap disc blur for the frosted look.
vec3 frosted(vec2 p, float radius) {
  vec3 acc = sampleAt(p);
  const float GOLDEN = 2.39996;
  for (int i = 1; i < 12; i++) {
    float fi = float(i);
    float r = sqrt(fi / 11.0) * radius;
    float a = fi * GOLDEN;
    acc += sampleAt(p + vec2(cos(a), sin(a)) * r);
  }
  return acc / 12.0;
}

void main() {
  vec2 p = v_uv * u_size;
  float d = sdShape(p);
  float depth = max(-d, 0.0);

  // Surface normal from the distance field.
  vec2 e = vec2(1.0, 0.0);
  vec2 n = normalize(vec2(sdShape(p + e.xy) - sdShape(p - e.xy), sdShape(p + e.yx) - sdShape(p - e.yx)) + 1e-5);

  // Light bending: near the rim the glass pulls in light from beyond the edge (a thick convex bezel),
  // and the body magnifies slightly toward the centre.
  float bezel = 22.0 * u_dpr;
  float t = clamp(1.0 - depth / bezel, 0.0, 1.0);
  float bend = pow(t, 2.6) * 26.0 * u_dpr;
  vec2 zoom = (p - u_size * 0.5) * -0.035;
  vec2 offset = n * bend + zoom;

  // Chromatic dispersion grows toward the edge.
  float disp = 1.0 + 0.09 * t;
  float blur = 7.0 * u_dpr;
  vec3 col;
  col.r = frosted(p + offset * disp, blur).r;
  col.g = frosted(p + offset, blur).g;
  col.b = frosted(p + offset / disp, blur).b;

  // Vibrancy + adaptive tint: brighter backdrops get more tint so white text stays readable.
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 1.25);
  float tint = clamp(u_tint + lum * 0.38, 0.0, 0.86);
  col = mix(col, vec3(0.035, 0.035, 0.05), tint);

  // Specular rim: a crisp key light from the top-left and a soft bounce from below.
  float rim = exp(-depth / (1.4 * u_dpr));
  float key = pow(max(dot(n, normalize(vec2(-0.55, -0.85))), 0.0), 1.4);
  float bounce = pow(max(dot(n, normalize(vec2(0.35, 0.94))), 0.0), 2.0);
  col += rim * (0.10 + 0.55 * key + 0.22 * bounce);
  // Inner bezel sheen.
  col += pow(t, 5.0) * 0.06;
  // The voice glow lights the glass from inside, strongest along the bottom rim.
  float bottom = smoothstep(u_size.y * 0.35, u_size.y, p.y);
  col += u_accent * u_level * (0.55 * rim + 0.35 * pow(t, 2.0) * bottom);

  gl_FragColor = vec4(col, 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
  return s;
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [1, 0.7, 0.28];
}

export function LiquidGlass({
  radius,
  idle,
  opacity,
  getLevel,
  onUnavailable,
}: {
  radius: number;
  idle: boolean;
  opacity: number;
  getLevel(): number;
  onUnavailable(): void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ radius, idle, opacity, getLevel });
  live.current = { radius, idle, opacity, getLevel };
  const streamRef = useRef<MediaStream | null>(null);

  // Capture a calmer frame rate while idle to save power.
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    void track?.applyConstraints({ frameRate: idle ? 12 : 30 }).catch(() => {});
  }, [idle]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl", { premultipliedAlpha: false, antialias: false, alpha: false });
    if (!gl) {
      onUnavailable();
      return;
    }
    let disposed = false;
    let raf = 0;
    let geometry: Geometry | null = null;
    let newFrame = false;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;

    // ----- GL setup -----
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const U = {
      texSize: u("u_texSize"),
      rect: u("u_rect"),
      size: u("u_size"),
      radius: u("u_radius"),
      dpr: u("u_dpr"),
      level: u("u_level"),
      accent: u("u_accent"),
      tint: u("u_tint"),
    };

    const offGeometry = window.notch.notch.onGeometry((g) => (geometry = g));
    void window.notch.notch.geometry().then((g) => (geometry = g));

    const onFrame = () => {
      newFrame = true;
      if (!disposed) video.requestVideoFrameCallback(onFrame);
    };

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: live.current.idle ? 12 : 30, width: { max: 1600 } },
          audio: false,
        });
        if (disposed) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        video.requestVideoFrameCallback(onFrame);
        raf = requestAnimationFrame(draw);
      } catch {
        if (!disposed) onUnavailable();
      }
    };

    const draw = () => {
      if (disposed) return;
      raf = requestAnimationFrame(draw);
      const parent = canvas.parentElement;
      if (!parent || !geometry || !video.videoWidth) return;
      const dpr = window.devicePixelRatio || 1;
      const r = parent.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      if (newFrame) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
        newFrame = false;
      }
      // Notch rect in display coordinates (DIP), then in capture pixels.
      const { display, window: win } = geometry;
      const sx = video.videoWidth / display.width;
      const sy = video.videoHeight / display.height;
      const x = (win.x - display.x + r.left) * sx;
      const y = (win.y - display.y + r.top) * sy;
      gl.uniform2f(U.texSize, video.videoWidth, video.videoHeight);
      gl.uniform4f(U.rect, x, y, r.width * sx, r.height * sy);
      gl.uniform2f(U.size, w, h);
      gl.uniform1f(U.radius, live.current.radius * dpr);
      gl.uniform1f(U.dpr, dpr);
      gl.uniform1f(U.level, live.current.getLevel());
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent");
      gl.uniform3f(U.accent, ...hexToRgb(accent));
      // Opacity setting = how much the glass is tinted (lower opacity = clearer glass).
      gl.uniform1f(U.tint, 0.12 + 0.38 * live.current.opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    void start();

    // Stop capturing entirely while the notch is hidden.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        streamRef.current?.getTracks().forEach((t) => (t.enabled = false));
      } else {
        streamRef.current?.getTracks().forEach((t) => (t.enabled = true));
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      offGeometry();
      document.removeEventListener("visibilitychange", onVisibility);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      video.srcObject = null;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvasRef} className="liquid-glass" aria-hidden />;
}
