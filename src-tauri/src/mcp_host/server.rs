//! One running MCP server: start under a deadline, its stderr, its exit, and stop.

use super::client::HostClient;
use super::error::ErrorCode;
use super::launch;
use super::manifest::ServerSpec;
use super::orphans::{ProcessGroup, ProcessGroups};
use crate::log_rotation::DateRotatingFile;
use crate::process::tree::Tree;
use process_wrap::tokio::ChildWrapper;
use rmcp::model::Tool;
use rmcp::service::{Peer, RoleClient, RunningService, ServiceExt};
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::ffi::OsStr;
use std::fmt::Display;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use time::UtcOffset;
use tokio::io::AsyncReadExt;
use tokio::process::ChildStderr;

type Client = RunningService<RoleClient, HostClient>;

const TAIL_LINES: usize = 20;
/// How long a server gets to exit after its stdin closes, so it can act on what it already read.
const EXIT_GRACE: Duration = Duration::from_secs(1);
/// Bytes kept of one log line's text; the rest is dropped.
const MAX_LINE: usize = 2000;

/// One plugin's log file and its last 20 lines, with the plugin's secret values replaced.
pub struct PluginLog {
    plugin_id: String,
    /// Longest first, for `line_bytes`.
    secrets: Vec<String>,
    inner: Mutex<(DateRotatingFile, VecDeque<String>)>,
}

impl PluginLog {
    pub fn new(
        dir: PathBuf,
        plugin_id: &str,
        offset: UtcOffset,
        secrets: &BTreeMap<String, String>,
    ) -> Self {
        let mut secrets: Vec<String> = secrets
            .values()
            .filter(|v| !v.is_empty())
            .cloned()
            .collect();
        secrets.sort_by_key(|v| std::cmp::Reverse(v.len()));
        Self {
            plugin_id: plugin_id.to_string(),
            secrets,
            inner: Mutex::new((
                DateRotatingFile::new(dir, plugin_id.to_string(), "log", offset),
                VecDeque::new(),
            )),
        }
    }

    /// `text` with each run of secret values replaced by one `[secret]`.
    pub fn redact(&self, text: &str) -> String {
        redact(text, &self.secrets)
    }

    /// Bytes of one stderr line kept before its cut: room for a secret that crosses `MAX_LINE`.
    fn line_bytes(&self) -> usize {
        MAX_LINE + self.secrets.first().map_or(0, String::len)
    }

    /// Appends `[<server>] <text>` to the file and the tail, redacted, then cut to `MAX_LINE`.
    pub fn line(&self, server: &str, text: &str) {
        self.append(server, text, false);
    }

    /// `line` for `text` that `read_stderr` may have cut.
    fn append(&self, server: &str, text: &str, was_cut: bool) {
        let line = format!(
            "[{server}] {}",
            kept_line(text, was_cut, &self.secrets, MAX_LINE)
        );
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let (file, tail) = &mut *guard;
        if let Err(e) = file.write_all(format!("{line}\n").as_bytes()) {
            log::warn!("mcp_host_log_write_failed error={e}");
        }
        if tail.len() == TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line);
    }

    /// The stop line in the plugin log and the app log.
    fn stopped(&self, server: &str) {
        self.line(server, "stopped");
        log::info!(
            "mcp_server_stopped plugin={} server={server}",
            self.plugin_id
        );
    }

    pub fn tail(&self) -> Vec<String> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.1.iter().cloned().collect()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Phase {
    Spawn,
    Initialize,
    List,
}

impl Phase {
    pub fn as_str(self) -> &'static str {
        match self {
            Phase::Spawn => "spawn",
            Phase::Initialize => "initialize",
            Phase::List => "list",
        }
    }
}

impl Serialize for Phase {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

#[derive(Debug, PartialEq)]
pub struct Failure {
    pub phase: Phase,
    pub reason: String,
    pub code: Option<ErrorCode>,
}

pub struct Server {
    client: Client,
    pub tools: Vec<Tool>,
    name: String,
    log: Arc<PluginLog>,
    group: ProcessGroup,
    /// Owns the child and waits for its exit.
    watch: tokio::task::JoinHandle<()>,
    /// Set by stop, so the exit it causes is not reported as `exited`.
    stopping: Arc<AtomicBool>,
}

impl Server {
    pub fn peer(&self) -> &Peer<RoleClient> {
        self.client.peer()
    }

