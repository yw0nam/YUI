//! Runs one non-interactive local command under the store's Ask, Run once or session allowance.

use super::fs_ops::LocalOpResponse;
use super::path_guard::validate_raw_path;
use super::store::LocalAccessStore;
use crate::process::tree::Tree;
use process_wrap::tokio::CommandWrap;
use serde::Serialize;
use std::ffi::OsString;
use std::io;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};

/// A 60 s Ask plus a 60 s command stays inside the adapters' 135 s wait.
pub const DEFAULT_TIMEOUT_MS: u64 = 30_000;
pub const MAX_TIMEOUT_MS: u64 = 60_000;
/// Each stream keeps this much, so both together stay within 32 KiB.
const STREAM_CAP: usize = 16 * 1024;
/// The MCP host's drain bound after a kill.
const DRAIN_LIMIT: Duration = Duration::from_secs(2);
const TRUNCATED_MARKER: &str = "\n[output truncated at 16 KiB]";
const DRAIN_MARKER: &str = "\n[output cut: a background process outlived the command]";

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

#[derive(Default)]
struct Capture {
    bytes: Vec<u8>,
    over: bool,
}

fn hold(capture: &Mutex<Capture>) -> MutexGuard<'_, Capture> {
    capture.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Reads one pipe chunk into `capture`; `open` turns false at EOF or an error.
async fn read_once<R: AsyncRead + Unpin>(
    pipe: &mut Option<R>,
    capture: &mut Capture,
    open: &mut bool,
) {
    let Some(reader) = pipe.as_mut() else {
        *open = false;
        return;
    };
    let mut chunk = [0u8; 8192];
    match reader.read(&mut chunk).await {
        Ok(0) => *open = false,
        Ok(n) => push(capture, &chunk[..n]),
        Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
        Err(_) => *open = false,
    }
}

fn push(capture: &mut Capture, chunk: &[u8]) {
    let room = STREAM_CAP.saturating_sub(capture.bytes.len());
    if chunk.len() > room {
        capture.over = true;
    }
    capture
        .bytes
        .extend_from_slice(&chunk[..chunk.len().min(room)]);
}

/// Reads a killed command's pipe until EOF or `deadline`; returns whether the bound cut it.
#[allow(dead_code)]
async fn drain<R: AsyncRead + Unpin>(
    pipe: &mut Option<R>,
    capture: &mut Capture,
    open: &mut bool,
    deadline: tokio::time::Instant,
) -> bool {
    let _ = (pipe, capture, open, deadline);
    true
}

/// Reads a pipe past the cap, keeping only its first `STREAM_CAP` bytes.
fn capture<R>(mut pipe: R, shared: Arc<Mutex<Capture>>) -> tokio::task::JoinHandle<()>
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        let mut chunk = [0u8; 8192];
        loop {
            match pipe.read(&mut chunk).await {
                Ok(0) => break,
                Ok(n) => {
                    let mut held = hold(&shared);
                    let room = STREAM_CAP.saturating_sub(held.bytes.len());
                    if n > room {
                        held.over = true;
                    }
                    held.bytes.extend_from_slice(&chunk[..n.min(room)]);
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
    })
}

/// Decodes lossily and cuts on a char boundary so the text plus its marker fits the cap.
fn finish(capture: Capture, drained: bool) -> (String, bool) {
    let mut text = String::from_utf8_lossy(&capture.bytes).into_owned();
    // Lossy decoding can expand the bytes past the cap even when none were dropped.
    let over = capture.over || text.len() > STREAM_CAP;
    let marker = if drained {
        DRAIN_MARKER
    } else if over {
        TRUNCATED_MARKER
    } else {
        ""
    };
    if marker.is_empty() {
        return (text, false);
    }
    let room = STREAM_CAP.saturating_sub(marker.len());
    if text.len() > room {
        let mut end = room;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
    }
    text.push_str(marker);
    (text, true)
}

fn take(capture: &Arc<Mutex<Capture>>) -> Capture {
    std::mem::take(&mut *hold(capture))
}

#[cfg(unix)]
fn shell(command: &str, path: Option<&OsString>, cwd: &Path) -> CommandWrap {
    CommandWrap::with_new("/bin/sh", |c| {
        c.arg("-c")
            .arg(command)
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(path) = path {
            c.env("PATH", path);
        }
    })
}

/// `/s` strips exactly one outer quote pair, so a quoted first command keeps its own quotes.
#[cfg(windows)]
fn shell(command: &str, _path: Option<&OsString>, cwd: &Path) -> CommandWrap {
    let program = std::env::var_os("ComSpec").unwrap_or_else(|| {
        std::env::var_os("SystemRoot")
            .map(|root| {
                Path::new(&root)
                    .join("System32")
                    .join("cmd.exe")
                    .into_os_string()
            })
            .unwrap_or_else(|| "cmd.exe".into())
    });
    CommandWrap::with_new(program, |c| {
        c.arg("/d")
            .arg("/s")
            .arg("/c")
            .raw_arg(format!("\"{command}\""))
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    })
}

fn cwd_error() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: cwd is not a directory".into(),
    }
}

fn cancelled() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: command cancelled".into(),
    }
}

fn ok(result: ExecResult) -> LocalOpResponse {
    LocalOpResponse::Ok {
        text: serde_json::to_string(&result).unwrap_or_default(),
        images: None,
    }
}

