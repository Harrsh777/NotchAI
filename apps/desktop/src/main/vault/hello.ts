import { app } from "electron";
import { execFile, type ChildProcess } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Windows Hello (face / fingerprint / Hello PIN) through the OS's own KeyCredentialManager, called from a small
 * PowerShell script, so NotchAI ships no face model and never sees a face. Windows creates a key pair in the TPM that
 * only releases signatures after Hello verifies the user. The signature over a fixed challenge is stable (RSA PKCS#1),
 * so it doubles as key material: it wraps a copy of the Vault Key. No signature, no key.
 */

const NAME = "NotchAIVault";

const SCRIPT = String.raw`
param([string]$Mode,[string]$Challenge='',[string]$Name='NotchAIVault')
$ErrorActionPreference='Stop'
function Out-Json($o){ [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject $o)) }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null=[Windows.Security.Credentials.KeyCredentialManager,Windows.Security.Credentials,ContentType=WindowsRuntime]
  $null=[Windows.Security.Credentials.KeyCredentialRetrievalResult,Windows.Security.Credentials,ContentType=WindowsRuntime]
  $null=[Windows.Security.Credentials.KeyCredentialOperationResult,Windows.Security.Credentials,ContentType=WindowsRuntime]
  $null=[Windows.Security.Cryptography.CryptographicBuffer,Windows.Security.Cryptography,ContentType=WindowsRuntime]
  $asTask=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1' })[0]
  function Await($op,[Type]$t){ $task=$asTask.MakeGenericMethod($t).Invoke($null,@($op)); $task.Wait(-1) | Out-Null; $task.Result }
  function Sign($cred){
    $buf=[Windows.Security.Cryptography.CryptographicBuffer]::DecodeFromBase64String($Challenge)
    $r=Await ($cred.RequestSignAsync($buf)) ([Windows.Security.Credentials.KeyCredentialOperationResult])
    if($r.Status -ne 'Success'){ return @{ok=$false;error=[string]$r.Status} }
    return @{ok=$true;sig=[Windows.Security.Cryptography.CryptographicBuffer]::EncodeToBase64String($r.Result)}
  }
  if($Mode -eq 'support'){
    $s=Await ([Windows.Security.Credentials.KeyCredentialManager]::IsSupportedAsync()) ([bool])
    Out-Json @{ok=$true;supported=[bool]$s}; exit 0
  }
  if($Mode -eq 'create'){
    $r=Await ([Windows.Security.Credentials.KeyCredentialManager]::RequestCreateAsync($Name,[Windows.Security.Credentials.KeyCredentialCreationOption]::ReplaceExisting)) ([Windows.Security.Credentials.KeyCredentialRetrievalResult])
    if($r.Status -ne 'Success'){ Out-Json @{ok=$false;error=[string]$r.Status}; exit 0 }
    $a=Sign $r.Credential
    if(-not $a.ok){ Out-Json $a; exit 0 }
    $b=Sign $r.Credential
    if(-not $b.ok){ Out-Json $b; exit 0 }
    if($a.sig -ne $b.sig){ Out-Json @{ok=$false;error='NotDeterministic'}; exit 0 }
    Out-Json $a; exit 0
  }
  if($Mode -eq 'sign'){
    $r=Await ([Windows.Security.Credentials.KeyCredentialManager]::OpenAsync($Name)) ([Windows.Security.Credentials.KeyCredentialRetrievalResult])
    if($r.Status -ne 'Success'){ Out-Json @{ok=$false;error=[string]$r.Status}; exit 0 }
    Out-Json (Sign $r.Credential); exit 0
  }
  Out-Json @{ok=$false;error='BadMode'}
} catch { Out-Json @{ok=$false;error=('Exception: ' + $_.Exception.Message)} }
`;

let scriptPath: Promise<string> | null = null;
const script = () =>
  (scriptPath ??= (async () => {
    const f = join(app.getPath("userData"), "vault-hello.ps1");
    await writeFile(f, SCRIPT, "utf8");
    return f;
  })());

export type HelloReply = { ok: true; sig?: Buffer; supported?: boolean } | { ok: false; error: string };

let child: ChildProcess | null = null;

async function run(mode: "support" | "create" | "sign", challenge: Buffer | null, timeoutMs: number): Promise<HelloReply> {
  if (process.platform !== "win32") return { ok: false, error: "Unsupported" };
  let f: string;
  try {
    f = await script();
  } catch {
    scriptPath = null;
    return { ok: false, error: "Unavailable" };
  }
  cancelHello();
  const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", f, "-Mode", mode, "-Name", NAME];
  if (challenge) args.push("-Challenge", challenge.toString("base64"));
  return new Promise<HelloReply>((resolve) => {
    const p = execFile("powershell.exe", args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 200_000 }, (err, out) => {
      if (child === p) child = null;
      if (p.killed || err) return resolve({ ok: false, error: p.killed ? "Cancelled" : "Unavailable" });
      try {
        const line = String(out).trim().split(/\r?\n/).pop() ?? "";
        const j = JSON.parse(line) as { ok: boolean; error?: string; sig?: string; supported?: boolean };
        if (!j.ok) return resolve({ ok: false, error: j.error ?? "Failed" });
        resolve({ ok: true, supported: j.supported, sig: j.sig ? Buffer.from(j.sig, "base64") : undefined });
      } catch {
        resolve({ ok: false, error: "Unavailable" });
      }
    });
    p.stdin?.end();
    child = p;
  });
}

/** Stops a Hello prompt that is still open (the user typed their PIN instead). */
export function cancelHello() {
  if (child) {
    child.kill();
    child = null;
  }
}

let supported: Promise<boolean> | null = null;
let probedAt = 0;
let lastOk = false;
/** True when this PC has Windows Hello set up (face, fingerprint or Hello PIN). Probed once; a "no" is re-checked after a minute in case the user sets Hello up meanwhile. */
export function helloSupported(): Promise<boolean> {
  if (!supported || (!lastOk && Date.now() - probedAt > 60_000)) {
    probedAt = Date.now();
    supported = run("support", null, 15_000).then((r) => (lastOk = r.ok && r.supported === true));
  }
  return supported;
}

/** Makes (or replaces) the Hello key and returns the signature over `challenge`, after checking that signing twice gives the same bytes. */
export const helloCreate = (challenge: Buffer) => run("create", challenge, 120_000);
export const helloSign = (challenge: Buffer) => run("sign", challenge, 90_000);

/** User-facing text for a failed Hello call. */
export function helloMessage(error: string): string {
  if (error === "Cancelled" || error === "UserCanceled") return "Face unlock was cancelled.";
  if (error === "NotFound") return "Face unlock needs to be set up again. Use your PIN.";
  if (error === "UserPrefersPassword") return "Windows Hello isn't set up on this PC.";
  if (error === "CredentialAlreadyExists") return "Windows already has a key with that name. Try again.";
  if (error === "NotDeterministic") return "This PC's Windows Hello can't be used for the vault. Use the PIN.";
  if (error === "Unsupported" || error === "Unavailable" || error === "BadMode") return "Windows Hello isn't available here.";
  return "Windows Hello didn't verify you. Try again or use your PIN.";
}
