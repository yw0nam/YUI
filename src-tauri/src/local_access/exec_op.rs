//! Shell command execution (`exec_command`) using `crate::mcp_host::tree::Tree`.

use super::fs_ops::LocalOpResponse;
use super::store::LocalAccessStore;
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ExecResponse {
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

#[derive(Default)]
pub struct ActiveExecs {
    _private: (),
}

impl ActiveExecs {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel_call(&self, call_id: &str) {
        let _ = call_id;
    }

    pub fn cancel_preset(&self, preset_id: &str) {
        let _ = preset_id;
    }

    pub fn kill_all(&self) {}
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
    let _ = (store, active, preset_id, call_id, command, cwd, timeout_ms);
    Err(LocalOpResponse::Error {
        message: "stub".into(),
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
