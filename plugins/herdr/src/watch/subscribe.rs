//! The per-server watch state machine: topology, status rebuild, reconcile.

use crate::parse::{self, AgentRow};
use crate::watch::batch::Report;
use crate::watch::forward::Forward;
use crate::watch::machines::{Endpoint, Watched};
use crate::watch::socket::{self, Conn, SubscribeFail};
use crate::watch::{now_ms, one_line, signal};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::sync::mpsc::UnboundedSender;

/// One server's watch: its identity, the batcher it reports to, its pane cache, and the panes settling.
struct Watch {
    machine: String,
    label: String,
    reports: UnboundedSender<Report>,
    cache: HashMap<String, AgentRow>,
    settle: Duration,
    settling: HashMap<String, Settling>,
}

/// A pane that moved into done or blocked: when it may signal, and when it moved.
#[derive(Clone, Copy)]
struct Settling {
    due: tokio::time::Instant,
    occurred_at: u64,
}

impl Watch {
    fn new(
        machine: &str,
        label: &str,
        reports: &UnboundedSender<Report>,
        settle: Duration,
    ) -> Self {
        Self {
            machine: machine.to_string(),
            label: label.to_string(),
            reports: reports.clone(),
            cache: HashMap::new(),
            settle,
            settling: HashMap::new(),
        }
    }

    /// Tells the batcher the pane left its settled state.
    fn leave(&self, pane: &str) {
        let _ = self.reports.send(Report::Left {
            machine: self.machine.clone(),
            pane: pane.to_string(),
        });
    }

    /// A move into done or blocked starts the settle; a move anywhere else cancels it.
    fn moved(&mut self, pane: &str, status: &str) {
        self.leave(pane);
        if signal::event_type(status).is_some() {
            let settling = Settling {
                due: tokio::time::Instant::now() + self.settle,
                occurred_at: now_ms(),
            };
            self.settling.insert(pane.to_string(), settling);
        } else {
            self.settling.remove(pane);
        }
    }

    fn next_due(&self) -> Option<tokio::time::Instant> {
        self.settling.values().map(|s| s.due).min()
    }

    /// Signals every pane whose settle ended and that is still done or blocked.
    fn settle_due(&mut self) {
        let now = tokio::time::Instant::now();
        let due: Vec<(String, Settling)> = self
            .settling
            .iter()
            .filter(|(_, s)| s.due <= now)
            .map(|(pane, s)| (pane.clone(), *s))
            .collect();
        for (pane, settled) in due {
            self.settling.remove(&pane);
            let Some(row) = self.cache.get(&pane) else {
                continue;
            };
            if signal::event_type(&row.status).is_some() {
                let _ = self.reports.send(Report::Settled {
                    machine: self.machine.clone(),
                    label: self.label.clone(),
                    row: row.clone(),
                    occurred_at: settled.occurred_at,
                });
            }
        }
    }

    /// Every listing is ground truth: new panes enter silently, a cached pane's move goes to `moved`.
    fn reconcile(&mut self, listed: &[AgentRow]) {
        for row in listed {
            let changed = self
                .cache
                .get(&row.id)
                .is_some_and(|cached| cached.status != row.status);
            if changed {
                self.moved(&row.id, &row.status);
            }
            self.cache.insert(row.id.clone(), row.clone());
        }
        let mut pruned = Vec::new();
        self.cache.retain(|id, _| {
            let keep = listed.iter().any(|r| &r.id == id);
            if !keep {
                pruned.push(id.clone());
            }
            keep
        });
        for pane in pruned {
            self.leave(&pane);
        }
        self.settling.retain(|id, _| self.cache.contains_key(id));
        // A listing confirms the state, so a due pane signals even while a rebuild keeps retrying.
        self.settle_due();
    }

    fn status_event(&mut self, data: &Value) {
        let Some(pane_id) = data.get("pane_id").and_then(Value::as_str) else {
            return;
        };
        let Some(entry) = self.cache.get_mut(pane_id) else {
            return;
        };
        let Some(status) = data.get("agent_status").and_then(Value::as_str) else {
            return;
        };
        let changed = entry.status != status;
        entry.status = status.to_string();
        if let Some(agent) = data.get("agent").and_then(Value::as_str) {
            entry.agent = agent.to_string();
        }
        if let Some(title) = data.get("title").and_then(Value::as_str) {
            entry.title = title.to_string();
        }
        if changed {
            self.moved(pane_id, status);
        }
    }
}

