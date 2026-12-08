import { useCallback, useEffect, useRef, useState } from "react";
import type { ShareCreateRequest, ShareOutcome, ShareProgress } from "../../../shared/share";

/** Runs one NotchShare job (upload and publish) and mirrors its progress. Used by the share view and the mail composer. */
export type ShareJob = { phase: "idle" } | { phase: "running"; progress: ShareProgress | null } | { phase: "done"; outcome: ShareOutcome };

export function useShareJob() {
  const [job, setJob] = useState<ShareJob>({ phase: "idle" });
  const id = useRef<string | null>(null);

  useEffect(() => {
    const offP = window.notch.share.onProgress((p) => {
      if (p.jobId === id.current) setJob((j) => (j.phase === "running" ? { phase: "running", progress: p } : j));
    });
    const offR = window.notch.share.onResult((r) => {
      if (r.jobId !== id.current) return;
      id.current = null;
      setJob({ phase: "done", outcome: r.outcome });
    });
    return () => {
      offP();
      offR();
      if (id.current) window.notch.share.cancel(id.current);
    };
  }, []);

  const start = useCallback(async (req: ShareCreateRequest) => {
    setJob({ phase: "running", progress: null });
    const { jobId } = await window.notch.share.create(req);
    id.current = jobId;
  }, []);
  const cancel = useCallback(() => {
    if (id.current) window.notch.share.cancel(id.current);
  }, []);
  const reset = useCallback(() => setJob({ phase: "idle" }), []);
  return { job, start, cancel, reset };
}

export function expiryLabel(expiresAt: number | null, now = Date.now()) {
  if (expiresAt === null) return "Never expires";
  const left = expiresAt - now;
  if (left <= 0) return "Expired";
  const mins = Math.ceil(left / 60_000);
  if (mins < 60) return `Expires in ${mins} min`;
  const hours = Math.ceil(left / 3_600_000);
  if (hours < 48) return `Expires in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `Expires in ${Math.ceil(left / 86_400_000)} days`;
}

export function permissionSummary(o: { allowDownload: boolean; password?: boolean; maxDownloads?: number | null }) {
  return `Anyone with the link can ${o.allowDownload ? "view and download" : "view only"}${o.password ? ", with a password" : ""}${o.maxDownloads ? ` · ${o.maxDownloads} download${o.maxDownloads === 1 ? "" : "s"} max` : ""}`;
}
