//! The guard that ends a yui_exec command's group when the app is gone.

#[cfg(unix)]
use {
    nix::sys::signal::{kill, raise, signal, SigHandler, Signal},
    nix::unistd::{getppid, setpgid, Pid},
    std::ffi::{OsStr, OsString},
    std::io::{self, Write},
    std::os::unix::process::ExitStatusExt,
    std::path::{Path, PathBuf},
    std::process::ExitStatus,
    std::time::Duration,
};

/// The private flag that starts the app as a guard.
#[cfg(unix)]
const FLAG: &str = "--exec-guard";

/// How often the guard checks that the app is still its parent.
#[cfg(unix)]
const WATCH_INTERVAL: Duration = Duration::from_millis(200);

/// Runs guard mode when the app was started with the flag; returns at once otherwise.
#[cfg(unix)]
pub fn enter() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(OsStr::new(FLAG)) {
        return;
    }
    let app_pid = args.next().and_then(|pid| pid.to_str()?.parse().ok());
    let command = args
        .next()
        .and_then(|command| command.to_str().map(str::to_owned));
    match (app_pid, command) {
        (Some(app_pid), Some(command)) => run(app_pid, &command),
        _ => std::process::exit(125),
    }
}

/// The app's executable that guard mode runs.
#[cfg(unix)]
pub fn exe() -> Option<PathBuf> {
    match std::env::current_exe() {
        Ok(exe) => Some(exe),
        Err(error) => {
            log::warn!("exec_guard_exe_failed error={error}");
            None
        }
    }
}

/// Windows ends a command with the app's job handle, so it has no guard.
#[cfg(not(unix))]
pub fn exe() -> Option<std::path::PathBuf> {
    None
}

/// The program and arguments that run `command` under this app's guard.
#[cfg(unix)]
pub fn guarded(guard: &Path, command: &str) -> (PathBuf, Vec<OsString>) {
    (
        guard.to_path_buf(),
        vec![
            FLAG.into(),
            std::process::id().to_string().into(),
            command.into(),
        ],
    )
}

/// Runs the command in this guard's group and ends the process the way the command ended.
#[cfg(unix)]
fn run(app_pid: i32, command: &str) -> ! {
    // A session leader already leads its group; every other guard joins its own here.
    let _ = setpgid(Pid::from_raw(0), Pid::from_raw(0));
    if getppid().as_raw() != app_pid {
        std::process::exit(125);
    }
    let mut child = match std::process::Command::new("/bin/sh")
        .arg("-c")
        .arg(command)
        .spawn()
    {
        Ok(child) => child,
        Err(error) => fail(error),
    };
    std::thread::spawn(move || watch(app_pid));
    match child.wait() {
        Ok(status) => end_like(status),
        Err(error) => fail(error),
    }
}

/// Kills this group once the app is no longer the parent; the kill ends this thread too.
#[cfg(unix)]
fn watch(app_pid: i32) {
    loop {
        if getppid().as_raw() != app_pid {
            let _ = kill(Pid::from_raw(0), Signal::SIGKILL);
            return;
        }
        std::thread::sleep(WATCH_INTERVAL);
    }
}

/// One stderr line, then the exit code of a command that never started or never ended.
#[cfg(unix)]
fn fail(error: io::Error) -> ! {
    let _ = writeln!(io::stderr(), "exec guard: {error}");
    std::process::exit(127)
}

/// Exits with the command's code, or dies of the signal that ended it.
#[cfg(unix)]
fn end_like(status: ExitStatus) -> ! {
    if let Some(code) = status.code() {
        std::process::exit(code);
    }
    let number = status.signal().unwrap_or(Signal::SIGKILL as i32);
    if let Ok(sig) = Signal::try_from(number) {
        let _ = unsafe { signal(sig, SigHandler::SigDfl) };
        let _ = raise(sig);
    }
    std::process::exit(128 + number)
}