    /// Closes the connection, waits up to `EXIT_GRACE` for an exit, then kills the tree.
    pub async fn stop(mut self) {
        let exited = self.watch.is_finished();
        self.stopping.store(true, Ordering::SeqCst);
        let _ = self.client.close().await;
        if tokio::time::timeout(EXIT_GRACE, &mut self.watch)
            .await
            .is_err()
        {
            self.group.kill();
            if tokio::time::timeout(EXIT_GRACE, &mut self.watch)
                .await
                .is_err()
            {
                self.watch.abort();
                let _ = (&mut self.watch).await;
            }
        }
        if !exited {
            self.group.kill();
        }
        self.log.stopped(&self.name);
    }
}

/// A server process whose connection is not initialized yet.
pub struct Spawned {
    child: Box<dyn ChildWrapper>,
    group: ProcessGroup,
    name: String,
    log: Arc<PluginLog>,
    stopped: Arc<AtomicBool>,
}

impl Spawned {
    pub fn stopper(&self) -> Stopper {
        Stopper {
            group: self.group.clone(),
            stopped: self.stopped.clone(),
        }
    }

    pub fn stop(self) {
        kill_tree(&self.group, self.child);
        self.log.stopped(&self.name);
    }
}

/// Stops a server that is still starting, so its start ends as a stop and not a failure.
pub struct Stopper {
    group: ProcessGroup,
    stopped: Arc<AtomicBool>,
}

impl Stopper {
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.group.kill();
    }
}

/// Spawns the server and starts copying its stderr into the log.
pub fn spawn(
    spec: &ServerSpec,
    root: &Path,
    data: &Path,
    secrets: &BTreeMap<String, String>,
    login_path: Option<&OsStr>,
    log: Arc<PluginLog>,
    groups: &Arc<ProcessGroups>,
) -> Result<Spawned, Failure> {
    let (mut child, tree) = launch::command(spec, root, data, secrets, login_path)
        .and_then(Tree::start)
        .map_err(|e| failed(&log, &spec.name, Phase::Spawn, e.to_string(), None))?;
    if let Some(stderr) = child.stderr().take() {
        tokio::spawn(read_stderr(stderr, spec.name.clone(), log.clone()));
    }
    Ok(Spawned {
        group: groups.group(tree),
        child,
        name: spec.name.clone(),
        log,
        stopped: Arc::default(),
    })
}

/// Initializes and lists tools under `deadline`; `on_exit` gets the reason of a later exit.
pub async fn connect(
    spawned: Spawned,
    deadline: Duration,
    handler: HostClient,
    on_exit: impl FnOnce(String) + Send + 'static,
) -> Result<Server, Failure> {
    let Spawned {
        mut child,
        group,
        name,
        log,
        stopped,
    } = spawned;
    let end = |phase: Phase, reason: String, code: Option<ErrorCode>| {
        if stopped.load(Ordering::SeqCst) {
            log.stopped(&name);
            Failure {
                phase,
                reason: log.redact(&reason),
                code: None,
            }
        } else {
            failed(&log, &name, phase, reason, code)
        }
    };
    let until = tokio::time::Instant::now() + deadline;
    let stdout = child.stdout().take().expect("launch pipes stdout");
    let stdin = child.stdin().take().expect("launch pipes stdin");
    let serving = tokio::time::timeout_at(until, handler.serve((stdout, stdin))).await;
    let mut client = match within(serving, deadline) {
        Ok(client) => client,
        Err((reason, code)) => {
            kill_tree(&group, child);
            return Err(end(Phase::Initialize, reason, code));
        }
    };
    let listing = tokio::time::timeout_at(until, client.peer().list_all_tools()).await;
    let tools = match within(listing, deadline) {
        Ok(tools) => tools,
        Err((reason, code)) => {
            let _ = client.close().await;
            kill_tree(&group, child);
            return Err(end(Phase::List, reason, code));
        }
    };
    log.line(&name, "started");
    log::info!("mcp_server_started plugin={} server={name}", log.plugin_id);
    let (watch_name, watch_log) = (name.clone(), log.clone());
    let stopping = Arc::new(AtomicBool::new(false));
    let watch_stopping = stopping.clone();
    let watch_group = group.clone();
    let watch = tokio::spawn(async move {
        // The leader alone: a process group wrapper's own wait also waits for every orphan.
        let reason = match child.inner_mut().wait().await {
            Ok(status) => status
                .code()
                .map_or_else(|| status.to_string(), |code| format!("exit code {code}")),
            Err(e) => e.to_string(),
        };
        if watch_stopping.load(Ordering::SeqCst) {
            return;
        }
        watch_group.kill();
        watch_log.line(&watch_name, &format!("exited: {reason}"));
        log::info!(
            "mcp_server_exited plugin={} server={watch_name} reason={reason}",
            watch_log.plugin_id
        );
        on_exit(reason);
    });
    Ok(Server {
        client,
        tools,
        name,
        log,
        group,
        watch,
        stopping,
    })
}

