//! The PATH plugin servers start with and resolve their command against.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;

/// The login shell is killed after this long.
#[cfg(target_os = "macos")]
const SHELL_LIMIT: Duration = Duration::from_secs(10);

/// The login shell's 10 s kill plus margin.
const LOGIN_PATH_WAIT: Duration = Duration::from_secs(11);

type Source = Arc<dyn Fn() -> Option<OsString> + Send + Sync>;

/// The login shell PATH, read on its own thread: kept once read, read again after a failure.
pub struct LoginPath {
    /// `None` where no login PATH applies.
    source: Option<Source>,
    /// `None` while a read runs.
    state: watch::Sender<Option<Option<OsString>>>,
}

impl LoginPath {
    /// Starts the first read, so the caller never waits on the shell.
    #[cfg(any(test, target_os = "macos"))]
    pub fn start(read: impl Fn() -> Option<OsString> + Send + Sync + 'static) -> Self {
        let login = Self {
            source: Some(Arc::new(read)),
            state: watch::Sender::new(None),
        };
        login.read();
        login
    }

    /// No login PATH: every server inherits the app's PATH.
    #[cfg(any(test, not(target_os = "macos")))]
    pub fn none() -> Self {
        Self {
            source: None,
            state: watch::Sender::new(None),
        }
    }

    /// The login shell PATH on macOS; none elsewhere.
    pub fn platform() -> Self {
        #[cfg(target_os = "macos")]
        return Self::start(login_path);
        #[cfg(not(target_os = "macos"))]
        Self::none()
    }

    fn read(&self) {
        let (Some(source), state) = (self.source.clone(), self.state.clone()) else {
            return;
        };
        std::thread::spawn(move || {
            state.send_replace(Some(source()));
        });
    }

    /// The login PATH, or `None` when none applies, the read failed, or it is still pending after
    /// 11 s; a failed read runs again first.
    pub async fn get(&self) -> Option<OsString> {
        self.source.as_ref()?;
        let failed = self.state.send_if_modified(|state| {
            let failed = matches!(state, Some(None));
            if failed {
                *state = None;
            }
            failed
        });
        if failed {
            self.read();
        }
        let mut state = self.state.subscribe();
        let read = tokio::time::timeout(LOGIN_PATH_WAIT, state.wait_for(Option::is_some)).await;
        let Ok(Ok(path)) = read else {
            log::warn!("mcp_host_login_path_pending");
            return None;
        };
        (*path).clone().flatten()
    }
}

/// The PATH of `$SHELL` (else `/bin/zsh`) started as an interactive login shell.
#[cfg(target_os = "macos")]
fn login_path() -> Option<OsString> {
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/zsh".into());
    read_login_path(&shell)
        .inspect_err(|reason| log::warn!("mcp_host_login_path_failed reason={reason}"))
        .ok()
}

#[cfg(target_os = "macos")]
fn read_login_path(shell: &OsStr) -> Result<OsString, String> {
    use nix::sys::signal::{killpg, Signal};
    use nix::unistd::Pid;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::Instant;

    let deadline = Instant::now() + SHELL_LIMIT;
    let mut command = Command::new(shell);
    command
        .args([
            "-l",
            "-i",
            "-c",
            r"printf '\n__YUI_PATH__\n'; /usr/bin/printenv PATH; printf '__YUI_PATH__\n'",
        ])
        .env("YUI_RESOLVING_ENVIRONMENT", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // A new session has no controlling terminal, so the interactive shell cannot stop on it.
    // SAFETY: `setsid` is async-signal-safe.
    unsafe {
        command.pre_exec(|| nix::unistd::setsid().map(drop).map_err(Into::into));
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("{} {e}", shell.to_string_lossy()))?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let path = read_path(stdout, deadline);
    if matches!(child.try_wait(), Ok(None)) {
        let _ = killpg(Pid::from_raw(child.id() as i32), Signal::SIGKILL);
    }
    let _ = child.wait();
    path
}

/// Reads `stdout` until it holds the PATH, at most 64 KiB and before `deadline`; dropping it then
/// leaves no reader behind for a process that keeps the pipe open.
#[cfg(target_os = "macos")]
fn read_path(
    mut stdout: std::process::ChildStdout,
    deadline: std::time::Instant,
) -> Result<OsString, String> {
    use nix::errno::Errno;
    use nix::poll::{poll, PollFd, PollFlags};
    use std::io::Read;
    use std::os::fd::AsFd;

    const LIMIT: usize = 64 * 1024;
    let timeout = || Err("timeout".to_string());
    let left = || deadline.saturating_duration_since(std::time::Instant::now());
    let mut output = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let room = LIMIT - output.len();
        if room == 0 {
            return Err("output over 64 KiB".to_string());
        }
        let ms = u16::try_from(left().as_millis()).unwrap_or(u16::MAX);
        if ms == 0 {
            return timeout();
        }
        match poll(&mut [PollFd::new(stdout.as_fd(), PollFlags::POLLIN)], ms) {
            Ok(0) => return timeout(),
            Ok(_) => {}
            Err(Errno::EINTR) => continue,
            Err(e) => return Err(e.to_string()),
        }
        // Readable after the poll, so the read does not block.
        if left().is_zero() {
            return timeout();
        }
        match stdout.read(&mut chunk[..room.min(4096)]) {
            Ok(0) => return Err("no PATH in the output".to_string()),
            Ok(n) => output.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.to_string()),
        }
        if let Some(path) = parse_path(&output) {
            return if left().is_zero() {
                timeout()
            } else {
                Ok(path)
            };
        }
    }
}

