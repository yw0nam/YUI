//! Runs one non-interactive local command under the store's Ask, Run once or session allowance.

use super::fs_ops::LocalOpResponse;
use super::store::LocalAccessStore;
use serde::Serialize;
use std::ffi::OsString;
use std::path::Path;

pub const DEFAULT_TIMEOUT_MS: u64 = 30_000;
pub const MAX_TIMEOUT_MS: u64 = 60_000;

/// The command's result, serialized as the `text` of `LocalOpResponse::Ok`.
#[derive(Serialize)]
pub struct ExecResult {
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

pub struct ExecArgs<'a> {
    pub window: &'a str,
    pub call_id: &'a str,
    pub preset_id: &'a str,
    pub command: &'a str,
    pub cwd: &'a str,
    pub timeout_ms: Option<u64>,
    pub once: Option<&'a str>,
    pub why: Option<&'a str>,
}

pub async fn exec(
    store: &LocalAccessStore,
    _path: Option<OsString>,
    args: ExecArgs<'_>,
) -> LocalOpResponse {
    match store.exec_request(
        args.window,
        args.call_id,
        args.preset_id,
        args.command,
        Path::new(args.cwd),
        args.timeout_ms,
        args.once,
        args.why,
    ) {
        Ok(_ticket) => LocalOpResponse::Error {
            message: "error: not implemented".into(),
        },
        Err(response) => response,
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::local_access::fs_ops::LocalOpResponse;
    use crate::local_access::store::{Answer, LocalAccessRequest, LocalAccessStore};
    use serde_json::{json, Value};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    fn new_store() -> LocalAccessStore {
        LocalAccessStore::new(Duration::from_secs(5), |_| {})
    }

    fn require_python() {
        let found = std::process::Command::new("python3")
            .arg("--version")
            .output()
            .is_ok_and(|o| o.status.success());
        assert!(found, "python3 is required on PATH for the exec tests");
    }

    fn dir() -> PathBuf {
        tempfile::tempdir().unwrap().keep()
    }

    fn needs_access(response: LocalOpResponse) -> LocalAccessRequest {
        match response {
            LocalOpResponse::NeedsAccess { request } => request,
            other => {
                assert!(false, "expected NeedsAccess, got {other:?}");
                unreachable!()
            }
        }
    }

    fn ok_result(response: LocalOpResponse) -> Value {
        match response {
            LocalOpResponse::Ok { text, .. } => serde_json::from_str(&text).unwrap(),
            other => {
                assert!(false, "expected Ok, got {other:?}");
                unreachable!()
            }
        }
    }

    async fn run(
        store: &LocalAccessStore,
        call_id: &str,
        command: &str,
        cwd: &Path,
        timeout_ms: Option<u64>,
    ) -> LocalOpResponse {
        exec(
            store,
            None,
            ExecArgs {
                window: "main",
                call_id,
                preset_id: "p1",
                command,
                cwd: &cwd.to_string_lossy(),
                timeout_ms,
                once: None,
                why: None,
            },
        )
        .await
    }

    /// Runs `command` once through the Ask, allows this command here, then runs its retry.
    async fn allowed_result(
        store: &LocalAccessStore,
        command: &str,
        cwd: &Path,
        timeout_ms: Option<u64>,
    ) -> Value {
        let request = needs_access(run(store, "c1", command, cwd, timeout_ms).await);
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        ok_result(run(store, "c1", command, cwd, timeout_ms).await)
    }

    fn gone(pid: i32) -> bool {
        nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), None)
            == Err(nix::errno::Errno::ESRCH)
    }

    async fn eventually_gone(pid: i32) -> bool {
        for _ in 0..40 {
            if gone(pid) {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        gone(pid)
    }

    #[tokio::test]
    async fn a_background_grandchild_does_not_hold_the_command_open() {
        let dir = dir();
        let pidfile = dir.join("pid");
        let command = format!("echo hi; sleep 30 & echo $! > {}", pidfile.display());
        let store = new_store();
        let result = tokio::time::timeout(
            Duration::from_secs(5),
            allowed_result(&store, &command, &dir, None),
        )
        .await
        .expect("the command returns with its background grandchild still running");
        assert_eq!(result["exit_code"], json!(0));
        assert_eq!(result["timed_out"], json!(false));
        assert_eq!(result["stdout"], json!("hi\n"));
        let pid: i32 = std::fs::read_to_string(&pidfile)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        assert!(
            eventually_gone(pid).await,
            "the process group is killed after the wait"
        );
    }

    #[tokio::test]
    async fn a_command_over_its_timeout_is_killed_with_its_group() {
        let dir = dir();
        let pidfile = dir.join("pid");
        let command = format!("sleep 30 & echo $! > {}; wait", pidfile.display());
        let store = new_store();
        let started = Instant::now();
        let result = allowed_result(&store, &command, &dir, Some(300)).await;
        assert!(started.elapsed() < Duration::from_secs(5));
        assert_eq!(result["timed_out"], json!(true));
        assert_eq!(result["exit_code"], Value::Null);
        let pid: i32 = std::fs::read_to_string(&pidfile)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        assert!(eventually_gone(pid).await);
    }

    #[tokio::test]
    async fn a_large_output_is_truncated_without_timing_out() {
        let dir = dir();
        let store = new_store();
        let command = "dd if=/dev/zero bs=1024 count=200 2>/dev/null | tr '\\0' x";
        let result = allowed_result(&store, command, &dir, None).await;
        assert_eq!(result["timed_out"], json!(false));
        assert_eq!(result["truncated"], json!(true));
        let stdout = result["stdout"].as_str().unwrap();
        assert!(stdout.len() <= 16 * 1024, "stdout is capped at 16 KiB");
    }

    #[tokio::test]
    async fn output_is_cut_on_a_utf8_boundary_and_decoded_lossily() {
        const MARKER: &str = "\n[output truncated at 16 KiB]";
        let dir = dir();
        let store = new_store();

        let result = allowed_result(&store, "printf 'é%.0s' $(seq 9000)", &dir, None).await;
        let stdout = result["stdout"].as_str().unwrap();
        assert!(stdout.len() <= 16 * 1024);
        assert_eq!(result["truncated"], json!(true));
        assert!(stdout.ends_with(MARKER));
        assert!(!stdout[..stdout.len() - MARKER.len()].contains('\u{FFFD}'));

        let result = allowed_result(&store, "printf '\\377ok'", &dir, None).await;
        assert_eq!(result["stdout"], json!("\u{FFFD}ok"));
    }

    #[tokio::test]
    async fn a_setsid_child_holding_stdout_is_cut_at_the_drain_bound() {
        require_python();
        let dir = dir();
        let script = dir.join("hold.py");
        std::fs::write(
            &script,
            "import os, time\nos.setsid()\nprint('held', flush=True)\ntime.sleep(30)\n",
        )
        .unwrap();
        let command = format!("python3 {}", script.display());
        let store = new_store();
        let started = Instant::now();
        let result = allowed_result(&store, &command, &dir, Some(500)).await;
        assert!(
            started.elapsed() < Duration::from_secs(4),
            "the drain bound ends the wait"
        );
        assert_eq!(result["timed_out"], json!(true));
        assert_eq!(result["truncated"], json!(true));
        let stdout = result["stdout"].as_str().unwrap();
        assert!(stdout.ends_with("\n[output cut: a background process outlived the command]"));
    }

    #[tokio::test]
    async fn take_back_kills_a_running_command() {
        let dir = dir();
        let store = Arc::new(new_store());
        let request = needs_access(run(&store, "c1", "sleep 30", &dir, None).await);
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        let id = store.snapshot().commands[0].id.clone();

        let running = {
            let store = store.clone();
            tokio::spawn(async move { run(&store, "c2", "sleep 30", &dir, None).await })
        };
        tokio::time::sleep(Duration::from_millis(300)).await;
        store.take_back(&id).unwrap();
        let response = tokio::time::timeout(Duration::from_secs(2), running)
            .await
            .expect("the running command returns after Take back")
            .unwrap();
        assert_eq!(
            response,
            LocalOpResponse::Error {
                message: "error: command cancelled".into()
            }
        );
    }

    #[tokio::test]
    async fn take_back_before_the_spawn_runs_nothing() {
        let dir = dir();
        let store = new_store();
        let request = needs_access(run(&store, "c1", "echo hi", &dir, None).await);
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        let id = store.snapshot().commands[0].id.clone();

        let ticket = match store.exec_request("main", "c2", "p1", "echo hi", &dir, None, None, None)
        {
            Ok(ticket) => ticket,
            Err(other) => {
                assert!(false, "expected an allowance ticket, got {other:?}");
                unreachable!()
            }
        };
        store.take_back(&id).unwrap();
        let ran = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = ran.clone();
        let spawned = store.exec_spawn(ticket, move || {
            flag.store(true, std::sync::atomic::Ordering::SeqCst);
            crate::process::tree::Tree::start(process_wrap::tokio::CommandWrap::with_new(
                "/bin/sh",
                |c| {
                    c.arg("-c").arg("true");
                },
            ))
        });
        match spawned {
            Err(response) => assert_eq!(
                response,
                LocalOpResponse::Error {
                    message: "error: command cancelled".into()
                }
            ),
            Ok(_) => assert!(false, "take back must refuse the spawn"),
        }
        assert!(!ran.load(std::sync::atomic::Ordering::SeqCst));
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;
    use crate::local_access::fs_ops::LocalOpResponse;
    use crate::local_access::store::{Answer, LocalAccessStore};
    use serde_json::{json, Value};
    use std::path::{Path, PathBuf};
    use std::time::Duration;

    fn new_store() -> LocalAccessStore {
        LocalAccessStore::new(Duration::from_secs(5), |_| {})
    }

    fn dir() -> PathBuf {
        tempfile::tempdir().unwrap().keep()
    }

    fn ok_result(response: LocalOpResponse) -> Value {
        match response {
            LocalOpResponse::Ok { text, .. } => serde_json::from_str(&text).unwrap(),
            other => {
                assert!(false, "expected Ok, got {other:?}");
                unreachable!()
            }
        }
    }

    async fn allowed_result(store: &LocalAccessStore, command: &str, cwd: &Path) -> Value {
        let request = match exec(
            store,
            None,
            ExecArgs {
                window: "main",
                call_id: "c1",
                preset_id: "p1",
                command,
                cwd: &cwd.to_string_lossy(),
                timeout_ms: None,
                once: None,
                why: None,
            },
        )
        .await
        {
            LocalOpResponse::NeedsAccess { request } => request,
            other => {
                assert!(false, "expected NeedsAccess, got {other:?}");
                unreachable!()
            }
        };
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        ok_result(
            exec(
                store,
                None,
                ExecArgs {
                    window: "main",
                    call_id: "c1",
                    preset_id: "p1",
                    command,
                    cwd: &cwd.to_string_lossy(),
                    timeout_ms: None,
                    once: None,
                    why: None,
                },
            )
            .await,
        )
    }

    #[tokio::test]
    async fn exec_preserves_quoted_command_and_cwd() {
        let dir = dir();
        let store = new_store();
        let command = r#""%SystemRoot%\System32\cmd.exe" /d /s /c cd"#;
        let result = allowed_result(&store, command, &dir).await;
        assert_eq!(result["exit_code"], json!(0));
        let stdout = result["stdout"].as_str().unwrap();
        assert_eq!(stdout.trim_end(), dir.display().to_string());
    }
}