fn failed(
    log: &PluginLog,
    server: &str,
    phase: Phase,
    reason: String,
    code: Option<ErrorCode>,
) -> Failure {
    let reason = log.redact(&reason);
    log.line(server, &format!("failed ({}): {reason}", phase.as_str()));
    log::error!(
        "mcp_server_start.failed plugin={} server={server} phase={} reason={reason}",
        log.plugin_id,
        phase.as_str()
    );
    Failure {
        phase,
        reason,
        code,
    }
}

fn within<T, E: Display>(
    outcome: Result<Result<T, E>, tokio::time::error::Elapsed>,
    deadline: Duration,
) -> Result<T, (String, Option<ErrorCode>)> {
    match outcome {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(e)) => Err((e.to_string(), None)),
        Err(_) => Err((
            format!("timed out after {} ms", deadline.as_millis()),
            Some(ErrorCode::StartTimeout),
        )),
    }
}

/// Splits stderr at newlines into the log; a longer line than the log keeps has its rest dropped.
async fn read_stderr(mut stderr: ChildStderr, server: String, log: Arc<PluginLog>) {
    let keep = log.line_bytes();
    let mut chunk = [0u8; 4096];
    let mut line = Vec::new();
    let mut discarding = false;
    while let Ok(n @ 1..) = stderr.read(&mut chunk).await {
        for &byte in &chunk[..n] {
            if byte == b'\n' {
                if !discarding {
                    log.line(&server, &String::from_utf8_lossy(&line));
                }
                line.clear();
                discarding = false;
            } else if !discarding {
                line.push(byte);
                if line.len() == keep {
                    log.append(&server, &String::from_utf8_lossy(whole_chars(&line)), true);
                    line.clear();
                    discarding = true;
                }
            }
        }
    }
    if !line.is_empty() {
        log.line(&server, &String::from_utf8_lossy(&line));
    }
}

/// `line` without a last character the cut left incomplete, so lossy decoding does not turn
/// its first bytes into a longer U+FFFD. Invalid bytes elsewhere stay for lossy decoding.
fn whole_chars(line: &[u8]) -> &[u8] {
    let lead = (line.len().saturating_sub(3)..line.len())
        .rev()
        .find(|&at| line[at] & 0xC0 != 0x80);
    match lead.map(|at| (at, std::str::from_utf8(&line[at..]))) {
        Some((at, Err(e))) if e.error_len().is_none() => &line[..at],
        _ => line,
    }
}