/// How long a pane stays in done or blocked before it signals.
pub const SETTLE: Duration = Duration::from_secs(30);

pub async fn run(
    watched: Watched,
    ssh: Option<PathBuf>,
    dir: PathBuf,
    reports: UnboundedSender<Report>,
    settle: Duration,
) {
    // The cache outlives restarts, so a reconnect reports only what changed meanwhile.
    let mut watch = Watch::new(&watched.machine, &watched.label, &reports, settle);
    let mut backoff = Backoff {
        next: BACKOFF_MIN,
        session: None,
    };
    loop {
        backoff.session = None;
        if let Err(error) =
            watch_once(&watched, ssh.as_deref(), &dir, &mut watch, &mut backoff).await
        {
            eprintln!(
                "herdr_watch_failed machine={} error={}",
                one_line(&watched.machine),
                one_line(&error)
            );
            backoff.wait().await;
        }
    }
}

const BACKOFF_MIN: Duration = Duration::from_secs(5);
const BACKOFF_MAX: Duration = Duration::from_secs(60);
const HEALTHY_SESSION: Duration = Duration::from_secs(60);

/// One wait shared by restarts and status rebuilds, so a failing server never loops hot.
struct Backoff {
    next: Duration,
    /// When the current session's topology subscription started.
    session: Option<tokio::time::Instant>,
}

impl Backoff {
    /// A session that held 60 s starts again from 5 s; a shorter one keeps doubling.
    async fn wait(&mut self) {
        if self.session.is_some_and(|t| t.elapsed() >= HEALTHY_SESSION) {
            self.next = BACKOFF_MIN;
        }
        tokio::time::sleep(self.next).await;
        self.next = (self.next * 2).min(BACKOFF_MAX);
    }
}

/// Steps 1-5 until a failure drops everything for this server.
async fn watch_once(
    watched: &Watched,
    ssh: Option<&Path>,
    dir: &Path,
    watch: &mut Watch,
    backoff: &mut Backoff,
) -> Result<(), String> {
    let (sock, _forward) = match &watched.endpoint {
        Endpoint::Local(p) => (p.clone(), None),
        Endpoint::Remote { target, session } => {
            let ssh = ssh.ok_or("ssh not found")?;
            let forward = Forward::open(&watched.machine, ssh, target, session, dir).await?;
            (forward.socket().to_path_buf(), Some(forward))
        }
    };
    let mut topology = socket::connect(&sock).await?;
    let subs: Vec<Value> = ["pane.created", "pane.closed", "pane.agent_detected"]
        .into_iter()
        .map(|t| json!({"type": t}))
        .collect();
    socket::subscribe(&mut topology, &subs)
        .await
        .map_err(|e| match e {
            SubscribeFail::Rejected => "topology subscribe rejected".to_string(),
            SubscribeFail::Failed(e) => format!("topology subscribe: {e}"),
        })?;
    backoff.session = Some(tokio::time::Instant::now());
    loop {
        let mut status = rebuild(&sock, watch, backoff).await?;
        match events(&mut topology, status.as_mut(), watch).await? {
            Flow::Rebuild => continue,
            Flow::StatusFailed(error) => {
                eprintln!(
                    "herdr_watch_rebuild machine={} error={}",
                    one_line(&watch.machine),
                    one_line(&error)
                );
                backoff.wait().await;
                continue;
            }
            Flow::TopologyFailed(error) => return Err(error),
        }
    }
}

