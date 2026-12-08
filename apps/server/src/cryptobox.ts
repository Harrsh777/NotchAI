import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { DecryptCommand, EncryptCommand, KMSClient } from "@aws-sdk/client-kms";
import { config } from "./config.js";

/**
 * Encrypts OAuth refresh tokens at rest. The ciphertext is bound to its owner (encryption context / AAD), so a
 * token copied into another user's record can't be decrypted there.
 *  - Production: AWS KMS (MAIL_KMS_KEY_ID). The key never leaves KMS and every use is logged in CloudTrail.
 *  - Local development: AES-256-GCM with MAIL_TOKEN_KEY (base64, 32 bytes). Not used on Lambda.
 */

let kms: KMSClient | null = null;
const client = () => (kms ??= new KMSClient({}));

function localKey() {
  const k = Buffer.from(config.mail.localKey, "base64");
  if (k.length !== 32) throw new Error("MAIL_TOKEN_KEY must be 32 bytes, base64 encoded");
  return k;
}

export function cryptoConfigured() {
  return !!config.mail.kmsKeyId || Buffer.from(config.mail.localKey, "base64").length === 32;
}

export async function seal(plain: string, binding: string): Promise<string> {
  if (config.mail.kmsKeyId) {
    const out = await client().send(new EncryptCommand({ KeyId: config.mail.kmsKeyId, Plaintext: Buffer.from(plain, "utf8"), EncryptionContext: { binding } }));
    return `k1:${Buffer.from(out.CiphertextBlob!).toString("base64")}`;
  }
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", localKey(), iv);
  c.setAAD(Buffer.from(binding));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `l1:${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}

export async function open(sealed: string, binding: string): Promise<string> {
  if (sealed.startsWith("k1:")) {
    const out = await client().send(new DecryptCommand({ CiphertextBlob: Buffer.from(sealed.slice(3), "base64"), EncryptionContext: { binding } }));
    return Buffer.from(out.Plaintext!).toString("utf8");
  }
  if (sealed.startsWith("l1:")) {
    const raw = Buffer.from(sealed.slice(3), "base64");
    const d = createDecipheriv("aes-256-gcm", localKey(), raw.subarray(0, 12));
    d.setAAD(Buffer.from(binding));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  }
  throw new Error("Unknown token format");
}