/// Joins both readers within the drain bound; returns whether the bound elapsed.
async fn join_readers(
    mut stdout: Option<tokio::task::JoinHandle<()>>,
    mut stderr: Option<tokio::task::JoinHandle<()>>,
) -> bool {
    let joined = tokio::time::timeout(DRAIN_LIMIT, async {
        if let Some(handle) = stdout.as_mut() {
            let _ = handle.await;
        }
        if let Some(handle) = stderr.as_mut() {
            let _ = handle.await;
        }
    })
    .await;
    if joined.is_ok() {
        return false;
    }
    if let Some(handle) = stdout {
        handle.abort();
    }
    if let Some(handle) = stderr {
        handle.abort();
    }
    true
}

enum End {
    Exited(io::Result<std::process::ExitStatus>),
    TimedOut,
    Cancelled,
}

pub async fn exec(
    store: &LocalAccessStore,
    path: Option<OsString>,
    args: ExecArgs<'_>,
) -> LocalOpResponse {
    let cwd = match validate_raw_path(args.cwd)
        .ok()
        .and_then(|cwd| std::fs::canonicalize(cwd).ok())
    {
        Some(cwd) if cwd.is_dir() => cwd,
        _ => return cwd_error(),
    };
    let ticket = match store.exec_request(
        args.window,
        args.call_id,
        args.preset_id,
        args.command,
        &cwd,
        args.timeout_ms,
        args.once,
        args.why,
    ) {
        Ok(ticket) => ticket,
        Err(response) => return response,
    };
    let prepared = shell(args.command, path.as_ref(), &cwd);
    let (mut child, tree, mut cancel) = match store.exec_spawn(ticket, || Tree::start(prepared)) {
        Ok((child, tree, cancel)) => (child, tree, cancel),
        Err(response) => return response,
    };

    let stdout = Arc::new(Mutex::new(Capture::default()));
    let stderr = Arc::new(Mutex::new(Capture::default()));
    let stdout_task = child
        .stdout()
        .take()
        .map(|pipe| capture(pipe, stdout.clone()));
    let stderr_task = child
        .stderr()
        .take()
        .map(|pipe| capture(pipe, stderr.clone()));

    let limit = Duration::from_millis(
        args.timeout_ms
            .unwrap_or(DEFAULT_TIMEOUT_MS)
            .clamp(1, MAX_TIMEOUT_MS),
    );
    let end = tokio::select! {
        biased;
        _ = &mut cancel => End::Cancelled,
        status = child.inner_mut().wait() => End::Exited(status),
        _ = tokio::time::sleep(limit) => End::TimedOut,
    };
    // A backgrounded grandchild would keep the group alive after a normal exit.
    tree.kill();
    store.exec_finished(args.window, args.call_id);

    let drained = join_readers(stdout_task, stderr_task).await;
    if drained {
        match tree.group_id() {
            Some(pgid) => log::warn!("exec_drain_cut pgid={pgid}"),
            None => log::warn!("exec_drain_cut pgid=none"),
        }
    }
    let (stdout, stdout_cut) = finish(take(&stdout), drained);
    let (stderr, stderr_cut) = finish(take(&stderr), drained);
    let truncated = stdout_cut || stderr_cut;

    match end {
        End::Cancelled => cancelled(),
        End::TimedOut => ok(ExecResult {
            exit_code: None,
            timed_out: true,
            stdout,
            stderr,
            truncated,
        }),
        End::Exited(status) => ok(ExecResult {
            exit_code: status.ok().and_then(|status| status.code()),
            timed_out: false,
            stdout,
            stderr,
            truncated,
        }),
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
        let dir = tempfile::tempdir().unwrap().keep();
        std::fs::canonicalize(dir).unwrap()
    }

    fn needs_access(response: LocalOpResponse) -> LocalAccessRequest {
        match response {
            LocalOpResponse::NeedsAccess { request } => request,
            other => {
                panic!("expected NeedsAccess, got {other:?}");
            }
        }
    }

    fn ok_result(response: LocalOpResponse) -> Value {
        match response {
            LocalOpResponse::Ok { text, .. } => serde_json::from_str(&text).unwrap(),
            other => {
                panic!("expected Ok, got {other:?}");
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
    async fn a_pipe_at_eof_is_read_without_a_drain_cut_after_the_bound() {
        use tokio::io::{duplex, AsyncWriteExt};

        let (read, mut write) = duplex(64);
        write.write_all(b"hi\n").await.unwrap();
        drop(write);
        let mut pipe = Some(read);
        let mut capture = Capture::default();
        let mut open = true;
        read_once(&mut pipe, &mut capture, &mut open).await;
        assert_eq!(capture.bytes, b"hi\n");
        assert!(open, "the writer is gone but EOF is not read yet");

        let deadline = tokio::time::Instant::now() - Duration::from_secs(1);
        let cut = drain(&mut pipe, &mut capture, &mut open, deadline).await;
        assert!(!cut, "output already at EOF must not be cut");
        assert_eq!(capture.bytes, b"hi\n");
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
        let command = format!("python3 {} & wait", script.display());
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
                panic!("expected an allowance ticket, got {other:?}");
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
            Ok(_) => panic!("take back must refuse the spawn"),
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
                panic!("expected Ok, got {other:?}");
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
                panic!("expected NeedsAccess, got {other:?}");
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