/// The PATH `printenv` wrote between two `__YUI_PATH__` lines, without its newline.
#[cfg(target_os = "macos")]
fn parse_path(output: &[u8]) -> Option<OsString> {
    use std::os::unix::ffi::OsStringExt;

    const MARK: &[u8] = b"__YUI_PATH__\n";
    let find = |bytes: &[u8]| bytes.windows(MARK.len()).position(|w| w == MARK);
    let start = find(output)? + MARK.len();
    let len = find(&output[start..])?;
    let path = output[start..start + len].strip_suffix(b"\n")?;
    (!path.is_empty()).then(|| OsString::from_vec(path.to_vec()))
}

/// The manifest's own PATH after expansion, else the login PATH, else `None` to inherit.
pub fn effective_path(
    login: Option<&OsStr>,
    manifest_env: &HashMap<String, String>,
) -> Option<OsString> {
    manifest_env
        .iter()
        .find(|(key, _)| is_path_key(key))
        .map(|(_, path)| OsString::from(path))
        .or_else(|| login.map(OsStr::to_os_string))
}

/// Environment keys are case-insensitive on Windows.
pub fn is_path_key(key: &str) -> bool {
    if cfg!(windows) {
        key.eq_ignore_ascii_case("PATH")
    } else {
        key == "PATH"
    }
}

/// A bare command found on `path` (else the process PATH), with PATHEXT on Windows; any other
/// command unchanged.
pub fn resolve(command: &str, path: Option<&OsStr>, cwd: &Path) -> std::io::Result<PathBuf> {
    if command.contains(std::path::is_separator) {
        return Ok(PathBuf::from(command));
    }
    let process = std::env::var_os("PATH");
    which::which_in(command, path.or(process.as_deref()), cwd).map_err(|_| {
        std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("command not found: {command}"),
        )
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::server::Phase;
    use super::super::snapshot::Status;
    use super::super::test_support::{
        fixture_copy, host_with_login_source, require_python, temp_dir,
    };
    use super::LoginPath;
    use serde_json::{json, Value};
    use std::ffi::OsString;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    /// A new folder holding an executable `yui-fixture-server` with the shell `body`.
    fn bin_dir(body: &str) -> PathBuf {
        let dir = temp_dir();
        let script = dir.join("yui-fixture-server");
        std::fs::write(&script, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        dir
    }

    /// The status, failed phase and reason of the fixture server launched as the bare
    /// `yui-fixture-server`.
    async fn start(
        login_path: &str,
        manifest_path: Option<&str>,
    ) -> (Status, Option<Phase>, Option<String>) {
        let folder = fixture_copy("yui-test");
        let mcp = folder.join(".mcp.json");
        let mut config: Value =
            serde_json::from_str(&std::fs::read_to_string(&mcp).unwrap()).unwrap();
        config["mcpServers"]["main"]["command"] = json!("yui-fixture-server");
        if let Some(path) = manifest_path {
            config["mcpServers"]["main"]["env"]["PATH"] = json!(path);
        }
        std::fs::write(&mcp, config.to_string()).unwrap();
        let login_path = OsString::from(login_path);
        let host = host_with_login_source(&temp_dir(), move || Some(login_path.clone()));
        host.add(folder).unwrap();
        host.enable("yui-test").await.unwrap();
        let server = host.snapshot().plugins[0].servers[0].clone();
        host.shutdown().await;
        (server.status, server.phase, server.reason)
    }

    #[tokio::test]
    async fn a_failed_login_path_read_runs_again_and_a_success_is_kept() {
        let (release, gate) = std::sync::mpsc::channel::<()>();
        let gate = Mutex::new(gate);
        let reads = Arc::new(AtomicUsize::new(0));
        let counted = reads.clone();
        let login = LoginPath::start(move || {
            if counted.fetch_add(1, Ordering::SeqCst) == 0 {
                // The first read fails only once the first wait has begun.
                let _ = gate.lock().unwrap().recv();
                return None;
            }
            Some("/opt/homebrew/bin".into())
        });
        let (first, ()) = tokio::join!(login.get(), async { release.send(()).unwrap() });
        assert_eq!(first, None);
        assert_eq!(login.get().await, Some("/opt/homebrew/bin".into()));
        assert_eq!(login.get().await, Some("/opt/homebrew/bin".into()));
        assert_eq!(reads.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_bare_command_is_found_on_the_manifest_path_else_the_login_path() {
        require_python();
        let server = format!("{}:/usr/bin:/bin", bin_dir("exec python3 \"$@\"").display());
        let failing = format!("{}:/usr/bin:/bin", bin_dir("exit 1").display());
        assert_eq!(start(&server, None).await, (Status::Running, None, None));
        assert_eq!(
            start("/usr/bin:/bin", None).await,
            (
                Status::Failed,
                Some(Phase::Spawn),
                Some("command not found: yui-fixture-server".to_string())
            )
        );
        assert_eq!(
            start(&failing, Some(&server)).await,
            (Status::Running, None, None)
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_login_shell_path_read_sets_the_environment_marker() {
        let body = r#"printf '\n__YUI_PATH__\n%s\n__YUI_PATH__\n' "$YUI_RESOLVING_ENVIRONMENT""#;
        let result = super::read_login_path(bin_dir(body).join("yui-fixture-server").as_os_str());
        assert_eq!(result, Ok("1".into()));
    }
}
