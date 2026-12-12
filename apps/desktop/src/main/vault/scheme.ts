import type { CustomScheme } from "electron";
import { VAULT_SCHEME } from "../../shared/vault";

/**
 * Electron allows protocol.registerSchemesAsPrivileged only once, so insight.ts (which registers the tile scheme)
 * includes this one in its call. `stream` + `supportFetchAPI` let <video> seek through ranged, decrypted responses.
 */
export const VAULT_SCHEME_PRIVILEGE: CustomScheme = {
  scheme: VAULT_SCHEME,
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
};