/// Step 3: list, subscribe the listed panes on a fresh connection, list again, reconcile.
async fn rebuild(
    sock: &Path,
    watch: &mut Watch,
    backoff: &mut Backoff,
) -> Result<Option<Conn>, String> {
    loop {
        let listed = parse::agent_rows(&socket::agent_list(sock).await?)
            .ok_or_else(|| "agent list missing".to_string())?;
        watch.reconcile(&listed);
        let mut status = None;
        if !listed.is_empty() {
            let mut conn = socket::connect(sock).await?;
            let subs: Vec<Value> = listed
                .iter()
                .map(|r| json!({"type": "pane.agent_status_changed", "pane_id": r.id}))
                .collect();
            match socket::subscribe(&mut conn, &subs).await {
                Ok(()) => status = Some(conn),
                Err(SubscribeFail::Rejected) => {
                    eprintln!(
                        "herdr_watch_rebuild machine={} error=subscription rejected",
                        one_line(&watch.machine)
                    );
                    backoff.wait().await;
                    continue;
                }
                Err(SubscribeFail::Failed(e)) => return Err(e),
            }
        }
        let listed = parse::agent_rows(&socket::agent_list(sock).await?)
            .ok_or_else(|| "agent list missing".to_string())?;
        watch.reconcile(&listed);
        eprintln!(
            "herdr_watch_ready machine={} panes={}",
            one_line(&watch.machine),
            listed.len()
        );
        return Ok(status);
    }
}

enum Flow {
    Rebuild,
    StatusFailed(String),
    TopologyFailed(String),
}

/// Steps 4-5: status events update the cache; topology events rebuild, status loss rebuilds with a backoff.
async fn events(
    topology: &mut Conn,
    mut status: Option<&mut Conn>,
    watch: &mut Watch,
) -> Result<Flow, String> {
    loop {
        tokio::select! {
            _ = sleep_until(watch.next_due()) => watch.settle_due(),
            line = topology.next_line() => {
                let line = line.map_err(|e| e.to_string())?;
                let Some(line) = line else {
                    return Ok(Flow::TopologyFailed("topology closed".into()));
                };
                let Ok(value) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if value.get("error").is_some() {
                    return Ok(Flow::TopologyFailed(format!("topology error: {line}")));
                }
                return Ok(Flow::Rebuild);
            }
            line = read_status(status.as_deref_mut()) => {
                let line = match line {
                    Err(e) => return Ok(Flow::StatusFailed(e.to_string())),
                    Ok(None) => return Ok(Flow::StatusFailed("status closed".into())),
                    Ok(Some(line)) => line,
                };
                let Ok(value) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if value.get("error").is_some() {
                    return Ok(Flow::StatusFailed(format!("status error: {line}")));
                }
                if value.get("event").and_then(Value::as_str) == Some("pane.agent_status_changed") {
                    watch.status_event(&value["data"]);
                }
            }
        }
    }
}

async fn sleep_until(due: Option<tokio::time::Instant>) {
    match due {
        Some(due) => tokio::time::sleep_until(due).await,
        None => std::future::pending().await,
    }
}

