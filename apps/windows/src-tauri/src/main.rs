// Release builds use the GUI subsystem; with --selftest they write to a redirected stdout or borrow the parent's console.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() { offerlane_lib::run() }