/// What the log keeps of `raw`, a line `read_stderr` cut when `was_cut`: its first `c` bytes,
/// redacted, then cut to `max_line`. Uncut, `c` is the whole line. Cut, `c` starts at the
/// length less the longest secret's, `L`: a secret that ran past the cut is at most `L` bytes,
/// so it starts after `c` and is dropped whole. When a run of whole secrets crosses `c`, `c`
/// moves back to the run's start, so the kept bytes hold no part of any secret that is not
/// redacted. `read_stderr` keeps `max_line + L` bytes and passes only its whole characters, so a
/// split secret's tail is at most `L` bytes and the cut drops only the bytes past `max_line`,
/// less the split character, unless a run crosses it.
fn kept_line(raw: &str, was_cut: bool, secrets: &[String], max_line: usize) -> String {
    let mut kept = raw.len();
    if was_cut {
        let longest = secrets.iter().map(String::len).max().unwrap_or(0);
        kept = kept.saturating_sub(longest);
        while !raw.is_char_boundary(kept) {
            kept -= 1;
        }
        if let Some(&(start, _)) = secret_runs(raw, secrets)
            .iter()
            .find(|&&(start, end)| start < kept && kept < end)
        {
            kept = start;
        }
    }
    cut(redact(&raw[..kept], secrets), max_line)
}

/// The byte ranges of `secrets` in `text`, sorted, with ranges that overlap or touch merged.
fn secret_runs(text: &str, secrets: &[String]) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let mut ranges: Vec<(usize, usize)> = secrets
        .iter()
        .flat_map(|secret| {
            let secret = secret.as_bytes();
            bytes
                .windows(secret.len())
                .enumerate()
                .filter(move |(_, window)| *window == secret)
                .map(move |(start, _)| (start, start + secret.len()))
        })
        .collect();
    ranges.sort_unstable();
    let mut runs: Vec<(usize, usize)> = Vec::new();
    for (start, end) in ranges {
        match runs.last_mut() {
            Some(run) if start <= run.1 => run.1 = run.1.max(end),
            _ => runs.push((start, end)),
        }
    }
    runs
}

/// `text` with each run of `secrets` replaced by one `[secret]`.
fn redact(text: &str, secrets: &[String]) -> String {
    let mut redacted = String::with_capacity(text.len());
    let mut done = 0;
    for (start, end) in secret_runs(text, secrets) {
        redacted.push_str(&text[done..start]);
        redacted.push_str("[secret]");
        done = end;
    }
    redacted.push_str(&text[done..]);
    redacted
}

/// `text` cut to at most `max_line` bytes at a char boundary.
fn cut(mut text: String, max_line: usize) -> String {
    let mut end = text.len().min(max_line);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    text
}

