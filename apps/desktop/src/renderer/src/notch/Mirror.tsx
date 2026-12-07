import { useEffect, useRef, useState } from "react";
import { VideoOff, X } from "lucide-react";
import { useNotch } from "./context";

/** Camera check: see your framing and lighting before you hit record. The stream never leaves the device. */
export function Mirror() {
  const { close } = useNotch();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch((e: DOMException) =>
        setError(e.name === "NotAllowedError" ? "Camera access is blocked in Windows privacy settings." : e.name === "NotReadableError" ? "The camera is in use by another app." : "No camera found."),
      );
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="mirror">
      {error ? (
        <div className="mirror-error">
          <VideoOff size={22} />
          <span>{error}</span>
        </div>
      ) : (
        <video ref={video} autoPlay playsInline muted />
      )}
      <button className="round-btn mirror-close" onClick={close} title="Close (Esc)">
        <X size={15} />
      </button>
      <span className="mirror-label">Only you can see this</span>
    </div>
  );
}
