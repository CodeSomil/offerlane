// apps/web's platform module in the Android build (v4 P4.6). The remembered AI key goes to the Android Keystore through the
// same secret_* commands as Windows (src-tauri/src/android.rs). No `fill`: mobile gets assisted apply only (D4), so Ready shows
// the web's copy-and-open flow. SHORTCUT: no `notify` until a notification plugin is approved (Protocol 7).
import { invoke } from "@tauri-apps/api/core";
import type { Platform } from "../../web/src/platform.js";
import { credentialSecrets } from "./bridge.js";

export const platform: Platform = { name: "android", secrets: credentialSecrets(invoke) };
