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
  files: ["out/**/*", "package.json"],
  extraResources: [
    { from: "resources/media-helper.ps1", to: "media-helper.ps1" },
    { from: "resources/wake-helper.ps1", to: "wake-helper.ps1" },
    { from: "resources/tray.png", to: "tray.png" },
    { from: "resources/tray@2x.png", to: "tray@2x.png" },
  ],
  npmRebuild: false,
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
