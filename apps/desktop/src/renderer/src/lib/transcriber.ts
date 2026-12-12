import { EventStreamCodec } from "@smithy/eventstream-codec";
import { fromUtf8, toUtf8 } from "@smithy/util-utf8";

/**
 * Live speech-to-text: microphone → AudioWorklet (16 kHz PCM) → Amazon Transcribe streaming WebSocket.
 * The server hands us a short-lived presigned URL, so no AWS credentials ever exist in the app.
 * Audio captured while the socket is still connecting is buffered, so the first words aren't lost.
 */

export type TranscriberState = "idle" | "starting" | "listening" | "stopping" | "error";

/** "mic" is the microphone; "system" is whatever the PC is playing (a call, even through headphones). */
export type AudioSource = "mic" | "system";

export interface TranscriberHandlers {
  onPartial?(text: string): void;
  onFinal?(text: string): void;
  onLevel?(level: number): void;
  onState?(state: TranscriberState): void;
  onError?(message: string): void;
}

const codec = new EventStreamCodec(toUtf8, fromUtf8);
const MAX_PREBUFFER_FRAMES = 60; // 6 s

function audioEvent(pcm: Uint8Array) {
  return codec.encode({
    headers: {
      ":message-type": { type: "string", value: "event" },
      ":event-type": { type: "string", value: "AudioEvent" },
      ":content-type": { type: "string", value: "application/octet-stream" },
    },
    body: pcm,
  });
}

function friendlyMicError(err: unknown, source: AudioSource = "mic"): string {
  const name = (err as DOMException)?.name;
  if (source === "system") {
    if ((err as Error)?.message?.startsWith("No system audio")) return (err as Error).message;
    if (name === "NotAllowedError" || name === "NotSupportedError" || name === "AbortError") return "Couldn't capture the PC's sound. System audio capture isn't available on this device.";
    return (err as Error)?.message || "Couldn't capture the PC's sound.";
  }
  if (name === "NotAllowedError") return "Microphone access is blocked. Allow it in Windows Settings → Privacy → Microphone.";
  if (name === "NotFoundError") return "No microphone found.";
  if (name === "NotReadableError") return "The microphone is busy in another app.";
  return (err as Error)?.message || "Couldn't start the microphone.";
}

export class Transcriber {
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private pending: Uint8Array[] = [];
  private state: TranscriberState = "idle";
  private closeTimer: number | undefined;

  constructor(
    private purpose: "dictation" | "prompter",
    private h: TranscriberHandlers,
    private source: AudioSource = "mic",
  ) {}

  get current() {
    return this.state;
  }

  private set(state: TranscriberState) {
    this.state = state;
    this.h.onState?.(state);
  }

  private fail(message: string) {
    this.h.onError?.(message);
    this.teardown();
    this.set("error");
  }

  async start() {
    if (this.state === "starting" || this.state === "listening") return;
    this.set("starting");
    this.pending = [];
    try {
      // Start the mic and fetch the presigned URL in parallel to minimise time-to-first-word.
      const [stream, session] = await Promise.all([this.openStream(), window.notch.ai.transcribeSession(this.purpose)]);
      if ((this.state as TranscriberState) !== "starting") {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.ctx = new AudioContext({ sampleRate: session.sampleRate });
      await this.ctx.audioWorklet.addModule(new URL("./pcm-worklet.js", document.baseURI).href);
      const source = this.ctx.createMediaStreamSource(stream);
      // System sound is stereo: mix it down to one channel so a voice panned to one side isn't lost.
      this.node = new AudioWorkletNode(this.ctx, "pcm-capture", this.source === "system" ? { channelCount: 1, channelCountMode: "explicit" } : undefined);
      this.node.port.onmessage = (e) => {
        const msg = e.data as { type: "pcm"; buffer: ArrayBuffer } | { type: "level"; value: number };
        if (msg.type === "level") this.h.onLevel?.(msg.value);
        else this.push(new Uint8Array(msg.buffer));
      };
      source.connect(this.node);

      const ws = new WebSocket(session.url);
      ws.binaryType = "arraybuffer";
      this.ws = ws;
      ws.onopen = () => {
        for (const f of this.pending) ws.send(audioEvent(f));
        this.pending = [];
        if (this.state === "starting") this.set("listening");
      };
      ws.onmessage = (e) => this.onMessage(e.data as ArrayBuffer);
      ws.onerror = () => {
        if (this.state !== "stopping") this.fail("Lost connection to the speech service.");
      };
      ws.onclose = () => {
        if (this.state === "listening") this.fail("The speech session ended unexpectedly.");
        else if (this.state === "stopping") this.finish();
      };
    } catch (err) {
      const msg = (err as Error)?.message ?? "";
      this.fail(msg.includes("server") || msg.includes("NotchAI") ? msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : friendlyMicError(err, this.source));
    }
  }

  /**
   * The microphone, or the PC's own sound. System audio is captured as loopback of the output mix, so it works
   * with headphones on; the main process grants it (see setDisplayMediaRequestHandler). The screen video that
   * getDisplayMedia insists on is dropped immediately, only the sound is kept.
   */
  private async openStream(): Promise<MediaStream> {
    if (this.source === "mic") {
      return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    }
    const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    display.getVideoTracks().forEach((t) => t.stop());
    const audio = display.getAudioTracks();
    if (!audio.length) throw new Error("No system audio was available to listen to.");
    audio[0].addEventListener("ended", () => {
      if (this.state === "listening" || this.state === "starting") this.fail("The PC's sound capture stopped.");
    });
    return new MediaStream(audio);
  }

  private push(frame: Uint8Array) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(audioEvent(frame));
    else if (this.state === "starting") {
      this.pending.push(frame);
      if (this.pending.length > MAX_PREBUFFER_FRAMES) this.pending.shift();
    }
  }

  private onMessage(data: ArrayBuffer) {
    let message;
    try {
      message = codec.decode(new Uint8Array(data));
    } catch {
      return;
    }
    const type = message.headers[":message-type"]?.value;
    const body = JSON.parse(toUtf8(message.body) || "{}");
    if (type === "exception") {
      this.fail(body.Message ?? "Speech service error.");
      return;
    }
    for (const r of body.Transcript?.Results ?? []) {
      const text: string = r.Alternatives?.[0]?.Transcript ?? "";
      if (!text) continue;
      if (r.IsPartial) this.h.onPartial?.(text);
      else this.h.onFinal?.(text);
    }
  }

  /** Graceful stop: flush the final transcript, then close. */
  stop() {
    if (this.state === "idle" || this.state === "stopping") return;
    if (this.state !== "listening" || this.ws?.readyState !== WebSocket.OPEN) {
      this.teardown();
      this.set("idle");
      return;
    }
    this.set("stopping");
    this.releaseMic();
    try {
      this.ws.send(audioEvent(new Uint8Array(0))); // empty AudioEvent = end of stream
    } catch {
      /* socket already gone */
    }
    this.closeTimer = window.setTimeout(() => this.finish(), 2500);
  }

  /** Immediate stop without waiting for final results. */
  abort() {
    this.teardown();
    this.set("idle");
  }

  private finish() {
    window.clearTimeout(this.closeTimer);
    this.teardown();
    this.set("idle");
  }

  private releaseMic() {
    this.node?.port.close();
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.h.onLevel?.(0);
  }

  private teardown() {
    this.releaseMic();
    if (this.ws) {
      this.ws.onclose = this.ws.onerror = this.ws.onmessage = this.ws.onopen = null;
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
    this.pending = [];
  }
}
