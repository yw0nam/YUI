//! Shell command execution (`exec_command`) using `crate::mcp_host::tree::Tree`.

use super::fs_ops::LocalOpResponse;
use super::path_guard::{canonicalize_existing, display_path, map_io_error};
use super::store::LocalAccessStore;
use crate::mcp_host::tree::Tree;
use process_wrap::tokio::CommandWrap;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::sync::Notify;

const DEFAULT_TIMEOUT_MS: u64 = 30_000;
const MAX_TIMEOUT_MS: u64 = 60_000;
const STREAM_CAP_BYTES: usize = 16 * 1024;
const TOTAL_CAP_BYTES: usize = 32 * 1024;
const EARLY_CANCEL_CAP: usize = 64;
const TRUNCATED_SUFFIX: &str = "\n[output truncated]";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ExecResponse {
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

struct ActiveEntry {
    preset_id: String,
    tree: Tree,
    cancel: Arc<Notify>,
}

#[derive(Default)]
struct ActiveState {
    entries: HashMap<String, ActiveEntry>,
    early_cancelled: Vec<String>,
}

#[derive(Default)]
pub struct ActiveExecs {
    state: Mutex<ActiveState>,
}

impl ActiveExecs {
    pub fn new() -> Self {
        Self::default()
    }

    fn register(&self, call_id: &str, preset_id: &str, tree: Tree, cancel: Arc<Notify>) -> bool {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(pos) = state.early_cancelled.iter().position(|id| id == call_id) {
            state.early_cancelled.remove(pos);
            return false;
        }
        state.entries.insert(
            call_id.to_owned(),
            ActiveEntry {
                preset_id: preset_id.to_owned(),
                tree,
                cancel,
            },
        );
        true
    }

    fn unregister(&self, call_id: &str) {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.entries.remove(call_id);
    }

    pub fn cancel_call(&self, call_id: &str) {
        let to_kill = {
            let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(entry) = state.entries.get(call_id) {
                Some((entry.tree.clone(), entry.cancel.clone()))
            } else {
                if state.early_cancelled.len() >= EARLY_CANCEL_CAP {
                    state.early_cancelled.remove(0);
                }
                if !state.early_cancelled.iter().any(|id| id == call_id) {
                    state.early_cancelled.push(call_id.to_owned());
                }
                None
            }
        };
        if let Some((tree, cancel)) = to_kill {
            tree.kill();
            cancel.notify_waiters();
        }
    }

    pub fn cancel_preset(&self, preset_id: &str) {
        let to_kill: Vec<(Tree, Arc<Notify>)> = {
            let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            state
                .entries
                .values()
                .filter(|e| e.preset_id == preset_id)
                .map(|e| (e.tree.clone(), e.cancel.clone()))
                .collect()
        };
        for (tree, cancel) in to_kill {
            tree.kill();
            cancel.notify_waiters();
        }
    }

    pub fn kill_all(&self) {
        let to_kill: Vec<(Tree, Arc<Notify>)> = {
            let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            state
                .entries
                .values()
                .map(|e| (e.tree.clone(), e.cancel.clone()))
                .collect()
        };
        for (tree, cancel) in to_kill {
            tree.kill();
            cancel.notify_waiters();
        }
    }
}

fn build_shell_command(command: &str, cwd: &Path) -> CommandWrap {
    #[cfg(unix)]
    {
        CommandWrap::with_new("/bin/sh", |cmd| {
            cmd.args(["-c", command])
                .current_dir(cwd)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
        })
    }
    #[cfg(windows)]
    {
        CommandWrap::with_new("cmd.exe", |cmd| {
            cmd.args(["/d", "/s", "/c"])
                .raw_arg(format!("\"{command}\""))
                .current_dir(cwd)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
        })
    }
}

async fn read_stream_capped<R: AsyncRead + Unpin>(mut reader: R, cap: usize) -> (Vec<u8>, bool) {
    let mut buf = Vec::with_capacity(cap.min(4096));
    let mut chunk = [0u8; 4096];
    let mut truncated = false;

    loop {
        match reader.read(&mut chunk).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if buf.len() < cap {
                    let take = (cap - buf.len()).min(n);
                    buf.extend_from_slice(&chunk[..take]);
                    if take < n {
                        truncated = true;
                    }
                } else {
                    truncated = true;
                }
            }
        }
    }
    (buf, truncated)
}

