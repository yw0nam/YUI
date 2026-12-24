//! Runs one non-interactive local command under the store's Ask, Run once or session allowance.

use super::fs_ops::LocalOpResponse;
use super::path_guard::{display_path, validate_raw_path};
use super::store::LocalAccessStore;
use crate::process::tree::Tree;
use process_wrap::tokio::CommandWrap;
use serde::Serialize;
use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::time::{sleep_until, timeout_at, Instant};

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
async fn drain<R: AsyncRead + Unpin>(
    pipe: &mut Option<R>,
    capture: &mut Capture,
    open: &mut bool,
    deadline: Instant,
) -> bool {
    while *open {
        let Some(reader) = pipe.as_mut() else {
            *open = false;
            return false;
        };
        let mut chunk = [0u8; 8192];
        match timeout_at(deadline, reader.read(&mut chunk)).await {
            // The read is polled before the deadline, so an EOF already ready wins.
            Err(_) => return true,
            Ok(Ok(0)) => {
                *open = false;
                return false;
            }
            Ok(Ok(n)) => {
                push(capture, &chunk[..n]);
                if Instant::now() >= deadline {
                    return true;
                }
            }
            Ok(Err(error)) if error.kind() == io::ErrorKind::Interrupted => {}
            Ok(Err(_)) => {
                *open = false;
                return false;
            }
        }
    }
    false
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

#[cfg(unix)]
fn shell(command: &str, path: Option<&OsString>, cwd: &Path, guard: Option<&Path>) -> CommandWrap {
    let (program, args): (PathBuf, Vec<OsString>) = match guard {
        Some(guard) => crate::process::guard::guarded(guard, command),
        None => ("/bin/sh".into(), vec!["-c".into(), command.into()]),
    };
    CommandWrap::with_new(program, |c| {
        c.args(args)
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
fn shell(
    command: &str,
    _path: Option<&OsString>,
    cwd: &Path,
    _guard: Option<&Path>,
) -> CommandWrap {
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

enum End {
    Exited(io::Result<std::process::ExitStatus>),
    TimedOut,
    Cancelled,
}

pub async fn exec(
    store: &LocalAccessStore,
    path: Option<OsString>,
    guard: Option<&Path>,
    args: ExecArgs<'_>,
) -> LocalOpResponse {
    let cwd = match validate_raw_path(args.cwd)
        .ok()
        .and_then(|cwd| std::fs::canonicalize(cwd).ok())
    {
        Some(cwd) if cwd.is_dir() => cwd,
        _ => return cwd_error(),
    };
    let ticket = match store.exec_request(&args, &cwd) {
        Ok(ticket) => ticket,
        Err(response) => return response,
    };
    // cmd.exe refuses a \\?\ verbatim cwd; the canonical path stays for allowance matching.
    let spawn_cwd = PathBuf::from(display_path(&cwd));
    let prepared = shell(args.command, path.as_ref(), &spawn_cwd, guard);
    let (mut child, tree, mut cancel) = match store.exec_spawn(ticket, || Tree::start(prepared)) {
        Ok(spawned) => spawned,
        Err(response) => return response,
    };

    let mut stdout_pipe = child.stdout().take();
    let mut stderr_pipe = child.stderr().take();
    let mut stdout = Capture::default();
    let mut stderr = Capture::default();
    let mut stdout_open = stdout_pipe.is_some();
    let mut stderr_open = stderr_pipe.is_some();
    let limit = Duration::from_millis(
        args.timeout_ms
            .unwrap_or(DEFAULT_TIMEOUT_MS)
            .clamp(1, MAX_TIMEOUT_MS),
    );
    let limit_at = Instant::now() + limit;
    let end = loop {
        tokio::select! {
            biased;
            _ = &mut cancel => break End::Cancelled,
            status = child.inner_mut().wait() => break End::Exited(status),
            _ = sleep_until(limit_at) => break End::TimedOut,
            _ = read_once(&mut stdout_pipe, &mut stdout, &mut stdout_open), if stdout_open => {}
            _ = read_once(&mut stderr_pipe, &mut stderr, &mut stderr_open), if stderr_open => {}
        }
    };
    // A backgrounded grandchild would keep the group alive after a normal exit.
    let deadline = Instant::now() + DRAIN_LIMIT;
    tree.kill();
    if !matches!(end, End::Exited(_)) {
        // killpg can fail; the child's own kill keeps the reap from hanging.
        let _ = child.inner_mut().start_kill();
        let _ = timeout_at(deadline, child.inner_mut().wait()).await;
    }
    store.exec_finished(args.window, args.call_id);

    let (stdout_cut, stderr_cut) = tokio::join!(
        drain(&mut stdout_pipe, &mut stdout, &mut stdout_open, deadline),
        drain(&mut stderr_pipe, &mut stderr, &mut stderr_open, deadline),
    );
    let drained = stdout_cut || stderr_cut;
    if drained {
        match tree.group_id() {
            Some(pgid) => log::warn!("exec_drain_cut pgid={pgid}"),
            None => log::warn!("exec_drain_cut pgid=none"),
        }
    }
    let (stdout, stdout_cut) = finish(stdout, drained);
    let (stderr, stderr_cut) = finish(stderr, drained);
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
    use crate::process::test_support::{eventually_gone, require_python};
    use serde_json::{json, Value};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    fn new_store() -> LocalAccessStore {
        LocalAccessStore::new(Duration::from_secs(5), |_| {})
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

    /// Runs `command` once and returns its result after this command is allowed here.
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

    /// Waits for the command to write its background pid, then reads it.
    async fn await_pid(path: &Path) -> i32 {
        for _ in 0..40 {
            if let Ok(text) = std::fs::read_to_string(path) {
                if let Ok(pid) = text.trim().parse() {
                    return pid;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the command wrote no pid file");
    }

    /// Waits until the command has started, proven by its marker file.
    async fn await_file(path: &Path) {
        for _ in 0..40 {
            if path.exists() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the command did not start");
    }

    #[tokio::test]
    async fn a_cwd_under_the_home_folder_asks_with_its_full_path() {
        let store = LocalAccessStore::new(Duration::from_secs(5), |_| {});
        let home = std::fs::canonicalize(std::env::home_dir().unwrap()).unwrap();
        let request = needs_access(run(&store, "c1", "echo hi", Path::new("~"), None).await);
        assert_eq!(request.folder_path, display_path(&home));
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
        let pid = await_pid(&pidfile).await;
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
        let result = allowed_result(&store, &command, &dir, Some(1_500)).await;
        assert!(started.elapsed() < Duration::from_secs(6));
        assert_eq!(result["timed_out"], json!(true));
        assert_eq!(result["exit_code"], Value::Null);
        let pid = await_pid(&pidfile).await;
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
        let ready = dir.join("ready");
        let script = dir.join("hold.py");
        std::fs::write(
            &script,
            format!(
                "import os, time\nos.setsid()\nopen({:?}, 'w').close()\nprint('held', flush=True)\ntime.sleep(30)\n",
                ready.to_string_lossy()
            ),
        )
        .unwrap();
        let command = format!("python3 {} & wait", script.display());
        let store = Arc::new(new_store());
        let allowance = needs_access(run(&store, "c1", &command, &dir, None).await);
        store
            .answer(&allowance.id, "ask", Answer::Allow, None)
            .unwrap();

        let started = Instant::now();
        let call = {
            let store = store.clone();
            let command = command.clone();
            let dir = dir.clone();
            tokio::spawn(async move { run(&store, "c2", &command, &dir, Some(2_000)).await })
        };
        // The timeout must not beat python's detach, or the cut would not be the drain's.
        let mut detached = false;
        for _ in 0..30 {
            if ready.exists() {
                detached = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(detached, "python3 did not detach before the timeout");
        let response = tokio::time::timeout(Duration::from_secs(10), call)
            .await
            .expect("the drain bound ends the wait")
            .unwrap();
        assert!(started.elapsed() < Duration::from_secs(8));
        let result = ok_result(response);
        assert_eq!(result["timed_out"], json!(true));
        assert_eq!(result["truncated"], json!(true));
        let stdout = result["stdout"].as_str().unwrap();
        assert!(stdout.ends_with("\n[output cut: a background process outlived the command]"));
    }

    #[tokio::test]
    async fn take_back_kills_a_running_command() {
        let dir = dir();
        let store = Arc::new(new_store());
        let marker = dir.join("started");
        let command = format!("touch {}; sleep 30", marker.display());
        let request = needs_access(run(&store, "c1", &command, &dir, None).await);
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        let id = store.snapshot().commands[0].id.clone();

        let running = {
            let store = store.clone();
            let command = command.clone();
            let dir = dir.clone();
            tokio::spawn(async move { run(&store, "c2", &command, &dir, None).await })
        };
        await_file(&marker).await;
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
    async fn take_back_all_kills_a_running_command() {
        let dir = dir();
        let store = Arc::new(new_store());
        let marker = dir.join("started");
        let command = format!("touch {}; sleep 30", marker.display());
        let request = needs_access(run(&store, "c1", &command, &dir, None).await);
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);

        let running = {
            let store = store.clone();
            let command = command.clone();
            let dir = dir.clone();
            tokio::spawn(async move { run(&store, "c2", &command, &dir, None).await })
        };
        await_file(&marker).await;
        store.take_back_all();
        let response = tokio::time::timeout(Duration::from_secs(2), running)
            .await
            .expect("the running command returns after Take back all")
            .unwrap();
        assert_eq!(
            response,
            LocalOpResponse::Error {
                message: "error: command cancelled".into()
            }
        );
    }

    #[tokio::test]
    async fn a_run_once_answer_runs_the_retry_once_and_then_asks_again() {
        let dir = dir();
        let store = new_store();
        let request = needs_access(run(&store, "c1", "echo hi", &dir, None).await);
        store
            .answer(&request.id, "ask", Answer::Once, None)
            .unwrap();

        let cwd = dir.to_string_lossy();
        let result = ok_result(
            exec(
                &store,
                None,
                None,
                ExecArgs {
                    window: "main",
                    call_id: "c1",
                    preset_id: "p1",
                    command: "echo hi",
                    cwd: &cwd,
                    timeout_ms: None,
                    once: Some(&request.id),
                    why: None,
                },
            )
            .await,
        );
        assert_eq!(result["exit_code"], json!(0));
        assert_eq!(result["stdout"], json!("hi\n"));
        assert!(store.snapshot().commands.is_empty());

        // The same answer cannot run a second time.
        let refused = exec(
            &store,
            None,
            None,
            ExecArgs {
                window: "main",
                call_id: "c1",
                preset_id: "p1",
                command: "echo hi",
                cwd: &cwd,
                timeout_ms: None,
                once: Some(&request.id),
                why: None,
            },
        )
        .await;
        assert_eq!(
            refused,
            LocalOpResponse::Error {
                message: "error: the Run once answer was used, stopped or expired".into()
            }
        );

        // The Run once answer is one-shot; a later call asks again.
        assert!(matches!(
            run(&store, "c2", "echo hi", &dir, None).await,
            LocalOpResponse::NeedsAccess { .. }
        ));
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

        let cwd_text = dir.to_string_lossy();
        let args = ExecArgs {
            window: "main",
            call_id: "c2",
            preset_id: "p1",
            command: "echo hi",
            cwd: &cwd_text,
            timeout_ms: None,
            once: None,
            why: None,
        };
        let ticket = match store.exec_request(&args, &dir) {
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
        let cwd = std::fs::canonicalize(&dir).unwrap();
        let store = new_store();
        let command = r#""%SystemRoot%\System32\cmd.exe" /d /s /c cd"#;
        let result = allowed_result(&store, command, &dir).await;
        assert_eq!(result["exit_code"], json!(0));
        let stdout = result["stdout"].as_str().unwrap();
        assert_eq!(
            stdout.trim_end(),
            crate::local_access::path_guard::display_path(&cwd)
        );
    }
}