async fn read_status(status: Option<&mut Conn>) -> std::io::Result<Option<String>> {
    match status {
        Some(conn) => conn.next_line().await,
        None => std::future::pending().await,
    }
}
#[cfg(all(test, unix))]
mod tests {
    use super::run;
    use crate::test_dir::TempDir;
    use crate::watch::machines::{Endpoint, Watched};
    use crate::watch::Notify;
    use serde_json::{json, Value};
    use std::collections::VecDeque;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex as StdMutex};
    use std::time::Duration;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::{UnixListener, UnixStream};
    use tokio::sync::{mpsc, Mutex};

    fn pane(id: &str, agent: &str, status: &str, title: &str, cwd: &str) -> Value {
        json!({
            "pane_id": id, "agent": agent, "agent_status": status,
            "workspace_id": "w1", "terminal_title_stripped": title, "cwd": cwd
        })
    }

    struct FakeState {
        panes: Vec<Value>,
        queued: VecDeque<Vec<Value>>,
        reject_next: bool,
        reject_all: bool,
    }

    struct Conn {
        subs: Vec<String>,
        tx: mpsc::Sender<String>,
        close: Arc<tokio::sync::Notify>,
    }

    /// A herdr socket API fake: answers agent.list and events.subscribe, streams the events the test injects.
    struct FakeServer {
        sock: PathBuf,
        dir: TempDir,
        state: Arc<Mutex<FakeState>>,
        conns: Arc<Mutex<Vec<Conn>>>,
        subscribes: Arc<StdMutex<Vec<Vec<String>>>>,
        attempts: Arc<AtomicUsize>,
        lists: Arc<AtomicUsize>,
        accept: tokio::task::JoinHandle<()>,
    }

    impl FakeServer {
        async fn start() -> FakeServer {
            let dir = TempDir::new("fake");
            let sock = dir.path().join("herdr.sock");
            let listener = UnixListener::bind(&sock).unwrap();
            let state = Arc::new(Mutex::new(FakeState {
                panes: Vec::new(),
                queued: VecDeque::new(),
                reject_next: false,
                reject_all: false,
            }));
            let conns: Arc<Mutex<Vec<Conn>>> = Arc::new(Mutex::new(Vec::new()));
            let subscribes = Arc::new(StdMutex::new(Vec::new()));
            let attempts = Arc::new(AtomicUsize::new(0));
            let lists = Arc::new(AtomicUsize::new(0));
            let (s, c, subs, att, ls) = (
                state.clone(),
                conns.clone(),
                subscribes.clone(),
                attempts.clone(),
                lists.clone(),
            );
            let accept = tokio::spawn(async move {
                loop {
                    let Ok((stream, _)) = listener.accept().await else {
                        break;
                    };
                    let (s, c, subs, att, ls) =
                        (s.clone(), c.clone(), subs.clone(), att.clone(), ls.clone());
                    tokio::spawn(async move { handle(stream, s, c, subs, att, ls).await });
                }
            });
            FakeServer {
                sock,
                dir,
                state,
                conns,
                subscribes,
                attempts,
                lists,
                accept,
            }
        }

        async fn emit(&self, kind: &str, data: Value) {
            let line = json!({"event": kind, "data": data}).to_string();
            for conn in self.conns.lock().await.iter() {
                if conn.subs.iter().any(|s| s == kind) {
                    let _ = conn.tx.send(line.clone()).await;
                }
            }
        }

        /// Closes the topology connection, forcing the watcher's step-6 restart.
        async fn drop_topology(&self) {
            for conn in self.conns.lock().await.iter() {
                if conn.subs.iter().any(|s| s == "pane.created") {
                    conn.close.notify_waiters();
                }
            }
        }

        fn status_subscribes(&self) -> usize {
            self.subscribes
                .lock()
                .unwrap()
                .iter()
                .filter(|s| s.iter().any(|t| t == "pane.agent_status_changed"))
                .count()
        }

        fn topology_subscribes(&self) -> usize {
            self.subscribes
                .lock()
                .unwrap()
                .iter()
                .filter(|s| s.iter().any(|t| t == "pane.created"))
                .count()
        }

        fn status_attempts(&self) -> usize {
            self.attempts.load(Ordering::Relaxed)
        }

        /// `agent.list` calls answered; a rebuild's reconcile listing is its second.
        fn listings(&self) -> usize {
            self.lists.load(Ordering::Relaxed)
        }
    }

    impl Drop for FakeServer {
        fn drop(&mut self) {
            self.accept.abort();
        }
    }

    async fn handle(
        stream: UnixStream,
        state: Arc<Mutex<FakeState>>,
        conns: Arc<Mutex<Vec<Conn>>>,
        subscribes: Arc<StdMutex<Vec<Vec<String>>>>,
        attempts: Arc<AtomicUsize>,
        lists: Arc<AtomicUsize>,
    ) {
        let (rd, mut wr) = stream.into_split();
        let mut lines = BufReader::new(rd).lines();
        let mut rx: Option<mpsc::Receiver<String>> = None;
        let close = Arc::new(tokio::sync::Notify::new());
        loop {
            let line = tokio::select! {
                l = lines.next_line() => match l { Ok(Some(l)) => Some(l), _ => break },
                _ = close.notified() => break,
                msg = async { match &mut rx { Some(r) => r.recv().await, None => std::future::pending().await } } => match msg {
                    Some(msg) => {
                        if wr.write_all(format!("{msg}\n").as_bytes()).await.is_err() { break; }
                        continue;
                    }
                    None => break,
                },
            };
            let Some(line) = line else { break };
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            // herdr 0.9.5 refuses a request whose id is not a string.
            let Some(id) = v.get("id").filter(|id| id.is_string()).cloned() else {
                let refused = json!({"id": "", "error": {"code": "invalid_request", "message": "invalid request: expected a string id"}});
                if wr
                    .write_all(format!("{refused}\n").as_bytes())
                    .await
                    .is_err()
                {
                    break;
                }
                continue;
            };
            match v.get("method").and_then(Value::as_str) {
                Some("agent.list") => {
                    lists.fetch_add(1, Ordering::Relaxed);
                    let panes = {
                        let mut s = state.lock().await;
                        s.queued.pop_front().unwrap_or_else(|| s.panes.clone())
                    };
                    let response = json!({"id": id, "result": {"agents": panes}});
                    if wr
                        .write_all(format!("{response}\n").as_bytes())
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
                Some("events.subscribe") => {
                    let subs: Vec<String> = v
                        .pointer("/params/subscriptions")
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(|s| {
                                    s.get("type").and_then(Value::as_str).map(String::from)
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    let has_pane = v
                        .pointer("/params/subscriptions")
                        .and_then(Value::as_array)
                        .is_some_and(|a| a.iter().any(|s| s.get("pane_id").is_some()));
                    let reject = {
                        let mut s = state.lock().await;
                        if has_pane {
                            attempts.fetch_add(1, Ordering::Relaxed);
                        }
                        if has_pane && s.reject_all {
                            true
                        } else if has_pane && s.reject_next {
                            s.reject_next = false;
                            true
                        } else {
                            false
                        }
                    };
                    if reject {
                        break;
                    }
                    subscribes.lock().unwrap().push(subs.clone());
                    let response = json!({"id": id, "result": {"type": "subscription_started"}});
                    if wr
                        .write_all(format!("{response}\n").as_bytes())
                        .await
                        .is_err()
                    {
                        break;
                    }
                    let (tx, r) = mpsc::channel(64);
                    conns.lock().await.push(Conn {
                        subs,
                        tx,
                        close: close.clone(),
                    });
                    rx = Some(r);
                }
                _ => {}
            }
        }
    }

    fn notifier() -> (Notify, mpsc::UnboundedReceiver<Value>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let notify: Notify = Arc::new(move |_method, v| {
            let _ = tx.send(v);
        });
        (notify, rx)
    }

    fn watch(fake: &FakeServer, notify: Notify) -> tokio::task::JoinHandle<()> {
        watch_settling(fake, notify, Duration::from_millis(50))
    }

    fn no_cli() -> Option<PathBuf> {
        None
    }

    fn watch_settling(
        fake: &FakeServer,
        notify: Notify,
        settle: Duration,
    ) -> tokio::task::JoinHandle<()> {
        watch_with(fake, notify, settle, Duration::ZERO)
    }

    fn watch_with(
        fake: &FakeServer,
        notify: Notify,
        settle: Duration,
        window: Duration,
    ) -> tokio::task::JoinHandle<()> {
        let watched = Watched {
            machine: "local".into(),
            label: "local".into(),
            endpoint: Endpoint::Local(fake.sock.clone()),
        };
        let reports =
            crate::watch::batch::spawn(window, crate::pane::TAIL_DEADLINE, notify, no_cli);
        tokio::spawn(run(
            watched,
            None,
            fake.dir.path().to_path_buf(),
            reports,
            settle,
        ))
    }

    /// Polls with a deadline instead of sleeping bare.
    async fn wait_until(within: Duration, mut cond: impl FnMut() -> bool) -> bool {
        let deadline = tokio::time::Instant::now() + within;
        while tokio::time::Instant::now() < deadline {
            if cond() {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        cond()
    }

    /// Re-emits until the watcher's cache holds the pane, so the event is not lost to a rebuild in flight.
    async fn emit_until_signal(
        fake: &FakeServer,
        rx: &mut mpsc::UnboundedReceiver<Value>,
        kind: &str,
        data: Value,
    ) -> Value {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
        loop {
            fake.emit(kind, data.clone()).await;
            if let Ok(Some(v)) = tokio::time::timeout(Duration::from_millis(100), rx.recv()).await {
                return v;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "no notification arrived"
            );
        }
    }

    /// A bounded wait that proves nothing arrives.
    async fn nothing_arrives(rx: &mut mpsc::UnboundedReceiver<Value>, message: &str) {
        let got = tokio::time::timeout(Duration::from_millis(300), rx.recv()).await;
        assert!(got.is_err(), "{message}");
    }

    #[tokio::test]
    async fn a_rejected_subscription_rebuilds_with_a_backoff() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        fake.state.lock().await.reject_all = true;
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_attempts() >= 1).await,
            "no subscribe attempt"
        );
        // The next attempt waits 5 s, so a 3 s window holds at most 2.
        let start = tokio::time::Instant::now();
        while start.elapsed() < Duration::from_secs(3) {
            assert!(
                fake.status_attempts() <= 2,
                "hot loop: {} subscribe attempts in {:?}",
                fake.status_attempts(),
                start.elapsed()
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        nothing_arrives(&mut rx, "a rejected subscription signalled").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_pane_already_done_at_start_sends_nothing() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "done", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.listings() >= 2).await,
            "no reconcile listing"
        );
        nothing_arrives(&mut rx, "a pane already done at start signalled").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_restart_reports_only_the_state_that_changed_during_the_disconnect() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![
            pane("p1", "claude", "done", "T1", "/tmp"),
            pane("p2", "codex", "working", "T2", "/home"),
        ];
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.listings() >= 2).await,
            "no first reconcile listing"
        );
        nothing_arrives(&mut rx, "startup signalled").await;
        fake.state.lock().await.panes = vec![
            pane("p1", "claude", "done", "T1", "/tmp"),
            pane("p2", "codex", "done", "T2", "/home"),
        ];
        fake.drop_topology().await;
        assert!(
            wait_until(Duration::from_secs(15), || fake.status_subscribes() >= 2).await,
            "no restart after the topology connection closed"
        );
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no notification for the change during the disconnect"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(
            params["signals"],
            json!([{"machine": "local", "machine_label": "local", "pane": "p2", "agent": "codex", "status": "done", "title": "T2", "cwd": "/home"}])
        );
        nothing_arrives(&mut rx, "the pane that stayed done signalled again").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_reconcile_listing_overwrites_the_cache_so_a_later_done_signals() {
        let fake = FakeServer::start().await;
        {
            let mut s = fake.state.lock().await;
            // Each rebuild lists twice: before subscribing and in the reconcile.
            s.queued = VecDeque::from([
                vec![pane("p1", "claude", "done", "T1", "/tmp")],
                vec![pane("p1", "claude", "done", "T1", "/tmp")],
                vec![pane("p1", "claude", "idle", "T1", "/tmp")],
                vec![pane("p1", "claude", "idle", "T1", "/tmp")],
            ]);
            s.panes = vec![pane("p1", "claude", "done", "T1", "/tmp")];
        }
        let queued_left = |n: usize| fake.state.try_lock().is_ok_and(|s| s.queued.len() == n);
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || queued_left(2)).await,
            "no first rebuild"
        );
        fake.emit("pane.created", json!({"pane": {"pane_id": "p2"}}))
            .await;
        assert!(
            wait_until(Duration::from_secs(5), || queued_left(0)).await,
            "no rebuild listing idle"
        );
        nothing_arrives(&mut rx, "done to idle signalled").await;
        fake.emit("pane.created", json!({"pane": {"pane_id": "p3"}}))
            .await;
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no notification for idle to done between reconciles"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_done"));
        assert_eq!(params["signals"][0]["pane"], json!("p1"));
        nothing_arrives(&mut rx, "idle to done signalled twice").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_listing_before_subscribing_catches_a_completion_during_the_rebuild_backoff() {
        let fake = FakeServer::start().await;
        {
            let mut s = fake.state.lock().await;
            s.queued = VecDeque::from([
                vec![pane("p1", "claude", "done", "T1", "/tmp")],
                vec![pane("p1", "claude", "done", "T1", "/tmp")],
                // The next rebuild lists working, then its subscription is rejected.
                vec![pane("p1", "claude", "working", "T1", "/tmp")],
            ]);
            s.panes = vec![pane("p1", "claude", "done", "T1", "/tmp")];
        }
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.listings() >= 2).await,
            "no first rebuild"
        );
        fake.state.lock().await.reject_next = true;
        fake.emit("pane.created", json!({"pane": {"pane_id": "p2"}}))
            .await;
        // The retry waits out the 5 s backoff, then lists done before it subscribes.
        let got = tokio::time::timeout(Duration::from_secs(10), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no notification for working to done during the backoff"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_done"));
        assert_eq!(params["signals"][0]["pane"], json!("p1"));
        nothing_arrives(&mut rx, "working to done signalled twice").await;
        task.abort();
    }

    #[tokio::test]
    async fn status_changes_into_done_and_blocked_signal_once() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no status subscription"
        );
        let params = emit_until_signal(
            &fake,
            &mut rx,
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        let occurred = params["envelope"]["occurred_at"].as_u64().unwrap();
        assert!(occurred > 0);
        assert_eq!(
            params["signals"],
            json!([{"machine": "local", "machine_label": "local", "pane": "p1", "agent": "claude", "status": "done", "title": "T1", "cwd": "/tmp"}])
        );
        assert_eq!(params["envelope"]["source"], json!("herdr"));
        assert_eq!(params["envelope"]["event_type"], json!("agent_done"));
        assert_eq!(params["envelope"]["delivery"], json!("batched"));
        let event_id = params["envelope"]["event_id"].as_str().unwrap().to_string();
        assert!(event_id.starts_with("window:"), "event_id: {event_id}");
        assert_eq!(params["envelope"]["label"], json!("T1 · claude · local"));
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        nothing_arrives(&mut rx, "repeated done signalled").await;
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "working", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "idle", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        nothing_arrives(&mut rx, "working to idle signalled").await;
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "blocked", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no blocked notification arrived"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_blocked"));
        assert_eq!(params["envelope"]["delivery"], json!("urgent"));
        let second_id = params["envelope"]["event_id"].as_str().unwrap();
        assert!(second_id.starts_with("window:"), "event_id: {second_id}");
        assert_ne!(second_id, event_id, "the second group reused the event_id");
        assert_eq!(params["envelope"]["label"], json!("T1 · claude · local"));
        assert_eq!(params["signals"][0]["status"], json!("blocked"));
        task.abort();
    }

    #[tokio::test]
    async fn a_topology_event_rebuilds_the_status_set_on_the_same_topology_connection() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no first status subscription"
        );
        fake.state
            .lock()
            .await
            .panes
            .push(pane("p2", "codex", "working", "T2", "/home"));
        fake.emit("pane.created", json!({"pane": {"pane_id": "p2"}}))
            .await;
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 2).await,
            "no rebuild after pane.created"
        );
        let params = emit_until_signal(
            &fake,
            &mut rx,
            "pane.agent_status_changed",
            json!({"agent": "codex", "agent_status": "done", "pane_id": "p2", "workspace_id": "w1"}),
        )
        .await;
        assert_eq!(
            params["signals"],
            json!([{"machine": "local", "machine_label": "local", "pane": "p2", "agent": "codex", "status": "done", "title": "T2", "cwd": "/home"}])
        );
        assert_eq!(
            fake.topology_subscribes(),
            1,
            "the topology connection was replaced"
        );
        task.abort();
    }

    #[tokio::test]
    async fn reconcile_reports_a_change_between_listings_and_a_rejected_subscription_rebuilds() {
        let fake = FakeServer::start().await;
        {
            let mut s = fake.state.lock().await;
            s.panes = vec![pane("p1", "claude", "done", "T1", "/tmp")];
            s.queued
                .push_back(vec![pane("p1", "claude", "working", "T1", "/tmp")]);
        }
        let (notify, mut rx) = notifier();
        let task = watch(&fake, notify);
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no reconcile notification arrived"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["signals"][0]["pane"], json!("p1"));
        assert_eq!(params["envelope"]["event_type"], json!("agent_done"));
        nothing_arrives(&mut rx, "reconcile signalled twice").await;
        fake.state
            .lock()
            .await
            .panes
            .push(pane("p3", "codex", "working", "T3", "/home"));
        fake.state.lock().await.reject_next = true;
        fake.emit("pane.created", json!({"pane": {"pane_id": "p3"}}))
            .await;
        let params = emit_until_signal(
            &fake,
            &mut rx,
            "pane.agent_status_changed",
            json!({"agent": "codex", "agent_status": "done", "pane_id": "p3", "workspace_id": "w1"}),
        )
        .await;
        assert_eq!(params["signals"][0]["pane"], json!("p3"));
        task.abort();
    }

    #[tokio::test]
    async fn a_state_left_within_the_settle_sends_nothing_and_a_held_one_signals_after_it() {
        let settle = Duration::from_millis(200);
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch_settling(&fake, notify, settle);
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no status subscription"
        );
        // A done that arrives proves the status connection is live before the quick changes.
        emit_until_signal(
            &fake,
            &mut rx,
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        for status in ["working", "blocked", "working", "done", "idle"] {
            fake.emit(
                "pane.agent_status_changed",
                json!({"agent": "claude", "agent_status": status, "pane_id": "p1", "workspace_id": "w1"}),
            )
            .await;
        }
        nothing_arrives(&mut rx, "a state left within the settle signalled").await;
        let start = tokio::time::Instant::now();
        let moved_ms = crate::watch::now_ms();
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "blocked", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        let received_ms = crate::watch::now_ms();
        assert!(
            matches!(got, Ok(Some(_))),
            "no blocked notification after the settle"
        );
        assert!(
            start.elapsed() >= settle,
            "blocked signalled before the settle"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_blocked"));
        let occurred = params["envelope"]["occurred_at"].as_u64().unwrap();
        assert!(
            occurred >= moved_ms && received_ms - occurred >= 200,
            "occurred_at is not the moment the pane moved"
        );
        nothing_arrives(&mut rx, "a held blocked signalled twice").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_pane_that_blocks_after_settling_done_emits_only_its_blocked_state() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch_with(
            &fake,
            notify,
            Duration::from_millis(20),
            Duration::from_millis(400),
        );
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no status subscription"
        );
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "blocked", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        let got = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no blocked notification arrived"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_blocked"));
        assert_eq!(params["envelope"]["delivery"], json!("urgent"));
        assert_eq!(params["envelope"]["label"], json!("T1 · claude · local"));
        assert_eq!(
            params["signals"],
            json!([{"machine": "local", "machine_label": "local", "pane": "p1", "agent": "claude", "status": "blocked", "title": "T1", "cwd": "/tmp"}])
        );
        nothing_arrives(&mut rx, "one window emitted more than one group").await;
        task.abort();
    }

    #[tokio::test]
    async fn a_pane_that_returns_to_working_inside_the_window_sends_nothing() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch_with(
            &fake,
            notify,
            Duration::from_millis(20),
            Duration::from_millis(300),
        );
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no status subscription"
        );
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "working", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        let got = tokio::time::timeout(Duration::from_millis(450), rx.recv()).await;
        assert!(got.is_err(), "a pane that left the window signalled");
        task.abort();
    }

    #[tokio::test]
    async fn a_pane_closed_before_the_flush_is_dropped() {
        let fake = FakeServer::start().await;
        fake.state.lock().await.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
        let (notify, mut rx) = notifier();
        let task = watch_with(
            &fake,
            notify,
            Duration::from_millis(20),
            Duration::from_millis(300),
        );
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_subscribes() >= 1).await,
            "no status subscription"
        );
        fake.emit(
            "pane.agent_status_changed",
            json!({"agent": "claude", "agent_status": "done", "pane_id": "p1", "workspace_id": "w1"}),
        )
        .await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        fake.state.lock().await.panes.clear();
        let before = fake.listings();
        fake.emit("pane.closed", json!({"pane": {"pane_id": "p1"}}))
            .await;
        assert!(
            wait_until(Duration::from_secs(5), || fake.listings() >= before + 2).await,
            "no rebuild after pane.closed"
        );
        let got = tokio::time::timeout(Duration::from_millis(450), rx.recv()).await;
        assert!(got.is_err(), "a closed pane signalled");
        task.abort();
    }

    #[tokio::test]
    async fn a_listing_during_a_rejected_rebuild_signals_a_settled_pane() {
        let fake = FakeServer::start().await;
        {
            let mut s = fake.state.lock().await;
            s.panes = vec![pane("p1", "claude", "working", "T1", "/tmp")];
            s.reject_all = true;
        }
        let (notify, mut rx) = notifier();
        let task = watch_settling(&fake, notify, Duration::ZERO);
        assert!(
            wait_until(Duration::from_secs(5), || fake.status_attempts() >= 1).await,
            "no subscribe attempt"
        );
        fake.state.lock().await.panes = vec![pane("p1", "claude", "done", "T1", "/tmp")];
        // The next listing comes after the 5 s backoff, and every subscription stays rejected.
        let got = tokio::time::timeout(Duration::from_secs(10), rx.recv()).await;
        assert!(
            matches!(got, Ok(Some(_))),
            "no done notification while the rebuild retries"
        );
        let params = got.unwrap().unwrap();
        assert_eq!(params["envelope"]["event_type"], json!("agent_done"));
        task.abort();
    }
}
