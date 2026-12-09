// electron-builder config. Code signing turns on automatically when signing credentials are in the environment,
// so unsigned local builds still work. See README → "Code signing".
//
// Option A: Azure Trusted Signing (recommended; about $10/month, no hardware token, builds SmartScreen reputation)
//   AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET      (app registration with the "Trusted Signing Certificate Profile Signer" role)
//   AZURE_SIGN_ENDPOINT          e.g. https://eus.codesigning.azure.net
//   AZURE_SIGN_ACCOUNT           Trusted Signing account name
//   AZURE_SIGN_PROFILE           certificate profile name
//   AZURE_SIGN_PUBLISHER         publisher name exactly as on the certificate, e.g. "NotchAI Inc."
//
// Option B: a classic OV/EV code-signing certificate (.pfx)
//   CSC_LINK                     path, https URL or base64 of the .pfx
//   CSC_KEY_PASSWORD             its password
//   (electron-builder reads these itself; signtool settings below apply.)

const env = process.env;
const azure =
  env.AZURE_SIGN_ENDPOINT && env.AZURE_SIGN_ACCOUNT && env.AZURE_SIGN_PROFILE && env.AZURE_SIGN_PUBLISHER
    ? {
        publisherName: env.AZURE_SIGN_PUBLISHER,
        endpoint: env.AZURE_SIGN_ENDPOINT,
        codeSigningAccountName: env.AZURE_SIGN_ACCOUNT,
        certificateProfileName: env.AZURE_SIGN_PROFILE,
        fileDigest: "SHA256",
        timestampRfc3161: "http://timestamp.acs.microsoft.com",
        timestampDigest: "SHA256",
      }
    : null;
const pfx = !azure && !!env.CSC_LINK;

if (!azure && !pfx) console.warn("[electron-builder] No signing credentials found: building an UNSIGNED installer (SmartScreen will warn).");

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: "app.notchai.desktop",
  productName: "NotchAI",
  copyright: "Copyright © 2026 NotchAI",
  // electron-builder needs an exact version, not the ^range in package.json.
  electronVersion: require("electron/package.json").version,
  directories: { output: "release", buildResources: "resources" },
  files: [
    "out/**/*",
    "package.json",
    // ONNX Runtime ships binaries for every OS/GPU; only Windows x64 CPU is needed.
    "!**/node_modules/onnxruntime-node/bin/napi-v*/{linux,darwin}/**",
    "!**/node_modules/onnxruntime-node/bin/napi-v*/win32/arm64/**",
    "!**/node_modules/@napi-rs/canvas-*-{linux,darwin,android}*/**",
    "!**/node_modules/pdfjs-dist/{web,types,legacy/web}/**",
    "!**/node_modules/pdfjs-dist/**/*.map",
  ],
  // Native addons, the FFmpeg binary, WASM/worker scripts and NotchDrop's worker must live on disk, not in the asar.
  asarUnpack: [
    "out/main/**",
    // The main process and NotchDrop's worker run from out/main (unpacked), so every package they require has to be unpacked too.
    "**/node_modules/**",
    "**/node_modules/sharp/**",
    "**/node_modules/@img/**",
    "**/node_modules/ffmpeg-static/**",
    "**/node_modules/onnxruntime-node/**",
    "**/node_modules/onnxruntime-common/**",
    "**/node_modules/@napi-rs/**",
    "**/node_modules/tesseract.js/**",
    "**/node_modules/tesseract.js-core/**",
    "**/node_modules/pdfjs-dist/**",
  ],
  extraResources: [
    { from: "resources/media-helper.ps1", to: "media-helper.ps1" },
    { from: "resources/wake-helper.ps1", to: "wake-helper.ps1" },
    { from: "resources/tray.png", to: "tray.png" },
    { from: "resources/tray@2x.png", to: "tray@2x.png" },
    { from: "resources/wallpapers", to: "wallpapers" },
    { from: "resources/dock-helper.ps1", to: "dock-helper.ps1" },
    { from: "resources/input-helper.ps1", to: "input-helper.ps1" },
  ],
  npmRebuild: false,
  // Auto-update feed: the installer and latest.yml are uploaded to <site>/downloads/ (infra/upload-installer.mjs).
  // The app reads the same URL at runtime (apps/desktop/src/main/updater.ts).
  publish: [{ provider: "generic", url: `${(env.NOTCH_SITE_URL ?? "https://dn996arv8tsx3.cloudfront.net").replace(/\/+$/, "")}/downloads/` }],
  // No spaces, so the file name in latest.yml is the same as the file name in the bucket.
  artifactName: "NotchAI-Setup-${version}.${ext}",
  win: {
    icon: "resources/icon.ico",
    target: [{ target: "nsis", arch: ["x64"] }],
    // Shown in the UAC / SmartScreen prompt; must match the certificate subject when signed.
    ...(azure ? { azureSignOptions: azure } : {}),
    ...(pfx
      ? {
          signtoolOptions: {
            signingHashAlgorithms: ["sha256"],
            rfc3161TimeStampServer: "http://timestamp.digicert.com",
            ...(env.CSC_PUBLISHER_NAME ? { publisherName: env.CSC_PUBLISHER_NAME } : {}),
          },
        }
      : {}),
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: "NotchAI",
  },
};