fn floor_char_boundary(s: &str, max_bytes: usize) -> usize {
    if max_bytes >= s.len() {
        return s.len();
    }
    let mut idx = max_bytes;
    while idx > 0 && !s.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

fn finalize_stream(bytes: Vec<u8>, stream_truncated: bool, budget: usize) -> (String, bool) {
    let lossy = String::from_utf8_lossy(&bytes);
    let mut truncated = stream_truncated;
    let limit = if lossy.len() > budget {
        truncated = true;
        floor_char_boundary(&lossy, budget)
    } else {
        lossy.len()
    };
    let mut out = lossy[..limit].to_owned();
    if truncated {
        out.push_str(TRUNCATED_SUFFIX);
    }
    (out, truncated)
}

pub async fn exec_command(
    store: &LocalAccessStore,
    active: &ActiveExecs,
    preset_id: &str,
    call_id: &str,
    command: &str,
    cwd: &str,
    timeout_ms: Option<u64>,
) -> Result<ExecResponse, LocalOpResponse> {
    let canonical_cwd = canonicalize_existing(cwd)?;
    let meta = std::fs::metadata(&canonical_cwd).map_err(|e| map_io_error(&canonical_cwd, e))?;
    if !meta.is_dir() {
        return Err(LocalOpResponse::Error {
            message: "error: cwd must be an existing directory".into(),
        });
    }

    if !store.check_exec(preset_id) {
        return Err(LocalOpResponse::NeedsGrant {
            request_token: String::new(),
            kind: "exec".into(),
            folder_path: canonical_cwd.to_string_lossy().into_owned(),
            display_path: display_path(&canonical_cwd),
        });
    }

    let timeout = Duration::from_millis(
        timeout_ms
            .unwrap_or(DEFAULT_TIMEOUT_MS)
            .clamp(1, MAX_TIMEOUT_MS),
    );

    let wrapped = build_shell_command(command, &canonical_cwd);
    let (mut child, tree) = Tree::start(wrapped).map_err(|e| map_io_error(&canonical_cwd, e))?;

    let stdout_pipe = child.stdout().take();
    let stderr_pipe = child.stderr().take();

    let stdout_task = tokio::spawn(async move {
        match stdout_pipe {
            Some(s) => read_stream_capped(s, STREAM_CAP_BYTES).await,
            None => (Vec::new(), false),
        }
    });
    let stderr_task = tokio::spawn(async move {
        match stderr_pipe {
            Some(s) => read_stream_capped(s, STREAM_CAP_BYTES).await,
            None => (Vec::new(), false),
        }
    });

    let cancel = Arc::new(Notify::new());
    if !active.register(call_id, preset_id, tree.clone(), cancel.clone()) {
        tree.kill();
        let _ = child.wait().await;
        let _ = stdout_task.await;
        let _ = stderr_task.await;
        return Err(LocalOpResponse::Error {
            message: "error: command cancelled".into(),
        });
    }

    let mut timed_out = false;
    let mut cancelled = false;
    let status = tokio::select! {
        res = child.wait() => res.ok(),
        _ = tokio::time::sleep(timeout) => {
            timed_out = true;
            tree.kill();
            let _ = child.wait().await;
            None
        }
        _ = cancel.notified() => {
            cancelled = true;
            tree.kill();
            let _ = child.wait().await;
            None
        }
    };

    active.unregister(call_id);

    let (stdout_bytes, stdout_stream_trunc) = stdout_task.await.unwrap_or_default();
    let (stderr_bytes, stderr_stream_trunc) = stderr_task.await.unwrap_or_default();

    if cancelled {
        return Err(LocalOpResponse::Error {
            message: "error: command cancelled".into(),
        });
    }

    let stdout_budget = STREAM_CAP_BYTES.min(TOTAL_CAP_BYTES);
    let (stdout, stdout_trunc) = finalize_stream(stdout_bytes, stdout_stream_trunc, stdout_budget);
    let remaining_budget = TOTAL_CAP_BYTES.saturating_sub(stdout.len());
    let stderr_budget = STREAM_CAP_BYTES.min(remaining_budget);
    let (stderr, stderr_trunc) = finalize_stream(stderr_bytes, stderr_stream_trunc, stderr_budget);

    Ok(ExecResponse {
        exit_code: status.and_then(|s| s.code()),
        timed_out,
        stdout,
        stderr,
        truncated: stdout_trunc || stderr_trunc,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn exec_requires_grant_and_runs_with_stdout_stderr_and_timeout() {
        let dir = tempdir().unwrap();
        let store = LocalAccessStore::new(|_| {});
        let active = ActiveExecs::new();

        let ungranted = exec_command(
            &store,
            &active,
            "p1",
            "c1",
            "echo hi",
            &dir.path().to_string_lossy(),
            None,
        )
        .await;
        assert!(matches!(ungranted, Err(LocalOpResponse::NeedsGrant { .. })));

        store.grant_exec("p1").unwrap();

        let ok = exec_command(
            &store,
            &active,
            "p1",
            "c2",
            "echo out && echo err >&2",
            &dir.path().to_string_lossy(),
            Some(5_000),
        )
        .await
        .unwrap();
        assert_eq!(ok.exit_code, Some(0));
        assert!(!ok.timed_out);
        assert!(ok.stdout.contains("out"));
        assert!(ok.stderr.contains("err"));

        let timed = exec_command(
            &store,
            &active,
            "p1",
            "c3",
            "sleep 5",
            &dir.path().to_string_lossy(),
            Some(100),
        )
        .await
        .unwrap();
        assert!(timed.timed_out);
    }
}
