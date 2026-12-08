import { SignatureV4 } from "@smithy/signature-v4";
import { HttpRequest } from "@smithy/protocol-http";
import { Hash } from "@smithy/hash-node";
import { defaultProvider } from "@aws-sdk/credential-provider-node";
import { config } from "./config.js";

/**
 * Amazon Transcribe streaming over WebSocket, authorised with a SigV4 presigned URL.
 *
 * Why WebSocket instead of the SDK's HTTP/2 client: in Node the SDK's HTTP/2 path buffers results until
 * the audio stream ends, which makes live captions impossible. The WebSocket API returns partials in
 * ~200–500 ms. Presigning here lets the desktop app stream mic audio directly to AWS (lowest latency)
 * while the AWS credentials stay on the server. The URL is only valid for opening a connection.
 */

const t = config.transcribe;
const signer = new SignatureV4({
  service: "transcribe",
  region: t.region,
  sha256: Hash.bind(null, "sha256"),
  // Explicit keys in local dev; otherwise the default chain (the Lambda execution role, auto-refreshed).
  credentials:
    t.accessKeyId && t.secretAccessKey
      ? { accessKeyId: t.accessKeyId, secretAccessKey: t.secretAccessKey, sessionToken: t.sessionToken }
      : defaultProvider(),
});

export const SUPPORTED_LANGUAGES = [
  "en-US", "en-GB", "en-IN", "en-AU", "hi-IN", "es-US", "es-ES", "fr-FR", "fr-CA", "de-DE", "it-IT", "pt-BR", "ja-JP", "ko-KR", "zh-CN",
] as const;

export const SAMPLE_RATE = 16000;
const URL_TTL_SECONDS = 60;

export interface TranscribeSession {
  url: string;
  sampleRate: number;
  languageCode: string;
  expiresAt: number;
}

export type TranscribePurpose = "dictation" | "prompter" | "file";

export async function presignTranscribe(languageCode: string, purpose: TranscribePurpose, speakers = false): Promise<TranscribeSession> {
  const hostname = `transcribestreaming.${config.transcribe.region}.amazonaws.com`;
  const port = 8443;
  const request = new HttpRequest({
    protocol: "wss:",
    hostname,
    port,
    path: "/stream-transcription-websocket",
    method: "GET",
    headers: { host: `${hostname}:${port}` },
    query: {
      "language-code": languageCode,
      "media-encoding": "pcm",
      "sample-rate": String(SAMPLE_RATE),
      // Teleprompter tracking wants the fastest partials; dictation wants the most accurate text.
      "enable-partial-results-stabilization": "true",
      "partial-results-stability": purpose === "prompter" ? "high" : "medium",
      // NotchDrop file transcription: speaker labels (diarization) when asked for.
      ...(purpose === "file" && speakers ? { "show-speaker-label": "true" } : {}),
    },
  });
  const signed = await signer.presign(request, { expiresIn: URL_TTL_SECONDS });
  const qs = Object.entries(signed.query ?? {})
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return {
    url: `wss://${hostname}:${port}${signed.path}?${qs}`,
    sampleRate: SAMPLE_RATE,
    languageCode,
    expiresAt: Date.now() + URL_TTL_SECONDS * 1000,
  };
}
