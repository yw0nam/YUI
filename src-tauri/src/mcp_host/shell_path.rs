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
    read_login_path()
        .inspect_err(|reason| log::warn!("mcp_host_login_path_failed reason={reason}"))
        .ok()
}

#[cfg(target_os = "macos")]
fn read_login_path() -> Result<OsString, String> {
    use nix::sys::signal::{killpg, Signal};
    use nix::unistd::Pid;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/zsh".into());
    let mut command = Command::new(&shell);
    command
        .args([
            "-l",
            "-i",
            "-c",
            r"printf '\n__YUI_PATH__\n'; printenv PATH; printf '__YUI_PATH__\n'",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // A new session has no controlling terminal, so the interactive shell cannot stop on it.
    // SAFETY: `setsid` is async-signal-safe.
    unsafe {
        command.pre_exec(|| nix::unistd::setsid().map(drop).map_err(Into::into));
    }
    let child = command
        .spawn()
        .map_err(|e| format!("{} {e}", shell.to_string_lossy()))?;
    let pid = Pid::from_raw(child.id() as i32);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || tx.send(child.wait_with_output()));
    let output = match rx.recv_timeout(SHELL_LIMIT) {
        Ok(output) => output.map_err(|e| e.to_string())?,
        Err(_) => {
            let _ = killpg(pid, Signal::SIGKILL);
            return Err("timeout".to_string());
        }
    };
    parse_path(&output.stdout).ok_or_else(|| format!("no PATH in the output, {}", output.status))
}

/// The PATH `printenv` wrote between two `__YUI_PATH__` lines, without its newline.
#[cfg(all(unix, any(target_os = "macos", test)))]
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
fn is_path_key(key: &str) -> bool {
    if cfg!(windows) {
        key.eq_ignore_ascii_case("PATH")
    } else {
        key == "PATH"
    }
}

/// A bare command found on `path` (else the process PATH), with PATHEXT on Windows; any other
/// command, or one not found, unchanged.
pub fn resolve(command: &str, path: Option<&OsStr>, cwd: &Path) -> PathBuf {
    if command.contains(std::path::is_separator) {
        return PathBuf::from(command);
    }
    let process = std::env::var_os("PATH");
    which::which_in(command, path.or(process.as_deref()), cwd)
        .unwrap_or_else(|_| PathBuf::from(command))
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::server::Phase;
    use super::super::snapshot::Status;
    use super::super::test_support::{
        fixture_copy, host_with_login_source, require_python, temp_dir,
    };
    use super::{parse_path, LoginPath};
    use serde_json::{json, Value};
    use std::ffi::OsString;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    /// A new folder holding an executable `yui-fixture-server` that runs python3 with its arguments.
    fn bin_dir() -> PathBuf {
        let dir = temp_dir();
        let script = dir.join("yui-fixture-server");
        std::fs::write(&script, "#!/bin/sh\nexec python3 \"$@\"\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        dir
    }

    /// The status and failed phase of the fixture server launched as the bare `yui-fixture-server`.
    async fn start(login_path: &str, manifest_path: Option<&str>) -> (Status, Option<Phase>) {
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
        (server.status, server.phase)
    }

    #[test]
    fn the_login_path_is_the_text_between_the_markers() {
        let output = b"motd\n\n__YUI_PATH__\n/opt/homebrew/bin:/usr/bin\n__YUI_PATH__\n";
        assert_eq!(
            parse_path(output),
            Some("/opt/homebrew/bin:/usr/bin".into())
        );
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
        let with_bin = format!("{}:/usr/bin:/bin", bin_dir().display());
        assert_eq!(start(&with_bin, None).await, (Status::Running, None));
        assert_eq!(
            start("/usr/bin:/bin", None).await,
            (Status::Failed, Some(Phase::Spawn))
        );
        assert_eq!(
            start("/usr/bin:/bin", Some(&with_bin)).await,
            (Status::Running, None)
        );
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::super::launch;
    use super::super::manifest::ServerSpec;
    use super::super::tree::Tree;
    use std::collections::HashMap;
    use std::ffi::OsStr;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[tokio::test]
    async fn a_bare_command_runs_a_cmd_file_on_the_path_with_its_arguments_intact() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let dir =
            std::env::temp_dir().join(format!("yui-shell-path-{}-{nanos}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(
            dir.join("tool.cmd"),
            "@echo off\r\necho %*> \"%~dp0args.txt\"\r\n",
        )
        .unwrap();
        let spec = ServerSpec {
            name: "main".to_string(),
            command: "tool".to_string(),
            args: vec!["a b".to_string(), "c".to_string()],
            env: HashMap::new(),
        };
        let command =
            launch::command(&spec, &dir, &dir.join("data"), Some(OsStr::new(&dir))).unwrap();
        let (mut child, _tree) = Tree::start(command).unwrap();
        child.stdin().take();
        let status = child.wait().await.unwrap();
        let written = std::fs::read_to_string(dir.join("args.txt"));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(status.success(), "{status}");
        assert_eq!(written.unwrap(), "\"a b\" c\r\n");
    }
}
