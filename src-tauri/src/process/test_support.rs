//! Test helpers shared by the process-tree users: python presence, a stopped process, polling.

/// Asserts python3 is on PATH, as the process tests require.
pub fn require_python() {
    let found = std::process::Command::new("python3")
        .arg("--version")
        .output()
        .is_ok_and(|o| o.status.success());
    assert!(found, "python3 is required on PATH for the process tests");
}

/// True once no process has `pid`; a zombie counts as alive until its parent reaps it.
pub fn gone(pid: i32) -> bool {
    nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), None) == Err(nix::errno::Errno::ESRCH)
}

/// Polls `gone(pid)` every 50 ms for up to 2 s.
pub async fn eventually_gone(pid: i32) -> bool {
    for _ in 0..40 {
        if gone(pid) {
            return true;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    gone(pid)
}
