//! The exec guard ends a command's process group when the app is gone.

#![cfg(unix)]

use nix::sys::signal::{kill, Signal};
use nix::unistd::Pid;
use std::os::unix::process::ExitStatusExt;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

fn app_exe() -> &'static str {
    env!("CARGO_BIN_EXE_app")
}

fn alive(pid: i32) -> bool {
    kill(Pid::from_raw(pid), None).is_ok()
}

fn eventually_gone(pid: i32) -> bool {
    let deadline = Instant::now() + Duration::from_secs(2);
    while Instant::now() < deadline {
        if !alive(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    !alive(pid)
}

fn await_ready(path: &Path) -> [i32; 2] {
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        if let Ok(text) = std::fs::read_to_string(path) {
            let pids: Vec<i32> = text
                .split_whitespace()
                .filter_map(|pid| pid.parse().ok())
                .collect();
            if pids.len() == 2 {
                return [pids[0], pids[1]];
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("the command never wrote its ready file");
}

/// Kills what a case started, on its panic path too: the stand-in app first, then the ready pids.
struct Started {
    app: std::process::Child,
    ready: Option<[i32; 2]>,
}

impl Drop for Started {
    fn drop(&mut self) {
        let app = self.app.id() as i32;
        if alive(app) {
            let _ = kill(Pid::from_raw(app), Signal::SIGKILL);
        }
        let _ = self.app.wait();
        for pid in self.ready.into_iter().flatten() {
            if alive(pid) {
                let _ = kill(Pid::from_raw(pid), Signal::SIGKILL);
            }
        }
    }
}

/// The parent shell stands in for the app: the guard watches the pid it is given.
#[test]
fn a_killed_app_takes_the_command_and_its_children_down() {
    let dir = tempfile::tempdir().unwrap();
    let ready = dir.path().join("ready");
    let command = format!("sleep 300 & echo \"$$ $!\" > {}; wait", ready.display());
    let app = Command::new("/bin/sh")
        .arg("-c")
        .arg(format!("{} --exec-guard $$ '{}'; :", app_exe(), command))
        .spawn()
        .unwrap();
    let mut started = Started { app, ready: None };
    let app_pid = started.app.id() as i32;

    let [command_pid, background_pid] = await_ready(&ready);
    started.ready = Some([command_pid, background_pid]);
    assert!(alive(command_pid), "the command runs under the guard");
    assert!(alive(background_pid), "its background child runs too");

    kill(Pid::from_raw(app_pid), Signal::SIGKILL).unwrap();
    started.app.wait().unwrap();

    assert!(
        eventually_gone(command_pid),
        "the command ends with the app"
    );
    assert!(
        eventually_gone(background_pid),
        "the background child ends too"
    );
    // This test process is still here, so the kill stayed in the guard's group.
}

#[test]
fn the_guard_keeps_the_exit_code_and_the_streams() {
    let output = Command::new(app_exe())
        .arg("--exec-guard")
        .arg(std::process::id().to_string())
        .arg("echo out; echo err >&2; exit 7")
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(7));
    assert_eq!(output.stdout, b"out\n");
    assert_eq!(output.stderr, b"err\n");
}

#[test]
fn a_signal_killed_command_leaves_the_guard_signal_killed() {
    let output = Command::new(app_exe())
        .arg("--exec-guard")
        .arg(std::process::id().to_string())
        .arg("kill -TERM $$")
        .output()
        .unwrap();
    assert_eq!(output.status.code(), None);
    assert_eq!(output.status.signal(), Some(Signal::SIGTERM as i32));
}

#[test]
fn a_guard_whose_parent_is_not_the_app_runs_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let marker = dir.path().join("ran");
    let output = Command::new(app_exe())
        .arg("--exec-guard")
        .arg("1")
        .arg(format!("touch {}", marker.display()))
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(125));
    assert!(!marker.exists(), "the command never runs");
}
