#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod engine;
mod realtime;
fn main() {
    desktop::run();
}
