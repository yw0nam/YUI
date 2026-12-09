//! The guard that ends a yui_exec command's group when the app is gone.

use std::ffi::OsStr;

/// Runs guard mode when the app was started with the flag; returns at once otherwise.
pub fn enter() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() == Some(OsStr::new("--exec-guard")) {
        run();
    }
}

fn run() -> ! {
    std::process::exit(2)
}
