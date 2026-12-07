import { ImageResponse } from "next/og";

export const dynamic = "force-static";
export const alt = "NotchAI — Your laptop just got a brain.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OG() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#f3f3f0", position: "relative" }}>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 26, background: "#0b0b0c", display: "flex" }} />
        <div style={{ position: "absolute", top: 26, width: 360, height: 70, background: "#050506", borderRadius: "0 0 36px 36px", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 80px rgba(43,89,255,0.6)" }}>
          <div style={{ width: 16, height: 16, borderRadius: 99, background: "#2b59ff" }} />
        </div>
        <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -6, color: "#0b0b0c", marginTop: 60 }}>Your laptop.</div>
        <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -6, color: "#2b59ff", marginTop: -20 }}>Meet its new brain.</div>
        <div style={{ fontSize: 30, color: "#6d6d73", marginTop: 24 }}>NotchAI · the AI companion beneath your webcam · Windows</div>
      </div>
    ),
    size
  );
}