fn kill_tree(group: &ProcessGroup, child: Box<dyn ChildWrapper>) {
    group.kill();
    drop(child);
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::manifest;
    use super::super::test_support::{eventually, fixture, gone, require_python, temp_dir};
    use super::*;
    use rmcp::model::CallToolRequestParams;
    use serde_json::{json, Value};

    struct Started {
        result: Result<Server, Failure>,
        log: Arc<PluginLog>,
        log_dir: PathBuf,
        data: PathBuf,
        exit: tokio::sync::oneshot::Receiver<String>,
    }

    async fn start_fixture(
        mode: Option<&str>,
        command: Option<&str>,
        deadline: Duration,
    ) -> Started {
        let mut spec = manifest::read(&fixture()).unwrap().servers.remove(0);
        if let Some(mode) = mode {
            spec.env.insert("FIXTURE_MODE".into(), mode.into());
        }
        if let Some(command) = command {
            spec.command = command.into();
        }
        let base = temp_dir();
        let (log_dir, data) = (base.join("logs"), base.join("data/yui-test"));
        let log = Arc::new(PluginLog::new(
            log_dir.clone(),
            "yui-test",
            UtcOffset::UTC,
            &BTreeMap::new(),
        ));
        let (tx, exit) = tokio::sync::oneshot::channel();
        let on_exit = move |reason| {
            let _ = tx.send(reason);
        };
        let result = match spawn(
            &spec,
            &fixture(),
            &data,
            &BTreeMap::new(),
            None,
            log.clone(),
            &ProcessGroups::open(None),
        ) {
            Ok(spawned) => {
                let handler = HostClient {
                    plugin_id: "yui-test".into(),
                    server: spec.name.clone(),
                    server_id: "yui-test/main".into(),
                    epoch: 0,
                    log: log.clone(),
                    host: std::sync::Weak::new(),
                    signals: Arc::new(|_| {}),
                };
                connect(spawned, deadline, handler, on_exit).await
            }
            Err(failure) => Err(failure),
        };
        Started {
            result,
            log,
            log_dir,
            data,
            exit,
        }
    }

    async fn call_json(server: &Server, name: &str) -> Value {
        let result = server
            .peer()
            .call_tool(CallToolRequestParams::new(name.to_string()))
            .await
            .unwrap();
        let text = result.content[0].as_text().unwrap().text.clone();
        serde_json::from_str(&text).unwrap()
    }

    #[tokio::test]
    async fn start_lists_tools_and_passes_argv_without_a_shell() {
        require_python();
        let started = start_fixture(None, None, Duration::from_secs(30)).await;
        let server = started.result.expect("start failed");
        let names: Vec<&str> = server.tools.iter().map(|t| t.name.as_ref()).collect();
        assert_eq!(
            names,
            [
                "echo_args",
                "echo_meta",
                "slow",
                "spawn_child",
                "body_action",
                "notify"
            ]
        );
        assert_eq!(
            serde_json::to_value(&server.tools[2].meta).unwrap(),
            json!({"io.github.yw0nam.yui/wait_ms": 1500})
        );
        let echoed = call_json(&server, "echo_args").await;
        assert_eq!(
            echoed["argv"].as_array().unwrap().last().unwrap(),
            "literal;$(not-run)"
        );
        assert_eq!(echoed["data"], started.data.to_string_lossy().as_ref());
        server.stop().await;
    }

    #[tokio::test]
    async fn start_fails_at_spawn_when_the_command_is_missing() {
        let started =
            start_fixture(None, Some("yui-no-such-command"), Duration::from_secs(30)).await;
        assert_eq!(started.result.err().map(|f| f.phase), Some(Phase::Spawn));
    }

    #[tokio::test]
    async fn start_fails_at_initialize_on_the_deadline_and_kills_the_tree() {
        require_python();
        let started = start_fixture(Some("hang"), None, Duration::from_millis(300)).await;
        assert_eq!(
            started.result.as_ref().err().map(|f| (f.phase, f.code)),
            Some((Phase::Initialize, Some(ErrorCode::StartTimeout)))
        );
        let pid_line = |log: &PluginLog| {
            log.tail().iter().find_map(|l| {
                l.strip_prefix("[main] child pid=")
                    .map(|p| p.parse::<i32>().unwrap())
            })
        };
        assert!(
            eventually(|| pid_line(&started.log).is_some()).await,
            "tail: {:?}",
            started.log.tail()
        );
        let pid = pid_line(&started.log).unwrap();
        assert!(eventually(|| gone(pid)).await, "sleep {pid} still runs");
    }

    #[tokio::test]
    async fn a_server_that_ends_after_running_reports_its_exit_code() {
        require_python();
        let started = start_fixture(Some("exit"), None, Duration::from_secs(30)).await;
        let _server = started.result.expect("start failed");
        let reason = tokio::time::timeout(Duration::from_secs(5), started.exit).await;
        assert_eq!(
            reason.ok().and_then(Result::ok).as_deref(),
            Some("exit code 3")
        );
        let log = started.log;
        assert!(
            eventually(|| {
                let tail = log.tail();
                [
                    "[main] exiting 0",
                    "[main] exiting 1",
                    "[main] exiting 2",
                    "[main] exited: exit code 3",
                ]
                .iter()
                .all(|line| tail.iter().any(|l| l == line))
            })
            .await,
            "tail: {:?}",
            log.tail()
        );
    }

    #[tokio::test]
    async fn stderr_goes_to_the_log_file_and_a_bounded_tail() {
        require_python();
        let started = start_fixture(Some("noisy"), None, Duration::from_secs(30)).await;
        let server = started.result.expect("start failed");
        let long = format!("[main] {}", "x".repeat(2000));
        let log = started.log.clone();
        assert!(
            eventually(|| log.tail().contains(&long)).await,
            "tail: {:?}",
            log.tail()
        );
        assert_eq!(log.tail().len(), 20);
        let file = std::fs::read_dir(&started.log_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let text = std::fs::read_to_string(file).unwrap();
        for n in 0..50 {
            assert!(
                text.contains(&format!("[main] noise {n}\n")),
                "line {n} missing"
            );
        }
        server.stop().await;
    }

    /// The tail and the log file after `read_stderr` reads `lines` from a child's stderr.
    async fn logged(secrets: &[(&str, &str)], lines: &[String]) -> (Vec<String>, String) {
        let log_dir = temp_dir();
        let secrets = secrets
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        let log = Arc::new(PluginLog::new(
            log_dir.clone(),
            "p",
            UtcOffset::UTC,
            &secrets,
        ));
        let script =
            "import sys; sys.stderr.buffer.write(('\\n'.join(sys.argv[1:]) + '\\n').encode())";
        let mut child = tokio::process::Command::new("python3")
            .args(["-c", script])
            .args(lines)
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let stderr = child.stderr.take().unwrap();
        read_stderr(stderr, "main".to_string(), log.clone()).await;
        child.wait().await.unwrap();
        let file = std::fs::read_dir(&log_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        (log.tail(), std::fs::read_to_string(file).unwrap())
    }

    #[tokio::test]
    async fn a_secret_a_line_cut_splits_leaves_no_prefix_in_the_log() {
        require_python();
        let (s1, s2) = ("k1".repeat(50), "k2".repeat(50));
        let accented = format!("{}é", "k".repeat(20));
        let x = |n: usize| "x".repeat(n);
        let rows = [
            (
                vec![("A", s1.as_str()), ("B", s2.as_str())],
                vec![
                    format!("{s1}{}{s1}", x(1950)),
                    format!("{s1}{}{s2}", x(1950)),
                    format!("{s1}{}{s1}{}{s1}", x(100), x(1750)),
                ],
                vec![
                    format!("[main] [secret]{}", x(1900)),
                    format!("[main] [secret]{}", x(1900)),
                    format!("[main] [secret]{}[secret]{}", x(100), x(1700)),
                ],
            ),
            // The cut falls inside the secret's last character.
            (
                vec![("A", accented.as_str())],
                vec![format!("{accented}{}{accented}", x(1979))],
                vec![format!("[main] [secret]{}", x(1977))],
            ),
        ];
        for (secrets, lines, expected) in rows {
            let (tail, file) = logged(&secrets, &lines).await;
            assert_eq!(tail, expected);
            assert_eq!(file, format!("{}\n", expected.join("\n")));
        }
    }

    fn strings(secrets: &[&str]) -> Vec<String> {
        secrets.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_kept_line_drops_a_secret_the_cut_split_and_redacts_overlapping_secrets_once() {
        let r = |c: &str, n: usize| c.repeat(n);
        let nested = format!("ab{}{}", r("c", 20), r("d", 78));
        let rows = [
            // The longest secret ends the kept part; a shorter one starts in it and runs past.
            (
                strings(&[&format!("{}Y", r("X", 99)), &format!("Y{}", r("Z", 50))]),
                format!("{}{}Y{}", r("x", 1951), r("X", 99), r("Z", 49)),
                true,
                r("x", 1951),
            ),
            // A secret that the cut split holds the end of a shorter secret.
            (
                strings(&[
                    &r("a", 100),
                    &format!("{}Y", r("X", 20)),
                    &format!("Y{}", r("Z", 50)),
                ]),
                format!("{}{}Y{}", r("x", 2070), r("X", 20), r("Z", 9)),
                true,
                r("x", 2000),
            ),
            // The cut splits a secret that holds a shorter secret.
            (
                strings(&[&nested, &r("c", 20)]),
                format!("{nested}{nested}{}{}", r("x", 1850), &nested[..50]),
                true,
                format!("[secret]{}", r("x", 1800)),
            ),
            (
                strings(&[&format!("{}Z", r("q", 10)), &format!("Z{}", r("w", 5))]),
                format!("a {}Z{} b", r("q", 10), r("w", 5)),
                false,
                "a [secret] b".to_string(),
            ),
            (
                strings(&["AAA", "BBB"]),
                "xAAABBBy".to_string(),
                false,
                "x[secret]y".to_string(),
            ),
        ];
        for (secrets, raw, was_cut, expected) in rows {
            assert_eq!(kept_line(&raw, was_cut, &secrets, MAX_LINE), expected);
        }
        let (secrets, raw) = (strings(&[&r("s", 100)]), r("x", 2100));
        assert_eq!(
            kept_line(&raw, true, &secrets, MAX_LINE),
            cut(raw[..2000].to_string(), MAX_LINE)
        );
    }

    /// Lengths `k` of `raw`, longest first, whose prefix holds no part of a secret that also
    /// reaches past `k`, in `raw` or in any text after it.
    fn safe_prefixes<'a>(raw: &'a str, secrets: &'a [String]) -> impl Iterator<Item = usize> + 'a {
        (0..=raw.len()).rev().filter(move |&k| {
            (0..k).all(|start| {
                let rest = &raw[start..];
                secrets.iter().all(|secret| {
                    let crosses = rest.starts_with(secret.as_str()) && start + secret.len() > k;
                    let runs_past = secret.len() > rest.len() && secret.starts_with(rest);
                    !crosses && !runs_past
                })
            })
        })
    }

    /// No whole secret outside the `[secret]` marks; a mark the cut ended may be partial.
    fn shows_no_secret(shown: &str, secrets: &[String]) -> bool {
        let shown = (1.."[secret]".len())
            .rev()
            .find_map(|n| shown.strip_suffix(&"[secret]"[..n]))
            .unwrap_or(shown);
        shown
            .split("[secret]")
            .all(|part| secrets.iter().all(|secret| !part.contains(secret.as_str())))
    }

    /// Every pair of distinct secrets over `abc` of 1 to 3 bytes (741 pairs), each with every
    /// uncut line of up to 5 bytes and every cut line of `keep` = 2 + the longest secret bytes:
    /// 438,933 cases.
    #[test]
    fn a_kept_line_shows_no_part_of_a_secret_in_438_933_short_cases() {
        const MAX: usize = 2;
        let words = |len: usize| -> Vec<String> {
            (0..3usize.pow(len as u32))
                .map(|mut n| {
                    (0..len)
                        .map(|_| {
                            let c = char::from(b"abc"[n % 3]);
                            n /= 3;
                            c
                        })
                        .collect()
                })
                .collect()
        };
        let lines: Vec<Vec<String>> = (0..=5).map(words).collect();
        let secrets: Vec<String> = (1..=3).flat_map(words).collect();
        let mut cases = 0;
        for (i, first) in secrets.iter().enumerate() {
            for second in &secrets[i + 1..] {
                let pair = &[first.clone(), second.clone()];
                for raw in lines.iter().flatten() {
                    let shown = kept_line(raw, false, pair, MAX);
                    assert_eq!(shown, cut(redact(raw, pair), MAX), "{pair:?} {raw:?}");
                    assert!(shows_no_secret(&shown, pair), "{pair:?} {raw:?} {shown:?}");
                    cases += 1;
                }
                for raw in &lines[MAX + pair[0].len().max(pair[1].len())] {
                    let shown = kept_line(raw, true, pair, MAX);
                    let safe = safe_prefixes(raw, pair)
                        .any(|k| cut(redact(&raw[..k], pair), MAX) == shown);
                    assert!(safe, "{pair:?} {raw:?} cut -> {shown:?}");
                    assert!(shows_no_secret(&shown, pair), "{pair:?} {raw:?} {shown:?}");
                    cases += 1;
                }
            }
        }
        assert_eq!(cases, 438_933);
    }

    #[tokio::test]
    async fn stop_kills_the_servers_children() {
        require_python();
        let started = start_fixture(None, None, Duration::from_secs(30)).await;
        let server = started.result.expect("start failed");
        let pid = call_json(&server, "spawn_child").await.as_i64().unwrap() as i32;
        assert!(!gone(pid));
        server.stop().await;
        assert!(eventually(|| gone(pid)).await, "sleep {pid} still runs");
    }
}
