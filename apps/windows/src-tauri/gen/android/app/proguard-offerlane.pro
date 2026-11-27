# ShellPlugin is found by name over JNI (src-tauri/src/android.rs), so R8 must keep it and its commands.
-keep class com.somilmanke.offerlane.ShellPlugin { *; }
-keep class com.somilmanke.offerlane.*Args { *; }
