// The Android side of the shell (v4 P4.6): gen/android's ShellPlugin.kt, registered here. It keeps Offerlane's secrets
// encrypted under an AndroidKeyStore key (vault.rs's Credential Manager on Windows) and opens web links in the browser.
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::Wry;

static SHELL: OnceLock<PluginHandle<Wry>> = OnceLock::new();

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("offerlane-android")  // not "shell": that is the official tauri-plugin-shell's name
        .setup(|_, api| {
            let h = api.register_android_plugin("com.somilmanke.offerlane", "ShellPlugin")?;
            let _ = SHELL.set(h);
            Ok(())
        })
        .build()
}

fn call<T: serde::de::DeserializeOwned>(cmd: &str, args: impl Serialize) -> Result<T, String> {
    let h = SHELL.get().ok_or("the Android shell plugin is not loaded")?;
    // Only the code is passed on: a Kotlin message could quote the value.
    h.run_mobile_plugin(cmd, args).map_err(|_| format!("Android Keystore refused ({cmd})"))
}

#[derive(Serialize)]
struct Name<'a> { name: &'a str }
#[derive(Serialize)]
struct Pair<'a> { name: &'a str, value: &'a str }
#[derive(Deserialize)]
struct Value { value: Option<String> }

pub fn write(name: &str, value: &str) -> Result<(), String> { call::<serde_json::Value>("secretWrite", Pair { name, value }).map(|_| ()) }
pub fn read(name: &str) -> Result<Option<String>, String> { call::<Value>("secretRead", Name { name }).map(|v| v.value) }
pub fn delete(name: &str) -> Result<(), String> { call::<serde_json::Value>("secretDelete", Name { name }).map(|_| ()) }

/// Off the calling thread: navigation callbacks run on the UI thread the plugin answers on.
pub fn open(url: &str) {
    #[derive(Serialize)]
    struct Url { url: String }
    let url = Url { url: url.to_string() };
    std::thread::spawn(move || { let _ = call::<serde_json::Value>("openUrl", url); });
}
