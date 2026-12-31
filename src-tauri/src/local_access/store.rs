//! Session-scoped local folder access, pending requests, and anchored operations.

use super::exec::ExecArgs;
use super::fs_ops::{self, LocalOpResponse};
use super::path_guard::{
    display_path, folder_for_request, map_io_error, open_or_create_folder, resolve_parent_and_name,
    resolve_write_parent,
};
use crate::process::tree::Tree;
use crate::window_create::is_pet;
use cap_std::fs::Dir;
use process_wrap::tokio::ChildWrapper;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::oneshot;

const ONCE_LIMIT: Duration = Duration::from_secs(10);
const EARLY_CANCEL_CAP: usize = 64;

/// The Ask window's answer to a pending access request.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Answer {
    Deny,
    Once,
    Allow,
    AllowAll,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AccessKind {
    Folder,
    File,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AccessLevel {
    Read,
    ReadDropped,
    ReadWrite,
}

/// What an operation needs from a grant.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Need {
    Read,
    Write,
}

impl Need {
    fn of_request(kind: &str) -> Option<Self> {
        match kind {
            "folder_read" => Some(Need::Read),
            "folder_write" => Some(Need::Write),
            _ => None,
        }
    }
}

/// Whether `level` on a row of `kind` grants `need`.
fn covers(level: AccessLevel, kind: AccessKind, need: Need) -> bool {
    need == Need::Read || (level == AccessLevel::ReadWrite && kind == AccessKind::Folder)
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FolderAccessRow {
    pub id: String,
    pub preset_id: String,
    pub name: String,
    pub display_path: String,
    pub kind: AccessKind,
    pub access: AccessLevel,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CommandAccessRow {
    pub id: String,
    pub preset_id: String,
    pub command: String,
    pub display_cwd: String,
}

/// A character's all-commands mode, held until it is turned off or the app quits.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AllCommandsRow {
    pub id: String,
    pub preset_id: String,
}

/// Whether a character's all-commands mode is on, at the store revision it was read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct AllCommandsState {
    pub revision: u64,
    pub on: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DroppedItemDto {
    pub token: String,
    pub name: String,
    pub kind: AccessKind,
    pub display_path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AttachedFile {
    pub kind: AccessKind,
    pub path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum ActivateOutcome {
    Attached { files: Vec<AttachedFile> },
    Unknown { tokens: Vec<String> },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessRequest {
    pub id: String,
    pub preset_id: String,
    pub kind: String,
    pub folder_path: String,
    pub target_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    pub deadline: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum LocalAccessOutcome {
    Allowed,
    AllowedOnce,
    Denied {
        #[serde(skip_serializing_if = "Option::is_none")]
        note: Option<String>,
    },
    Expired,
    Stopped,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LocalAccessSnapshot {
    pub revision: u64,
    pub folders: Vec<FolderAccessRow>,
    pub commands: Vec<CommandAccessRow>,
    pub all_commands: Vec<AllCommandsRow>,
}

#[derive(Clone, Debug)]
struct FolderAccess {
    id: String,
    preset_id: String,
    name: String,
    canonical_path: PathBuf,
    display_path: String,
    kind: AccessKind,
    access: AccessLevel,
}

impl FolderAccess {
    fn to_row(&self) -> FolderAccessRow {
        FolderAccessRow {
            id: self.id.clone(),
            preset_id: self.preset_id.clone(),
            name: self.name.clone(),
            display_path: self.display_path.clone(),
            kind: self.kind,
            access: self.access,
        }
    }
}

#[derive(Clone, Debug)]
struct CommandAccess {
    id: String,
    preset_id: String,
    command: String,
    canonical_cwd: PathBuf,
}

impl CommandAccess {
    fn to_row(&self) -> CommandAccessRow {
        CommandAccessRow {
            id: self.id.clone(),
            preset_id: self.preset_id.clone(),
            command: self.command.clone(),
            display_cwd: display_path(&self.canonical_cwd),
        }
    }
}

#[derive(Clone, Debug)]
struct Dropped {
    token: String,
    preset_id: String,
    kind: AccessKind,
    canonical_path: PathBuf,
    display_path: String,
}

#[derive(Clone, Debug)]
struct Pending {
    request: LocalAccessRequest,
    window_label: String,
    canonical_folder: PathBuf,
    until: Instant,
    outcome: Option<LocalAccessOutcome>,
    call_id: Option<String>,
    timeout_ms: Option<u64>,
}

/// A Run once answer, bound to the tool call whose retry redeems it.
#[derive(Clone, Debug)]
struct Once {
    window_label: String,
    call_id: String,
    preset_id: String,
    command: String,
    canonical_cwd: PathBuf,
    timeout_ms: Option<u64>,
    until: Instant,
}

impl Pending {
    /// The Run once answer this request's call redeems when it retries.
    fn once(&self, until: Instant) -> Result<Once, &'static str> {
        let Some(call_id) = self.call_id.clone() else {
            return Err("error: this request has no command call");
        };
        let Some(command) = self.request.command.clone() else {
            return Err("error: this request has no command");
        };
        Ok(Once {
            window_label: self.window_label.clone(),
            call_id,
            preset_id: self.request.preset_id.clone(),
            command,
            canonical_cwd: self.canonical_folder.clone(),
            timeout_ms: self.timeout_ms,
            until,
        })
    }
}

/// A command the store has let run, from its spawn until it finishes.
struct Running {
    preset_id: String,
    allowance: Option<String>,
    tree: Option<Tree>,
    cancel: Option<oneshot::Sender<()>>,
}

impl Running {
    /// Takes the cancel sender, sends it, and hands back the tree to kill after unlock.
    fn revoke(&mut self) -> Option<Tree> {
        if let Some(cancel) = self.cancel.take() {
            let _ = cancel.send(());
        }
        self.tree.clone()
    }
}

/// A command allowed to spawn: its running key and the cancel receiver.
#[derive(Debug)]
pub struct ExecTicket {
    pub(crate) window_label: String,
    pub(crate) call_id: String,
    pub(crate) cancel: oneshot::Receiver<()>,
}

/// A spawned command: its child, its process tree, and its cancel receiver.
pub type Spawned = (Box<dyn ChildWrapper>, Tree, oneshot::Receiver<()>);

struct State {
    folders: Vec<FolderAccess>,
    commands: Vec<CommandAccess>,
    all_commands: Vec<AllCommandsRow>,
    pending: Vec<Pending>,
    onces: HashMap<String, Once>,
    running: HashMap<(String, String), Running>,
    early: Vec<(String, String)>,
    recorded: HashMap<String, Vec<PathBuf>>,
    drops: HashMap<String, Vec<Dropped>>,
    next_id: u64,
    asked: u64,
    revision: u64,
}

impl State {
    fn alloc_id(&mut self) -> String {
        self.next_id += 1;
        format!("access-{}", self.next_id)
    }

    /// Registers one running command and returns the cancel side of its ticket.
    fn running_ticket(
        &mut self,
        key: (String, String),
        preset_id: &str,
        allowance: Option<String>,
    ) -> ExecTicket {
        let (cancel, receiver) = oneshot::channel();
        let ticket = ExecTicket {
            window_label: key.0.clone(),
            call_id: key.1.clone(),
            cancel: receiver,
        };
        self.running.insert(
            key,
            Running {
                preset_id: preset_id.to_owned(),
                allowance,
                tree: None,
                cancel: Some(cancel),
            },
        );
        ticket
    }

    fn alloc_drop_token(&mut self) -> String {
        self.next_id += 1;
        format!("drop-{}", self.next_id)
    }

    fn snapshot(&self) -> LocalAccessSnapshot {
        LocalAccessSnapshot {
            revision: self.revision,
            folders: self.folders.iter().map(FolderAccess::to_row).collect(),
            commands: self.commands.iter().map(CommandAccess::to_row).collect(),
            all_commands: self.all_commands.clone(),
        }
    }

    fn find_folder(&self, preset_id: &str, canonical_path: &Path, need: Need) -> Option<PathBuf> {
        self.folders
            .iter()
            .filter(|f| {
                f.preset_id == preset_id
                    && f.kind == AccessKind::Folder
                    && covers(f.access, f.kind, need)
                    && canonical_path.starts_with(&f.canonical_path)
            })
            .map(|f| f.canonical_path.clone())
            .max_by_key(|p| p.as_os_str().len())
    }

    fn find_exact_folder(
        &self,
        preset_id: &str,
        canonical_path: &Path,
        need: Need,
    ) -> Option<PathBuf> {
        self.folders
            .iter()
            .find(|f| {
                f.preset_id == preset_id
                    && f.kind == AccessKind::Folder
                    && covers(f.access, f.kind, need)
                    && f.canonical_path == canonical_path
            })
            .map(|f| f.canonical_path.clone())
    }

    fn find_file_row(&self, preset_id: &str, canonical_path: &Path) -> Option<&FolderAccess> {
        self.folders.iter().find(|f| {
            f.preset_id == preset_id
                && f.kind == AccessKind::File
                && f.canonical_path == canonical_path
        })
    }

    fn insert_folder(
        &mut self,
        preset_id: &str,
        canonical: PathBuf,
        access: AccessLevel,
    ) -> FolderAccessRow {
        // A row removes what it grants, so taking the parent back never revives a narrower row.
        let grants_write = covers(access, AccessKind::Folder, Need::Write);
        self.folders.retain(|f| {
            f.preset_id != preset_id
                || !f.canonical_path.starts_with(&canonical)
                || (!grants_write && covers(f.access, f.kind, Need::Write))
        });

        self.insert_row(preset_id, canonical, AccessKind::Folder, access)
    }

    fn insert_file(&mut self, preset_id: &str, canonical: PathBuf) -> FolderAccessRow {
        self.insert_row(
            preset_id,
            canonical,
            AccessKind::File,
            AccessLevel::ReadDropped,
        )
    }

    fn insert_row(
        &mut self,
        preset_id: &str,
        canonical: PathBuf,
        kind: AccessKind,
        access: AccessLevel,
    ) -> FolderAccessRow {
        let id = self.alloc_id();
        let entry = FolderAccess {
            id,
            preset_id: preset_id.to_owned(),
            name: path_name(&canonical),
            display_path: display_path(&canonical),
            canonical_path: canonical,
            kind,
            access,
        };
        let row = entry.to_row();
        self.folders.push(entry);
        row
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Reads a `File` row's exact entry without following a symlink or accepting a directory.
fn read_file_row(
    dir: &Dir,
    name: &OsStr,
    display_target: &Path,
    offset: Option<usize>,
    limit: Option<usize>,
) -> LocalOpResponse {
    match fs_ops::open_regular(dir, name, display_target) {
        Ok((file, len)) => fs_ops::read_opened_file(file, display_target, len, offset, limit),
        Err(resp) => *resp,
    }
}

/// Refuses a doomed write or edit before it raises an Ask or uses a grant.
fn check_write_target(
    canonical_parent: &Path,
    name: &OsStr,
    display_target: &Path,
    must_exist: bool,
) -> Result<(), Box<LocalOpResponse>> {
    match std::fs::symlink_metadata(canonical_parent.join(name)) {
        Ok(meta) => {
            match fs_ops::target_refusal(&cap_std::fs::Metadata::from_just_metadata(meta)) {
                Some(resp) => Err(Box::new(resp)),
                None => Ok(()),
            }
        }
        Err(e) if e.kind() == ErrorKind::NotFound && !must_exist => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Err(Box::new(LocalOpResponse::Error {
            message: "error: file does not exist".into(),
        })),
        Err(e) => Err(Box::new(map_io_error(display_target, e))),
    }
}

fn path_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| display_path(path))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn ask_label(window_label: &str) -> Option<String> {
    if window_label == "main" {
        Some("ask".into())
    } else {
        window_label
            .strip_prefix("pet-")
            .map(|id| format!("ask-{id}"))
    }
}

fn cancelled_command() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: command cancelled".into(),
    }
}

fn once_used() -> LocalOpResponse {
    LocalOpResponse::Error {
        message: "error: the Run once answer was used, stopped or expired".into(),
    }
}

pub struct LocalAccessStore {
    state: Mutex<State>,
    changed: Condvar,
    emit: Box<dyn Fn(&LocalAccessSnapshot) + Send + Sync>,
    limit: Duration,
    once_limit: Duration,
}

impl LocalAccessStore {
    pub fn new(
        limit: Duration,
        emit: impl Fn(&LocalAccessSnapshot) + Send + Sync + 'static,
    ) -> Self {
        Self {
            state: Mutex::new(State {
                folders: Vec::new(),
                commands: Vec::new(),
                all_commands: Vec::new(),
                pending: Vec::new(),
                onces: HashMap::new(),
                running: HashMap::new(),
                early: Vec::new(),
                recorded: HashMap::new(),
                drops: HashMap::new(),
                next_id: 0,
                asked: 0,
                revision: 0,
            }),
            changed: Condvar::new(),
            emit: Box::new(emit),
            limit,
            once_limit: ONCE_LIMIT,
        }
    }

    fn publish(&self, mut state: MutexGuard<'_, State>) {
        state.revision += 1;
        let snapshot = state.snapshot();
        drop(state);
        self.changed.notify_all();
        (self.emit)(&snapshot);
    }

    pub fn snapshot(&self) -> LocalAccessSnapshot {
        lock(&self.state).snapshot()
    }

    pub fn record_window_drop(&self, window_label: &str, paths: Vec<PathBuf>) {
        lock(&self.state)
            .recorded
            .entry(window_label.to_owned())
            .or_default()
            .extend(paths);
    }

    pub fn take_window_dropped(&self, window_label: &str, preset_id: &str) -> Vec<DroppedItemDto> {
        let paths = lock(&self.state)
            .recorded
            .remove(window_label)
            .unwrap_or_default();
        let mut resolved = Vec::new();
        for path in paths {
            let Ok(canonical) = std::fs::canonicalize(&path) else {
                continue;
            };
            let Ok(meta) = std::fs::metadata(&canonical) else {
                continue;
            };
            let kind = if meta.is_dir() {
                AccessKind::Folder
            } else if meta.is_file() {
                AccessKind::File
            } else {
                continue;
            };
            let name = path_name(&canonical);
            let display = display_path(&canonical);
            resolved.push((canonical, kind, name, display));
        }

        let mut state = lock(&self.state);
        let mut items = Vec::with_capacity(resolved.len());
        for (canonical, kind, name, display) in resolved {
            let token = state.alloc_drop_token();
            items.push(DroppedItemDto {
                token: token.clone(),
                name: name.clone(),
                kind,
                display_path: display.clone(),
            });
            state
                .drops
                .entry(window_label.to_owned())
                .or_default()
                .push(Dropped {
                    token,
                    preset_id: preset_id.to_owned(),
                    kind,
                    canonical_path: canonical,
                    display_path: display,
                });
        }
        items
    }

    pub fn activate_dropped(
        &self,
        window_label: &str,
        preset_id: &str,
        tokens: &[String],
    ) -> ActivateOutcome {
        let mut state = lock(&self.state);
        let mut unknown = Vec::new();
        let mut seen: Vec<&String> = Vec::new();
        for token in tokens {
            if seen.contains(&token) {
                unknown.push(token.clone());
                continue;
            }
            seen.push(token);
            let held = state.drops.get(window_label).is_some_and(|drops| {
                drops
                    .iter()
                    .any(|d| d.token == *token && d.preset_id == preset_id)
            });
            if !held {
                unknown.push(token.clone());
            }
        }
        if !unknown.is_empty() {
            return ActivateOutcome::Unknown { tokens: unknown };
        }

        let held = state.drops.remove(window_label).unwrap_or_default();
        let mut selected = HashMap::with_capacity(tokens.len());
        let mut remaining = Vec::with_capacity(held.len());
        for dropped in held {
            if tokens.contains(&dropped.token) {
                selected.insert(dropped.token.clone(), dropped);
            } else {
                remaining.push(dropped);
            }
        }
        if !remaining.is_empty() {
            state.drops.insert(window_label.to_owned(), remaining);
        }

        let mut files = Vec::with_capacity(tokens.len());
        let mut changed = false;
        for token in tokens {
            let Some(dropped) = selected.remove(token) else {
                continue;
            };
            let covered = state
                .find_folder(preset_id, &dropped.canonical_path, Need::Read)
                .is_some()
                || (dropped.kind == AccessKind::File
                    && state
                        .find_file_row(preset_id, &dropped.canonical_path)
                        .is_some());
            if !covered {
                match dropped.kind {
                    AccessKind::Folder => {
                        state.insert_folder(
                            preset_id,
                            dropped.canonical_path,
                            AccessLevel::ReadDropped,
                        );
                    }
                    AccessKind::File => {
                        state.insert_file(preset_id, dropped.canonical_path);
                    }
                }
                changed = true;
            }
            files.push(AttachedFile {
                kind: dropped.kind,
                path: dropped.display_path,
            });
        }
        if changed {
            self.publish(state);
        }
        ActivateOutcome::Attached { files }
    }

    pub fn discard_dropped(&self, window_label: &str, tokens: &[String]) {
        let mut state = lock(&self.state);
        if let Some(drops) = state.drops.get_mut(window_label) {
            drops.retain(|d| !tokens.contains(&d.token));
        }
    }

    fn authorize_or_request(
        &self,
        preset_id: &str,
        window_label: &str,
        raw_path: &str,
        why: Option<&str>,
        need: Need,
        must_exist: bool,
    ) -> Result<(Dir, PathBuf, PathBuf), Box<LocalOpResponse>> {
        // A write resolves its parent, which may not exist yet, and leaf; a read may target the folder itself.
        let (canonical_parent, name, display_target) = match need {
            Need::Read => {
                let (parent, name) = resolve_parent_and_name(raw_path)?;
                let display = match &name {
                    Some(name) => parent.join(name),
                    None => parent.clone(),
                };
                (parent, name, display)
            }
            Need::Write => {
                let (parent, leaf) = resolve_write_parent(raw_path)?;
                let display = parent.join(&leaf);
                check_write_target(&parent, &leaf, &display, must_exist)?;
                (parent, Some(leaf), display)
            }
        };

        let mut state = lock(&self.state);
        let now = Instant::now();
        state
            .pending
            .retain(|p| p.until.checked_add(self.limit).is_none_or(|t| t > now));
        let matched =
            if let Some(folder_root) = state.find_folder(preset_id, &canonical_parent, need) {
                let mut rel = canonical_parent
                    .strip_prefix(&folder_root)
                    .unwrap_or_else(|_| Path::new(""))
                    .to_path_buf();
                if let Some(n) = &name {
                    rel.push(n);
                }
                Some((folder_root, rel))
            } else if need == Need::Read && name.is_some() {
                state
                    .find_exact_folder(preset_id, &display_target, need)
                    .map(|folder_root| (folder_root, PathBuf::new()))
            } else {
                None
            };
        if let Some((folder_root, rel)) = matched {
            drop(state);
            let dir = if need == Need::Write && !must_exist {
                open_or_create_folder(&folder_root)?
            } else {
                Dir::open_ambient_dir(&folder_root, cap_std::ambient_authority())
                    .map_err(|e| Box::new(map_io_error(&folder_root, e)))?
            };
            return Ok((dir, rel, display_target));
        }
        drop(state);

        // A write always asks for the target's parent folder, never the target itself.
        let canonical_folder = match need {
            Need::Read => folder_for_request(&display_target, &canonical_parent)?,
            Need::Write => canonical_parent.clone(),
        };

        let mut state = lock(&self.state);
        state.asked += 1;
        let request = LocalAccessRequest {
            id: format!("r{}", state.asked),
            preset_id: preset_id.to_owned(),
            kind: match need {
                Need::Read => "folder_read".into(),
                Need::Write => "folder_write".into(),
            },
            folder_path: display_path(&canonical_folder),
            target_path: display_path(&display_target),
            command: None,
            why: why.map(str::to_owned),
            deadline: now_ms() + self.limit.as_millis() as u64,
        };
        state.pending.push(Pending {
            request: request.clone(),
            window_label: window_label.to_owned(),
            canonical_folder,
            until: Instant::now() + self.limit,
            outcome: None,
            call_id: None,
            timeout_ms: None,
        });
        Err(Box::new(LocalOpResponse::NeedsAccess { request }))
    }

    pub fn read_file(
        &self,
        preset_id: &str,
        window_label: &str,
        path: &str,
        offset: Option<usize>,
        limit: Option<usize>,
        why: Option<&str>,
    ) -> LocalOpResponse {
        if let Some(response) = self.read_exact_file_row(preset_id, path, offset, limit) {
            return response;
        }
        let (dir, rel, display_target) = match self.authorize_or_request(
            preset_id,
            window_label,
            path,
            why,
            Need::Read,
            false,
        ) {
            Ok(triple) => triple,
            Err(resp) => return *resp,
        };
        fs_ops::read_file(&dir, &rel, &display_target, offset, limit)
    }

    /// Reads the exact file an existing `File` row grants, before any folder-scoped request.
    fn read_exact_file_row(
        &self,
        preset_id: &str,
        raw_path: &str,
        offset: Option<usize>,
        limit: Option<usize>,
    ) -> Option<LocalOpResponse> {
        let (canonical_parent, name) = resolve_parent_and_name(raw_path).ok()?;
        let display_target = canonical_parent.join(name?);
        let state = lock(&self.state);
        let row = state.find_file_row(preset_id, &display_target)?;
        let root = row.canonical_path.parent()?.to_path_buf();
        let file_name = row.canonical_path.file_name()?.to_os_string();
        drop(state);
        let dir = match Dir::open_ambient_dir(&root, cap_std::ambient_authority()) {
            Ok(dir) => dir,
            Err(e) => return Some(map_io_error(&display_target, e)),
        };
        Some(read_file_row(
            &dir,
            &file_name,
            &display_target,
            offset,
            limit,
        ))
    }

    pub fn write_file(
        &self,
        preset_id: &str,
        window_label: &str,
        path: &str,
        content: &str,
        why: Option<&str>,
    ) -> LocalOpResponse {
        if let Some(resp) = fs_ops::content_refusal(content) {
            return resp;
        }
        let (dir, rel, display_target) =
            match self.authorize_or_request(preset_id, window_label, path, why, Need::Write, false)
            {
                Ok(triple) => triple,
                Err(resp) => return *resp,
            };
        fs_ops::write_file(&dir, &rel, &display_target, content)
    }

    pub fn edit_file(
        &self,
        preset_id: &str,
        window_label: &str,
        path: &str,
        old_string: &str,
        new_string: &str,
        why: Option<&str>,
    ) -> LocalOpResponse {
        if let Some(resp) = fs_ops::edit_strings_refusal(old_string, new_string) {
            return resp;
        }
        let (dir, rel, display_target) = match self.authorize_or_request(
            preset_id,
            window_label,
            path,
            why,
            Need::Write,
            true,
        ) {
            Ok(triple) => triple,
            Err(resp) => return *resp,
        };
        fs_ops::edit_file(&dir, &rel, &display_target, old_string, new_string)
    }

    pub fn search_files(
        &self,
        preset_id: &str,
        window_label: &str,
        path: &str,
        query: &str,
        regex: Option<bool>,
        why: Option<&str>,
    ) -> LocalOpResponse {
        if query.is_empty() {
            return LocalOpResponse::Error {
                message: "error: query must not be empty".into(),
            };
        }
        let (dir, rel, display_root) = match self.authorize_or_request(
            preset_id,
            window_label,
            path,
            why,
            Need::Read,
            false,
        ) {
            Ok(triple) => triple,
            Err(resp) => return *resp,
        };
        fs_ops::search_files(&dir, &rel, &display_root, query, regex)
    }

    pub fn wait(&self, request_id: &str) -> LocalAccessOutcome {
        let mut state = lock(&self.state);
        loop {
            let Some(index) = state
                .pending
                .iter()
                .position(|p| p.request.id == request_id)
            else {
                return LocalAccessOutcome::Stopped;
            };
            if let Some(outcome) = state.pending[index].outcome.clone() {
                state.pending.remove(index);
                return outcome;
            }
            let remaining = state.pending[index]
                .until
                .saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                state.pending.remove(index);
                return LocalAccessOutcome::Expired;
            }
            state = self
                .changed
                .wait_timeout(state, remaining)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
    }

    pub fn answer(
        &self,
        request_id: &str,
        caller_label: &str,
        decision: Answer,
        note: Option<String>,
    ) -> Result<(), String> {
        let mut state = lock(&self.state);
        let Some(index) = state
            .pending
            .iter()
            .position(|p| p.request.id == request_id)
        else {
            return Err(format!("error: unknown request: {request_id}"));
        };
        if state.pending[index].outcome.is_some() {
            return Err(format!("error: unknown request: {request_id}"));
        }
        let expected_ask = ask_label(&state.pending[index].window_label);
        if expected_ask.as_deref() != Some(caller_label) {
            return Err("error: only the Ask window can answer".into());
        }
        if Instant::now() >= state.pending[index].until {
            state.pending[index].outcome = Some(LocalAccessOutcome::Expired);
            drop(state);
            self.changed.notify_all();
            return Err("error: request expired".into());
        }

        if decision == Answer::Deny {
            let note = note
                .filter(|n| !n.is_empty())
                .map(|n| n.chars().take(200).collect());
            state.pending[index].outcome = Some(LocalAccessOutcome::Denied { note });
            drop(state);
            self.changed.notify_all();
            return Ok(());
        }

        if decision == Answer::AllowAll {
            if Need::of_request(&state.pending[index].request.kind).is_some() {
                return Err("error: Allow all commands applies to a command request".into());
            }
            let preset_id = state.pending[index].request.preset_id.clone();
            let now = Instant::now();
            let until = now + self.once_limit;
            let released: Vec<(usize, Once)> = state
                .pending
                .iter()
                .enumerate()
                .filter(|(_, p)| {
                    p.outcome.is_none()
                        && p.request.kind == "exec"
                        && p.request.preset_id == preset_id
                        && p.until > now
                })
                .filter_map(|(i, p)| p.once(until).ok().map(|once| (i, once)))
                .collect();
            for (released_index, once) in released {
                let id = state.pending[released_index].request.id.clone();
                state.onces.insert(id, once);
                state.pending[released_index].outcome = Some(LocalAccessOutcome::AllowedOnce);
            }
            if !state.all_commands.iter().any(|r| r.preset_id == preset_id) {
                let id = state.alloc_id();
                state.all_commands.push(AllCommandsRow { id, preset_id });
            }
            self.publish(state);
            return Ok(());
        }

        let folder_need = Need::of_request(&state.pending[index].request.kind);
        if decision == Answer::Once {
            if folder_need.is_some() {
                return Err("error: Run once applies to a command request".into());
            }
            let once = state.pending[index].once(Instant::now() + self.once_limit)?;
            state.onces.insert(request_id.to_owned(), once);
            state.pending[index].outcome = Some(LocalAccessOutcome::AllowedOnce);
            drop(state);
            self.changed.notify_all();
            return Ok(());
        }

        let Some(need) = folder_need else {
            let (preset_id, command, canonical_cwd) = {
                let pending = &state.pending[index];
                (
                    pending.request.preset_id.clone(),
                    pending.request.command.clone(),
                    pending.canonical_folder.clone(),
                )
            };
            let Some(command) = command else {
                return Err("error: this request has no command".into());
            };
            let exists = state.commands.iter().any(|c| {
                c.preset_id == preset_id && c.command == command && c.canonical_cwd == canonical_cwd
            });
            if !exists {
                let id = state.alloc_id();
                state.commands.push(CommandAccess {
                    id,
                    preset_id,
                    command,
                    canonical_cwd,
                });
            }
            state.pending[index].outcome = Some(LocalAccessOutcome::Allowed);
            self.publish(state);
            return Ok(());
        };

        let preset_id = state.pending[index].request.preset_id.clone();
        let canonical_folder = state.pending[index].canonical_folder.clone();
        let level = match need {
            Need::Read => AccessLevel::Read,
            Need::Write => AccessLevel::ReadWrite,
        };
        state.pending[index].outcome = Some(LocalAccessOutcome::Allowed);
        for pending in &mut state.pending {
            if pending.outcome.is_none()
                && pending.request.preset_id == preset_id
                && pending.canonical_folder.starts_with(&canonical_folder)
                && Need::of_request(&pending.request.kind)
                    .is_some_and(|need| covers(level, AccessKind::Folder, need))
            {
                pending.outcome = Some(LocalAccessOutcome::Allowed);
            }
        }
        state.insert_folder(&preset_id, canonical_folder, level);
        self.publish(state);
        Ok(())
    }

    #[allow(clippy::result_large_err)]
    pub fn exec_request(
        &self,
        args: &ExecArgs<'_>,
        canonical_cwd: &Path,
    ) -> Result<ExecTicket, LocalOpResponse> {
        let mut state = lock(&self.state);
        let now = Instant::now();
        state.onces.retain(|_, held| held.until > now);
        let key = (args.window.to_owned(), args.call_id.to_owned());
        if state.early.contains(&key) {
            state.early.retain(|held| held != &key);
            return Err(cancelled_command());
        }
        if state.running.contains_key(&key) {
            return Err(LocalOpResponse::Error {
                message: "error: call id already running".into(),
            });
        }

        if let Some(id) = args.once {
            let matches = state.onces.get(id).is_some_and(|held| {
                held.window_label == args.window
                    && held.call_id == args.call_id
                    && held.preset_id == args.preset_id
                    && held.command == args.command
                    && held.canonical_cwd == canonical_cwd
                    && held.timeout_ms == args.timeout_ms
            });
            if !matches {
                return Err(once_used());
            }
            state.onces.remove(id);
            return Ok(state.running_ticket(key, args.preset_id, None));
        }

        let allowance = state
            .commands
            .iter()
            .find(|c| {
                c.preset_id == args.preset_id
                    && c.command == args.command
                    && c.canonical_cwd == canonical_cwd
            })
            .map(|c| c.id.clone());
        if let Some(allowance) = allowance {
            return Ok(state.running_ticket(key, args.preset_id, Some(allowance)));
        }

        if state
            .all_commands
            .iter()
            .any(|row| row.preset_id == args.preset_id)
        {
            return Ok(state.running_ticket(key, args.preset_id, None));
        }

        state.asked += 1;
        let request = LocalAccessRequest {
            id: format!("r{}", state.asked),
            preset_id: args.preset_id.to_owned(),
            kind: "exec".into(),
            folder_path: display_path(canonical_cwd),
            target_path: String::new(),
            command: Some(args.command.to_owned()),
            why: args.why.map(str::to_owned),
            deadline: now_ms() + self.limit.as_millis() as u64,
        };
        state.pending.push(Pending {
            request: request.clone(),
            window_label: args.window.to_owned(),
            canonical_folder: canonical_cwd.to_path_buf(),
            until: Instant::now() + self.limit,
            outcome: None,
            call_id: Some(args.call_id.to_owned()),
            timeout_ms: args.timeout_ms,
        });
        Err(LocalOpResponse::NeedsAccess { request })
    }

    #[allow(clippy::result_large_err)]
    pub fn exec_spawn(
        &self,
        ticket: ExecTicket,
        spawn: impl FnOnce() -> std::io::Result<(Box<dyn ChildWrapper>, Tree)>,
    ) -> Result<Spawned, LocalOpResponse> {
        let mut state = lock(&self.state);
        let key = (ticket.window_label.clone(), ticket.call_id.clone());
        let live = match state.running.get(&key) {
            Some(running) => running.cancel.is_some(),
            None => false,
        };
        if !live {
            state.running.remove(&key);
            return Err(cancelled_command());
        }
        match spawn() {
            Ok((child, tree)) => {
                if let Some(running) = state.running.get_mut(&key) {
                    running.tree = Some(tree.clone());
                }
                Ok((child, tree, ticket.cancel))
            }
            Err(error) => {
                state.running.remove(&key);
                Err(LocalOpResponse::Error {
                    message: format!("error: {error}"),
                })
            }
        }
    }

    pub fn exec_finished(&self, window_label: &str, call_id: &str) {
        lock(&self.state)
            .running
            .remove(&(window_label.to_owned(), call_id.to_owned()));
    }

    pub fn exec_cancel(&self, window_label: &str, call_id: &str) {
        let key = (window_label.to_owned(), call_id.to_owned());
        let mut state = lock(&self.state);
        let Some(running) = state.running.get_mut(&key) else {
            if !state.early.contains(&key) {
                if state.early.len() == EARLY_CANCEL_CAP {
                    state.early.remove(0);
                }
                state.early.push(key);
            }
            return;
        };
        let tree = running.revoke();
        drop(state);
        if let Some(tree) = tree {
            tree.kill();
        }
    }

    pub fn stop_all(&self) {
        let mut state = lock(&self.state);
        let trees: Vec<Tree> = state
            .running
            .values_mut()
            .filter_map(Running::revoke)
            .collect();
        drop(state);
        for tree in trees {
            tree.kill();
        }
    }

    pub fn cancel(&self, request_id: &str) {
        let mut state = lock(&self.state);
        state.onces.remove(request_id);
        if let Some(pending) = state
            .pending
            .iter_mut()
            .find(|p| p.request.id == request_id && p.outcome.is_none())
        {
            pending.outcome = Some(LocalAccessOutcome::Stopped);
            drop(state);
            self.changed.notify_all();
        }
    }

    pub fn window_closed(&self, label: &str) {
        let mut state = lock(&self.state);
        state.recorded.remove(label);
        state.drops.remove(label);
        let mut changed = false;
        for pending in &mut state.pending {
            if pending.outcome.is_none()
                && (pending.window_label == label
                    || ask_label(&pending.window_label).as_deref() == Some(label))
            {
                pending.outcome = Some(LocalAccessOutcome::Stopped);
                changed = true;
            }
        }
        let mut trees = Vec::new();
        if is_pet(label) {
            state.onces.retain(|_, once| once.window_label != label);
            for ((window, _), running) in state.running.iter_mut() {
                if window != label {
                    continue;
                }
                if let Some(tree) = running.revoke() {
                    trees.push(tree);
                }
            }
        }
        if changed {
            self.changed.notify_all();
        }
        drop(state);
        for tree in trees {
            tree.kill();
        }
    }

    pub fn clear_preset(&self, preset_id: &str) {
        let mut state = lock(&self.state);
        let before_rows = state.folders.len() + state.commands.len() + state.all_commands.len();
        state.folders.retain(|f| f.preset_id != preset_id);
        state.commands.retain(|c| c.preset_id != preset_id);
        state.all_commands.retain(|r| r.preset_id != preset_id);
        state.onces.retain(|_, once| once.preset_id != preset_id);
        for drops in state.drops.values_mut() {
            drops.retain(|d| d.preset_id != preset_id);
        }
        let mut trees = Vec::new();
        for running in state.running.values_mut() {
            if running.preset_id != preset_id {
                continue;
            }
            if let Some(tree) = running.revoke() {
                trees.push(tree);
            }
        }
        let mut pending_changed = false;
        for pending in &mut state.pending {
            if pending.outcome.is_none() && pending.request.preset_id == preset_id {
                pending.outcome = Some(LocalAccessOutcome::Denied { note: None });
                pending_changed = true;
            }
        }
        let rows_changed =
            state.folders.len() + state.commands.len() + state.all_commands.len() != before_rows;
        if rows_changed {
            self.publish(state);
        } else {
            if pending_changed {
                self.changed.notify_all();
            }
            drop(state);
        }
        for tree in trees {
            tree.kill();
        }
    }

    pub fn take_back(&self, id: &str) -> Result<(), String> {
        let mut state = lock(&self.state);
        if let Some(idx) = state.folders.iter().position(|f| f.id == id) {
            state.folders.remove(idx);
            self.publish(state);
            return Ok(());
        }
        // One allocator numbers every row, so an id matches at most one list.
        if let Some(idx) = state.all_commands.iter().position(|r| r.id == id) {
            state.all_commands.remove(idx);
            self.publish(state);
            return Ok(());
        }
        let idx = state
            .commands
            .iter()
            .position(|c| c.id == id)
            .ok_or_else(|| format!("error: unknown access: {id}"))?;
        state.commands.remove(idx);
        let mut trees = Vec::new();
        for running in state.running.values_mut() {
            if running.allowance.as_deref() != Some(id) {
                continue;
            }
            if let Some(tree) = running.revoke() {
                trees.push(tree);
            }
        }
        self.publish(state);
        for tree in trees {
            tree.kill();
        }
        Ok(())
    }

    pub fn take_back_all(&self) {
        let mut state = lock(&self.state);
        let had_rows = !state.folders.is_empty()
            || !state.commands.is_empty()
            || !state.all_commands.is_empty();
        state.folders.clear();
        state.commands.clear();
        state.all_commands.clear();
        state.onces.clear();
        state.recorded.clear();
        state.drops.clear();
        let mut trees = Vec::new();
        for running in state.running.values_mut() {
            if let Some(tree) = running.revoke() {
                trees.push(tree);
            }
        }
        let mut pending_changed = false;
        for pending in &mut state.pending {
            if pending.outcome.is_none() {
                pending.outcome = Some(LocalAccessOutcome::Denied { note: None });
                pending_changed = true;
            }
        }
        if had_rows {
            self.publish(state);
        } else {
            if pending_changed {
                self.changed.notify_all();
            }
            drop(state);
        }
        for tree in trees {
            tree.kill();
        }
    }

    /// Turns off one character's all-commands mode; a command already running keeps running.
    pub fn end_all_commands(&self, preset_id: &str) {
        let mut state = lock(&self.state);
        let before = state.all_commands.len();
        state.all_commands.retain(|r| r.preset_id != preset_id);
        if state.all_commands.len() != before {
            self.publish(state);
        }
    }

    /// Reads whether one character's all-commands mode is on, with the revision it was read at.
    pub fn all_commands_state(&self, preset_id: &str) -> AllCommandsState {
        let state = lock(&self.state);
        AllCommandsState {
            revision: state.revision,
            on: state.all_commands.iter().any(|r| r.preset_id == preset_id),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use std::thread;
    use tempfile::tempdir;

    fn store(limit: Duration) -> LocalAccessStore {
        LocalAccessStore::new(limit, |_| {})
    }

    impl LocalAccessStore {
        #[allow(clippy::too_many_arguments)]
        #[allow(clippy::result_large_err)]
        fn request(
            &self,
            window: &str,
            call_id: &str,
            preset_id: &str,
            command: &str,
            cwd: &Path,
            timeout_ms: Option<u64>,
            once: Option<&str>,
            why: Option<&str>,
        ) -> Result<ExecTicket, LocalOpResponse> {
            let cwd_text = cwd.to_string_lossy();
            let args = ExecArgs {
                window,
                call_id,
                preset_id,
                command,
                cwd: &cwd_text,
                timeout_ms,
                once,
                why,
            };
            self.exec_request(&args, cwd)
        }
    }

    fn require_needs_access(resp: LocalOpResponse) -> LocalAccessRequest {
        match resp {
            LocalOpResponse::NeedsAccess { request } => request,
            other => panic!("expected NeedsAccess, got {other:?}"),
        }
    }

    fn allow_folder_via_answer(
        store: &LocalAccessStore,
        preset_id: &str,
        folder: &Path,
    ) -> FolderAccessRow {
        let req = require_needs_access(store.read_file(
            preset_id,
            "main",
            &folder.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.answer(&req.id, "ask", Answer::Allow, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);
        assert!(matches!(
            store.read_file(
                preset_id,
                "main",
                &folder.to_string_lossy(),
                None,
                None,
                None
            ),
            LocalOpResponse::Ok { .. }
        ));
        let expected_display = display_path(&std::fs::canonicalize(folder).unwrap());
        store
            .snapshot()
            .folders
            .into_iter()
            .find(|row| row.preset_id == preset_id && row.display_path == expected_display)
            .expect("expected granted folder in snapshot")
    }

    #[test]
    fn ungranted_read_records_separate_requests_with_display_paths() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("hello.txt");
        std::fs::write(&file, "world").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();

        let store = store(Duration::from_secs(5));
        let req1 = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            Some("check notes"),
        ));
        assert_eq!(req1.preset_id, "p1");
        assert_eq!(req1.kind, "folder_read");
        assert_eq!(req1.folder_path, canonical_dir.to_string_lossy());
        assert_eq!(req1.target_path, canonical_file.to_string_lossy());
        assert_eq!(req1.why.as_deref(), Some("check notes"));
        assert!(req1.id.starts_with('r'));

        let req2 = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_ne!(req1.id, req2.id);
    }

    #[test]
    fn answer_from_ask_allows_read_and_consumes_request_once() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();
        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        let wait_store = store.clone();
        let req_id = req.id.clone();
        let waiter = thread::spawn(move || wait_store.wait(&req_id));

        store.answer(&req.id, "ask", Answer::Allow, None).unwrap();
        assert_eq!(waiter.join().unwrap(), LocalAccessOutcome::Allowed);
        assert!(matches!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::Ok { .. }
        ));
        assert_eq!(store.snapshot().folders.len(), 1);
        assert!(store.answer(&req.id, "ask", Answer::Allow, None).is_err());
    }

    #[test]
    fn answer_from_non_ask_or_wrong_pet_ask_is_refused_and_stays_pending() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_access(store.read_file(
            "p1",
            "pet-a",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        assert!(store.answer(&req.id, "pet-a", Answer::Allow, None).is_err());
        assert!(store.answer(&req.id, "ask-b", Answer::Allow, None).is_err());
        assert!(store
            .answer(&req.id, "settings", Answer::Allow, None)
            .is_err());

        // Still pending: the matching Ask window can still answer it.
        store.answer(&req.id, "ask-a", Answer::Allow, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);
    }

    #[test]
    fn answer_checks_caller_label_before_expiry() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = store(Duration::from_millis(10));
        let req = require_needs_access(store.read_file(
            "p1",
            "pet-a",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        thread::sleep(Duration::from_millis(25));

        assert_eq!(
            store.answer(&req.id, "pet-a", Answer::Allow, None),
            Err("error: only the Ask window can answer".into())
        );
        assert_eq!(
            store.answer(&req.id, "ask-a", Answer::Allow, None),
            Err("error: request expired".into())
        );
    }

    #[cfg(unix)]
    #[test]
    fn ungranted_symlink_requests_its_parent_folder_and_refuses_on_retry() {
        let dir_a = tempdir().unwrap();
        let dir_b = tempdir().unwrap();
        let target_b = dir_b.path().join("f.txt");
        std::fs::write(&target_b, "secret").unwrap();
        let link = dir_a.path().join("link");
        std::os::unix::fs::symlink(&target_b, &link).unwrap();

        let canonical_a = std::fs::canonicalize(dir_a.path()).unwrap();
        let expected_target = canonical_a.join("link");

        let store = store(Duration::from_secs(5));
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &link.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.folder_path, display_path(&canonical_a));
        assert_eq!(req.target_path, display_path(&expected_target));

        store.answer(&req.id, "ask", Answer::Allow, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);
        assert_eq!(
            store.read_file("p1", "main", &link.to_string_lossy(), None, None, None),
            LocalOpResponse::Error {
                message: "error: refused to follow symlink".into()
            }
        );
    }

    #[test]
    fn deny_with_note_returns_denied_and_grants_no_access() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();
        let store = Arc::new(store(Duration::from_secs(5)));
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        store
            .answer(&req.id, "ask", Answer::Deny, Some("not that folder".into()))
            .unwrap();
        assert_eq!(
            store.wait(&req.id),
            LocalAccessOutcome::Denied {
                note: Some("not that folder".into()),
            }
        );
        assert!(matches!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::NeedsAccess { .. }
        ));
        assert!(store.snapshot().folders.is_empty());
    }

    #[test]
    fn unanswered_request_expires_after_limit() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = store(Duration::from_millis(30));
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Expired);
    }

    #[test]
    fn cancel_stops_pending_request() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "a").unwrap();

        let store = store(Duration::from_secs(5));
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.cancel(&req.id);
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Stopped);
    }

    #[test]
    fn window_closed_stops_matching_pet_and_ask_requests() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "a").unwrap();

        let store = store(Duration::from_secs(5));
        let r_pet = require_needs_access(store.read_file(
            "p1",
            "pet-1",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.window_closed("pet-1");
        assert_eq!(store.wait(&r_pet.id), LocalAccessOutcome::Stopped);

        let r_ask = require_needs_access(store.read_file(
            "p1",
            "pet-2",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.window_closed("ask-2");
        assert_eq!(store.wait(&r_ask.id), LocalAccessOutcome::Stopped);
    }

    #[test]
    fn allowing_parent_allows_sibling_pending_request_under_it() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let f1 = dir.path().join("a.txt");
        let f2 = sub.join("b.txt");
        std::fs::write(&f1, "a").unwrap();
        std::fs::write(&f2, "b").unwrap();

        let store = store(Duration::from_secs(5));
        let r_parent = require_needs_access(store.read_file(
            "p1",
            "main",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        let r_child = require_needs_access(store.read_file(
            "p1",
            "pet-3",
            &f2.to_string_lossy(),
            None,
            None,
            None,
        ));
        store
            .answer(&r_parent.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.wait(&r_parent.id), LocalAccessOutcome::Allowed);
        assert_eq!(store.wait(&r_child.id), LocalAccessOutcome::Allowed);
    }

    #[test]
    fn clear_preset_denies_pending_and_removes_only_target_preset_access() {
        let dir = tempdir().unwrap();
        let f1 = dir.path().join("a.txt");
        std::fs::write(&f1, "a").unwrap();

        let other = tempdir().unwrap();
        let other_file = other.path().join("c.txt");
        std::fs::write(&other_file, "c").unwrap();

        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());
        allow_folder_via_answer(&store, "p2", other.path());

        let r_p1_pending = require_needs_access(store.read_file(
            "p1",
            "main",
            &other_file.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.clear_preset("p1");
        assert_eq!(
            store.wait(&r_p1_pending.id),
            LocalAccessOutcome::Denied { note: None }
        );
        assert!(matches!(
            store.read_file("p1", "main", &f1.to_string_lossy(), None, None, None),
            LocalOpResponse::NeedsAccess { .. }
        ));
        assert!(matches!(
            store.read_file(
                "p2",
                "main",
                &other_file.to_string_lossy(),
                None,
                None,
                None
            ),
            LocalOpResponse::Ok { .. }
        ));
        assert_eq!(store.snapshot().folders.len(), 1);
    }

    #[test]
    fn take_back_all_clears_all_access_and_denies_pending_requests() {
        let dir = tempdir().unwrap();
        let f1 = dir.path().join("a.txt");
        std::fs::write(&f1, "a").unwrap();

        let other = tempdir().unwrap();
        let other_file = other.path().join("c.txt");
        std::fs::write(&other_file, "c").unwrap();

        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p2", other.path());
        let r_p2_pending = require_needs_access(store.read_file(
            "p2",
            "main",
            &f1.to_string_lossy(),
            None,
            None,
            None,
        ));
        store.take_back_all();
        assert_eq!(
            store.wait(&r_p2_pending.id),
            LocalAccessOutcome::Denied { note: None }
        );
        assert!(store.snapshot().folders.is_empty());
        assert!(matches!(
            store.read_file(
                "p2",
                "main",
                &other_file.to_string_lossy(),
                None,
                None,
                None
            ),
            LocalOpResponse::NeedsAccess { .. }
        ));
    }

    #[test]
    fn parent_folder_access_replaces_child_and_take_back_leaves_no_access() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let file = sub.join("note.txt");
        std::fs::write(&file, "hi").unwrap();

        let revisions = Arc::new(Mutex::new(Vec::new()));
        let rev_clone = revisions.clone();
        let store = LocalAccessStore::new(Duration::from_secs(5), move |snap| {
            rev_clone.lock().unwrap().push(snap.revision);
        });

        allow_folder_via_answer(&store, "p1", &sub);
        let parent_access = allow_folder_via_answer(&store, "p1", dir.path());

        assert_eq!(store.snapshot().folders.len(), 1);
        assert!(matches!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::Ok { .. }
        ));

        store.take_back(&parent_access.id).unwrap();
        assert!(store.snapshot().folders.is_empty());
        assert!(matches!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::NeedsAccess { .. }
        ));
        assert!(store.take_back(&parent_access.id).is_err());
        assert_eq!(*revisions.lock().unwrap(), vec![1, 2, 3]);
    }

    #[test]
    fn containment_and_truncation_through_store() {
        let allowed = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let secret = outside.path().join("secret.txt");
        std::fs::write(&secret, "top secret").unwrap();

        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", allowed.path());

        // .. path traversal is refused.
        let traversal = format!("{}/../secret.txt", allowed.path().to_string_lossy());
        assert_eq!(
            store.read_file("p1", "main", &traversal, None, None, None),
            LocalOpResponse::Error {
                message: "error: path traversal (..) is not allowed".into()
            }
        );

        // Symlink inside allowed pointing outside is refused (not needs_access),
        // while a symlink to a file inside the same folder is read.
        #[cfg(unix)]
        {
            let escape_link = allowed.path().join("escape.txt");
            std::os::unix::fs::symlink(&secret, &escape_link).unwrap();
            assert_eq!(
                store.read_file(
                    "p1",
                    "main",
                    &escape_link.to_string_lossy(),
                    None,
                    None,
                    None
                ),
                LocalOpResponse::Error {
                    message: "error: refused to follow symlink".into()
                }
            );

            let escape_dir = allowed.path().join("escape_dir");
            std::os::unix::fs::symlink(outside.path(), &escape_dir).unwrap();
            assert_eq!(
                store.search_files(
                    "p1",
                    "main",
                    &escape_dir.to_string_lossy(),
                    "secret",
                    None,
                    None
                ),
                LocalOpResponse::Error {
                    message: "error: refused to follow symlink".into()
                }
            );

            let inside_target = allowed.path().join("inside.txt");
            std::fs::write(&inside_target, "safe inside").unwrap();
            let inside_link = allowed.path().join("inside_link.txt");
            std::os::unix::fs::symlink("inside.txt", &inside_link).unwrap();
            match store.read_file(
                "p1",
                "main",
                &inside_link.to_string_lossy(),
                None,
                None,
                None,
            ) {
                LocalOpResponse::Ok { text, .. } => assert!(text.contains("safe inside")),
                other => panic!("expected Ok for internal symlink, got {other:?}"),
            }
        }

        // First line > 32 KiB is returned cut with [line cut at 32 KiB] and offset=2.
        let long_file = allowed.path().join("long.txt");
        let long_line = "a".repeat(40 * 1024);
        std::fs::write(&long_file, format!("{long_line}\nsecond\n")).unwrap();
        match store.read_file(
            "p1",
            "main",
            &long_file.to_string_lossy(),
            Some(1),
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.len() <= 32 * 1024);
                assert!(text.contains("[line cut at 32 KiB]"));
                assert!(text.contains("[truncated; use offset=2 to continue]"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Truncated directory listing stays within 32 KiB.
        let big_dir = allowed.path().join("big_dir");
        std::fs::create_dir(&big_dir).unwrap();
        for i in 0..250 {
            let name = format!("file_{i:03}_{}.txt", "x".repeat(160));
            std::fs::write(big_dir.join(name), "").unwrap();
        }
        match store.read_file(
            "p1",
            "main",
            &big_dir.to_string_lossy(),
            None,
            Some(250),
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.len() <= 32 * 1024);
                assert!(text.contains("[truncated; use offset="));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        // Unreadable search root is an error, not "No matches.".
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let locked = allowed.path().join("locked");
            std::fs::create_dir(&locked).unwrap();
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
            let res = store.search_files("p1", "main", &locked.to_string_lossy(), "q", None, None);
            std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
            assert!(matches!(
                res,
                LocalOpResponse::OsPermissionDenied { .. } | LocalOpResponse::Error { .. }
            ));
        }
    }

    #[test]
    fn read_file_supports_line_paging_dirs_images_and_rejects_binaries() {
        let dir = tempdir().unwrap();
        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());

        let txt = dir.path().join("lines.txt");
        std::fs::write(&txt, "alpha\nbeta\ngamma\n").unwrap();
        match store.read_file("p1", "main", &txt.to_string_lossy(), Some(2), Some(2), None) {
            LocalOpResponse::Ok { text, images } => {
                assert!(images.is_none());
                assert!(text.contains("2\tbeta"));
                assert!(text.contains("3\tgamma"));
                assert!(!text.contains("1\talpha"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        match store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("[file] \"lines.txt\""));
                assert!(text.contains("[dir] \"sub\""));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        let png_path = dir.path().join("dot.png");
        let img = image::RgbaImage::new(1, 1);
        img.save(&png_path).unwrap();
        match store.read_file("p1", "main", &png_path.to_string_lossy(), None, None, None) {
            LocalOpResponse::Ok { images, .. } => {
                let imgs = images.expect("expected image data url");
                assert_eq!(imgs.len(), 1);
                assert!(imgs[0].starts_with("data:image/png;base64,"));
            }
            other => panic!("expected Ok image, got {other:?}"),
        }
        assert!(matches!(
            store.read_file(
                "p1",
                "main",
                &png_path.to_string_lossy(),
                Some(1),
                None,
                None
            ),
            LocalOpResponse::Error { .. }
        ));

        let bin = dir.path().join("blob.bin");
        std::fs::write(&bin, [0xff, 0xfe, 0x00, 0x01]).unwrap();
        assert_eq!(
            store.read_file("p1", "main", &bin.to_string_lossy(), None, None, None),
            LocalOpResponse::Error {
                message: "error: unsupported file type".into()
            }
        );
    }

    #[test]
    fn search_files_supports_literal_regex_skips_ignored_dirs_and_reports_no_matches() {
        let dir = tempdir().unwrap();
        std::fs::create_dir(dir.path().join("node_modules")).unwrap();
        std::fs::write(dir.path().join("node_modules").join("config"), "needle").unwrap();
        std::fs::write(dir.path().join("hello.txt"), "first\nneedle here\n").unwrap();

        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());

        match store.search_files(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            "needle",
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("L\t\"hello.txt\"\t2\tneedle here"));
                assert!(!text.contains("node_modules"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }

        assert_eq!(
            store.search_files(
                "p1",
                "main",
                &dir.path().to_string_lossy(),
                "[",
                Some(true),
                None,
            ),
            LocalOpResponse::Error {
                message: "error: invalid regex".into()
            }
        );

        match store.search_files(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            "absent_xyz",
            None,
            None,
        ) {
            LocalOpResponse::Ok { text, .. } => assert_eq!(text, "No matches."),
            other => panic!("expected Ok, got {other:?}"),
        }
    }

    fn search_text(store: &LocalAccessStore, path: &Path, query: &str) -> String {
        match store.search_files("p1", "main", &path.to_string_lossy(), query, None, None) {
            LocalOpResponse::Ok { text, .. } => text,
            other => panic!("expected Ok, got {other:?}"),
        }
    }

    #[test]
    fn search_files_enters_a_hidden_folder_only_when_it_is_the_path() {
        let dir = tempdir().unwrap();
        let cache = dir.path().join(".cache");
        std::fs::create_dir(&cache).unwrap();
        std::fs::write(cache.join("receipt.txt"), "needle").unwrap();
        std::fs::write(dir.path().join(".env"), "needle").unwrap();
        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());

        assert_eq!(
            search_text(&store, dir.path(), "needle"),
            "L\t\".env\"\t1\tneedle"
        );
        assert_eq!(
            search_text(&store, dir.path(), "receipt"),
            "No matches. Hidden folders were left out; search one by giving it as path."
        );
        assert_eq!(search_text(&store, &cache, "receipt"), "F\t\"receipt.txt\"");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn search_files_leaves_out_a_folder_finder_hides() {
        let dir = tempdir().unwrap();
        let library = dir.path().join("Library");
        std::fs::create_dir(&library).unwrap();
        std::fs::write(library.join("receipt.txt"), "").unwrap();
        let flagged = std::process::Command::new("chflags")
            .arg("hidden")
            .arg(&library)
            .status()
            .unwrap();
        assert!(flagged.success());
        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());

        assert_eq!(
            search_text(&store, dir.path(), "receipt"),
            "No matches. Hidden folders were left out; search one by giving it as path."
        );
        assert_eq!(
            search_text(&store, &library, "receipt"),
            "F\t\"receipt.txt\""
        );
    }

    #[test]
    fn search_files_visits_near_folders_before_deep_ones() {
        let dir = tempdir().unwrap();
        for file in ["a/b/deep.txt", "z/second.txt", "z/first.txt"] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        let store = store(Duration::from_secs(5));
        allow_folder_via_answer(&store, "p1", dir.path());

        assert_eq!(
            search_text(&store, dir.path(), ".txt"),
            "F\t\"z/first.txt\"\nF\t\"z/second.txt\"\nF\t\"a/b/deep.txt\""
        );
    }

    #[test]
    fn error_message_carries_single_error_prefix() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("does_not_exist.txt");
        let store = store(Duration::from_secs(5));
        match store.read_file("p1", "main", &missing.to_string_lossy(), None, None, None) {
            LocalOpResponse::Error { message } => {
                assert!(message.starts_with("error: "));
                assert!(!message.starts_with("error: error: "));
            }
            other => panic!("expected Error, got {other:?}"),
        }
        assert_eq!(
            store.read_file("p1", "main", "", None, None, None),
            LocalOpResponse::Error {
                message: "error: path must not be empty".into()
            }
        );
    }

    #[test]
    fn blocked_waiter_wakes_on_every_outcome_path() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        type TriggerFn = Box<dyn Fn(&LocalAccessStore, &str)>;
        let cases: Vec<(&str, TriggerFn, LocalAccessOutcome)> = vec![
            (
                "allow",
                Box::new(|s, id| s.answer(id, "ask", Answer::Allow, None).unwrap()),
                LocalAccessOutcome::Allowed,
            ),
            (
                "deny",
                Box::new(|s, id| {
                    s.answer(id, "ask", Answer::Deny, Some("no".into()))
                        .unwrap()
                }),
                LocalAccessOutcome::Denied {
                    note: Some("no".into()),
                },
            ),
            (
                "cancel",
                Box::new(|s, id| s.cancel(id)),
                LocalAccessOutcome::Stopped,
            ),
            (
                "window_closed",
                Box::new(|s, _id| s.window_closed("ask")),
                LocalAccessOutcome::Stopped,
            ),
            (
                "clear_preset",
                Box::new(|s, _id| s.clear_preset("p1")),
                LocalAccessOutcome::Denied { note: None },
            ),
            (
                "take_back_all",
                Box::new(|s, _id| s.take_back_all()),
                LocalAccessOutcome::Denied { note: None },
            ),
        ];

        for (name, trigger, expected) in cases {
            let store = Arc::new(store(Duration::from_secs(5)));
            let req = require_needs_access(store.read_file(
                "p1",
                "main",
                &file.to_string_lossy(),
                None,
                None,
                None,
            ));

            let wait_store = store.clone();
            let req_id = req.id.clone();
            let waiter = thread::spawn(move || wait_store.wait(&req_id));

            thread::sleep(Duration::from_millis(50));
            let started = Instant::now();
            trigger(&store, &req.id);
            let outcome = waiter.join().unwrap();
            let elapsed = started.elapsed();

            assert_eq!(outcome, expected, "{name}");
            assert!(
                elapsed < Duration::from_secs(1),
                "{name} waited {elapsed:?} instead of waking immediately"
            );
        }
    }

    #[test]
    fn expired_pending_entries_are_pruned_on_new_request() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "hello").unwrap();

        let store = store(Duration::from_millis(40));
        let old_req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));

        // Past deadline (40ms) but before until + limit (80ms): new request does not prune it.
        thread::sleep(Duration::from_millis(55));
        let _mid_req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(store.wait(&old_req.id), LocalAccessOutcome::Expired);

        // Past until + limit (80ms): new request prunes the abandoned entry.
        let abandoned_req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        thread::sleep(Duration::from_millis(95));
        let _late_req = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(store.wait(&abandoned_req.id), LocalAccessOutcome::Stopped);
    }

    #[cfg(unix)]
    #[test]
    fn special_files_are_refused_in_read_and_skipped_in_search() {
        let dir = tempdir().unwrap();
        let fifo = dir.path().join("pipe");
        let status = std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap();
        assert!(status.success());
        std::fs::write(dir.path().join("ok.txt"), "needle\n").unwrap();

        let store = Arc::new(store(Duration::from_secs(5)));
        allow_folder_via_answer(&store, "p1", dir.path());

        let (tx, rx) = std::sync::mpsc::channel();
        let s = store.clone();
        let fifo_str = fifo.to_string_lossy().into_owned();
        thread::spawn(move || {
            let _ = tx.send(s.read_file("p1", "main", &fifo_str, None, None, None));
        });
        let read_res = rx
            .recv_timeout(Duration::from_millis(500))
            .expect("read_file blocked on FIFO instead of refusing unsupported file type");
        assert_eq!(
            read_res,
            LocalOpResponse::Error {
                message: "error: unsupported file type".into()
            }
        );

        let (tx, rx) = std::sync::mpsc::channel();
        let s = store.clone();
        let dir_str = dir.path().to_string_lossy().into_owned();
        thread::spawn(move || {
            let _ = tx.send(s.search_files("p1", "main", &dir_str, "needle", None, None));
        });
        let search_res = rx
            .recv_timeout(Duration::from_millis(500))
            .expect("search_files blocked on FIFO instead of skipping it");
        match search_res {
            LocalOpResponse::Ok { text, .. } => {
                assert!(text.contains("L\t\"ok.txt\"\t1\tneedle"));
                assert!(!text.contains("pipe"));
            }
            other => panic!("expected Ok, got {other:?}"),
        }
    }

    fn take_tokens<P: AsRef<Path>>(
        store: &LocalAccessStore,
        window: &str,
        preset_id: &str,
        paths: &[P],
    ) -> Vec<DroppedItemDto> {
        store.record_window_drop(
            window,
            paths.iter().map(|p| p.as_ref().to_path_buf()).collect(),
        );
        store.take_window_dropped(window, preset_id)
    }

    #[test]
    fn a_taken_token_activates_once_from_the_window_that_took_it() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();
        let canonical = std::fs::canonicalize(&file).unwrap();
        let store = store(Duration::from_secs(5));

        let items = take_tokens(&store, "pet-a", "p1", std::slice::from_ref(&file));
        assert_eq!(items.len(), 1);
        let token = items[0].token.clone();
        assert_eq!(items[0].name, "notes.md");
        assert_eq!(items[0].kind, AccessKind::File);
        assert_eq!(items[0].display_path, display_path(&canonical));

        assert_eq!(
            store.activate_dropped("pet-b", "p1", std::slice::from_ref(&token)),
            ActivateOutcome::Unknown {
                tokens: vec![token.clone()]
            }
        );
        assert!(store.snapshot().folders.is_empty());

        assert_eq!(
            store.activate_dropped("pet-a", "p1", std::slice::from_ref(&token)),
            ActivateOutcome::Attached {
                files: vec![AttachedFile {
                    kind: AccessKind::File,
                    path: display_path(&canonical),
                }],
            }
        );
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, AccessKind::File);
        assert_eq!(rows[0].access, AccessLevel::ReadDropped);
        assert_eq!(rows[0].display_path, display_path(&canonical));

        assert_eq!(
            store.activate_dropped("pet-a", "p1", std::slice::from_ref(&token)),
            ActivateOutcome::Unknown {
                tokens: vec![token]
            }
        );
    }

    #[test]
    fn an_unknown_or_repeated_token_changes_nothing_and_is_reported() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();
        let store = store(Duration::from_secs(5));
        let token = take_tokens(&store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();

        assert_eq!(
            store.activate_dropped("main", "p2", std::slice::from_ref(&token)),
            ActivateOutcome::Unknown {
                tokens: vec![token.clone()]
            }
        );
        assert!(store.snapshot().folders.is_empty());

        assert_eq!(
            store.activate_dropped("main", "p1", &[token.clone(), "drop-999".into()]),
            ActivateOutcome::Unknown {
                tokens: vec!["drop-999".into()]
            }
        );
        assert!(store.snapshot().folders.is_empty());

        assert_eq!(
            store.activate_dropped("main", "p1", &[token.clone(), token.clone()]),
            ActivateOutcome::Unknown {
                tokens: vec![token.clone()]
            }
        );
        assert!(store.snapshot().folders.is_empty());

        assert!(matches!(
            store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));
        assert_eq!(store.snapshot().folders.len(), 1);
    }

    #[test]
    fn a_dropped_file_reads_only_that_file_and_never_a_search_or_its_folder() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));
        let token = take_tokens(&store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert!(matches!(
            store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));

        match store.read_file("p1", "main", &file.to_string_lossy(), None, None, None) {
            LocalOpResponse::Ok { text, .. } => assert_eq!(text, "1\thello"),
            other => panic!("expected Ok, got {other:?}"),
        }

        let parent = require_needs_access(store.read_file(
            "p1",
            "main",
            &canonical_dir.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(parent.folder_path, display_path(&canonical_dir));

        let search = require_needs_access(store.search_files(
            "p1",
            "main",
            &file.to_string_lossy(),
            "hello",
            None,
            None,
        ));
        assert_eq!(search.folder_path, display_path(&canonical_dir));
    }

    #[test]
    fn a_file_row_refuses_a_read_once_the_entry_becomes_a_directory_or_a_link() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("doc.txt");
        std::fs::write(&file, "hello").unwrap();
        let store = store(Duration::from_secs(5));
        let token = take_tokens(&store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert!(matches!(
            store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));

        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        assert_eq!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::Error {
                message: "error: unsupported file type".into()
            }
        );

        #[cfg(unix)]
        {
            std::fs::remove_dir(&file).unwrap();
            let target = dir.path().join("other.txt");
            std::fs::write(&target, "other").unwrap();
            std::os::unix::fs::symlink(&target, &file).unwrap();
            assert_eq!(
                store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
                LocalOpResponse::Error {
                    message: "error: refused to follow symlink".into()
                }
            );
        }
    }

    #[test]
    fn a_dropped_folder_reads_under_it_until_an_ask_granted_parent_replaces_it() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("docs");
        std::fs::create_dir(&sub).unwrap();
        let note = sub.join("note.txt");
        std::fs::write(&note, "hi").unwrap();
        let sibling = dir.path().join("other.txt");
        std::fs::write(&sibling, "other").unwrap();
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let canonical_sub = std::fs::canonicalize(&sub).unwrap();
        let store = store(Duration::from_secs(5));

        let items = take_tokens(&store, "main", "p1", std::slice::from_ref(&sub));
        assert_eq!(items[0].kind, AccessKind::Folder);
        assert_eq!(items[0].name, "docs");
        let token = items[0].token.clone();
        assert_eq!(
            store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached {
                files: vec![AttachedFile {
                    kind: AccessKind::Folder,
                    path: display_path(&canonical_sub),
                }],
            }
        );
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, AccessKind::Folder);
        assert_eq!(rows[0].access, AccessLevel::ReadDropped);
        assert!(matches!(
            store.read_file("p1", "main", &note.to_string_lossy(), None, None, None),
            LocalOpResponse::Ok { .. }
        ));

        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &sibling.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.folder_path, display_path(&canonical_dir));
        store.answer(&req.id, "ask", Answer::Allow, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);

        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, AccessKind::Folder);
        assert_eq!(rows[0].access, AccessLevel::Read);
        assert!(matches!(
            store.read_file("p1", "main", &note.to_string_lossy(), None, None, None),
            LocalOpResponse::Ok { .. }
        ));

        store.take_back(&rows[0].id).unwrap();
        assert!(store.snapshot().folders.is_empty());
        assert!(matches!(
            store.read_file("p1", "main", &note.to_string_lossy(), None, None, None),
            LocalOpResponse::NeedsAccess { .. }
        ));
    }

    #[test]
    fn a_drop_covered_by_an_existing_row_adds_no_row_but_is_attached() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();
        let canonical = std::fs::canonicalize(&file).unwrap();
        let attached = AttachedFile {
            kind: AccessKind::File,
            path: display_path(&canonical),
        };

        let folder_store = store(Duration::from_secs(5));
        allow_folder_via_answer(&folder_store, "p1", dir.path());
        let token = take_tokens(&folder_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert_eq!(
            folder_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached {
                files: vec![attached.clone()]
            }
        );
        assert_eq!(folder_store.snapshot().folders.len(), 1);

        let file_store = store(Duration::from_secs(5));
        let token = take_tokens(&file_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert!(matches!(
            file_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));
        assert_eq!(file_store.snapshot().folders.len(), 1);
        let token = take_tokens(&file_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert_eq!(
            file_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached {
                files: vec![attached]
            }
        );
        assert_eq!(file_store.snapshot().folders.len(), 1);
    }

    #[test]
    fn two_drops_before_one_take_are_both_returned() {
        let dir = tempdir().unwrap();
        let first = dir.path().join("first.txt");
        let second = dir.path().join("second.txt");
        std::fs::write(&first, "one").unwrap();
        std::fs::write(&second, "two").unwrap();
        let store = store(Duration::from_secs(5));
        store.record_window_drop("main", vec![first.clone()]);
        store.record_window_drop("main", vec![second.clone()]);

        let items = store.take_window_dropped("main", "p1");
        let names: Vec<&str> = items.iter().map(|item| item.name.as_str()).collect();
        assert_eq!(names, vec!["first.txt", "second.txt"]);

        let tokens: Vec<String> = items.into_iter().map(|item| item.token).collect();
        assert!(matches!(
            store.activate_dropped("main", "p1", &tokens),
            ActivateOutcome::Attached { files } if files.len() == 2
        ));
        assert_eq!(store.snapshot().folders.len(), 2);
        for path in [first, second] {
            assert!(matches!(
                store.read_file("p1", "main", &path.to_string_lossy(), None, None, None),
                LocalOpResponse::Ok { .. }
            ));
        }
    }

    #[test]
    fn discard_close_take_back_all_and_clear_preset_orphan_tokens() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();

        let discard_store = store(Duration::from_secs(5));
        let token = take_tokens(&discard_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        discard_store.discard_dropped("main", std::slice::from_ref(&token));
        assert_eq!(
            discard_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Unknown {
                tokens: vec!["drop-1".into()]
            }
        );

        let closed_store = store(Duration::from_secs(5));
        closed_store.record_window_drop("pet-z", vec![file.clone()]);
        closed_store.window_closed("pet-z");
        assert!(closed_store.take_window_dropped("pet-z", "p1").is_empty());
        let token = take_tokens(&closed_store, "pet-z", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        closed_store.window_closed("pet-z");
        assert!(matches!(
            closed_store.activate_dropped("pet-z", "p1", &[token]),
            ActivateOutcome::Unknown { .. }
        ));

        let cleared_store = store(Duration::from_secs(5));
        let token = take_tokens(&cleared_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        cleared_store.take_back_all();
        assert!(matches!(
            cleared_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Unknown { .. }
        ));

        let fresh_store = store(Duration::from_secs(5));
        let token = take_tokens(&fresh_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        fresh_store.clear_preset("p1");
        assert!(matches!(
            fresh_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Unknown { .. }
        ));
    }

    fn allow_write(store: &LocalAccessStore, preset_id: &str, target: &Path) -> LocalAccessRequest {
        let req = require_needs_access(store.write_file(
            preset_id,
            "main",
            &target.to_string_lossy(),
            "",
            None,
        ));
        store.answer(&req.id, "ask", Answer::Allow, None).unwrap();
        assert_eq!(store.wait(&req.id), LocalAccessOutcome::Allowed);
        req
    }

    #[test]
    fn a_write_to_a_directory_or_an_edit_of_a_missing_file_records_no_request() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let missing = dir.path().join("missing.txt");
        let store = store(Duration::from_secs(5));

        assert_eq!(
            store.write_file("p1", "main", &sub.to_string_lossy(), "x", None),
            LocalOpResponse::Error {
                message: "error: not a regular file".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &missing.to_string_lossy(), "a", "b", None),
            LocalOpResponse::Error {
                message: "error: file does not exist".into()
            }
        );

        // Neither refused call raised an Ask, so the session is still on its first request.
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.id, "r1");
    }

    #[test]
    fn an_ungranted_write_asks_for_the_targets_parent_folder() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("new.txt");
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let req = require_needs_access(store.write_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            "hello",
            Some("write the notes"),
        ));
        assert_eq!(req.kind, "folder_write");
        assert_eq!(req.folder_path, canonical_dir.to_string_lossy());
        assert_eq!(
            req.target_path,
            canonical_dir.join("new.txt").to_string_lossy()
        );
        assert_eq!(req.why.as_deref(), Some("write the notes"));
    }

    #[test]
    fn a_read_grant_or_a_dropped_file_never_authorizes_a_write() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.md");
        std::fs::write(&file, "hello").unwrap();

        let read_store = store(Duration::from_secs(5));
        allow_folder_via_answer(&read_store, "p1", dir.path());
        let req = require_needs_access(read_store.write_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            "overwrite",
            None,
        ));
        assert_eq!(req.kind, "folder_write");

        let drop_store = store(Duration::from_secs(5));
        let token = take_tokens(&drop_store, "main", "p1", std::slice::from_ref(&file))[0]
            .token
            .clone();
        assert!(matches!(
            drop_store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));
        let req = require_needs_access(drop_store.write_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            "overwrite",
            None,
        ));
        assert_eq!(req.kind, "folder_write");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "hello");
    }

    #[test]
    fn a_write_under_missing_folders_asks_for_its_own_folder_and_creates_it_after_allow() {
        let dir = tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let target = root.join("docs").join("notes").join("plan.md");
        let store = store(Duration::from_secs(5));
        let write =
            |text: &str| store.write_file("p1", "main", &target.to_string_lossy(), text, None);

        let denied = require_needs_access(write("x"));
        assert_eq!(denied.folder_path, display_path(target.parent().unwrap()));
        assert_eq!(denied.target_path, display_path(&target));
        store.answer(&denied.id, "ask", Answer::Deny, None).unwrap();
        assert!(!root.join("docs").exists());

        allow_write(&store, "p1", &target);
        assert!(!root.join("docs").exists());
        assert_eq!(
            write("hello"),
            LocalOpResponse::Ok {
                text: format!("wrote 5 bytes to {}", display_path(&target)),
                images: None,
            }
        );
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "hello");
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].display_path, display_path(target.parent().unwrap()));
        // The access covers the new folder only, not the folder it was made in.
        require_needs_access(store.write_file(
            "p1",
            "main",
            &root.join("other.md").to_string_lossy(),
            "x",
            None,
        ));
    }

    #[test]
    fn a_path_under_the_home_folder_asks_with_its_full_path() {
        let home = std::fs::canonicalize(std::env::home_dir().unwrap()).unwrap();
        let store = store(Duration::from_secs(5));

        let list = require_needs_access(store.read_file("p1", "main", "~", None, None, None));
        assert_eq!(list.folder_path, display_path(&home));
        // The write names a folder that does not exist, so nothing in the home folder is touched.
        let write = require_needs_access(store.write_file(
            "p1",
            "main",
            "~/yui-test-absent/a.txt",
            "x",
            None,
        ));
        let folder = home.join("yui-test-absent");
        assert_eq!(write.folder_path, display_path(&folder));
        assert_eq!(write.target_path, display_path(&folder.join("a.txt")));
        assert_eq!(
            store.read_file("p1", "main", "~root/a.txt", None, None, None),
            LocalOpResponse::Error {
                message: "error: path must be absolute".into()
            }
        );
    }

    #[test]
    fn a_write_below_a_read_and_edit_folder_creates_missing_folders_without_asking() {
        let dir = tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &root.join("top.txt"));

        let target = root.join("a").join("b").join("c.txt");
        assert_eq!(
            store.write_file("p1", "main", &target.to_string_lossy(), "deep", None),
            LocalOpResponse::Ok {
                text: format!("wrote 4 bytes to {}", display_path(&target)),
                images: None,
            }
        );
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "deep");
    }

    #[test]
    fn a_write_through_a_file_or_an_edit_under_a_missing_folder_records_no_request() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("file.txt");
        std::fs::write(&file, "x").unwrap();
        let store = store(Duration::from_secs(5));

        for under_file in [file.join("a.txt"), file.join("sub").join("a.txt")] {
            assert_eq!(
                store.write_file("p1", "main", &under_file.to_string_lossy(), "x", None),
                LocalOpResponse::Error {
                    message: "error: parent is not a directory".into()
                }
            );
        }
        let absent = dir.path().join("absent").join("a.txt");
        assert_eq!(
            store.edit_file("p1", "main", &absent.to_string_lossy(), "a", "b", None),
            LocalOpResponse::Error {
                message: "error: file does not exist".into()
            }
        );
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.id, "r1");
    }

    #[cfg(unix)]
    #[test]
    fn a_write_never_creates_folders_through_a_symlink() {
        let dir = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let outside = std::fs::canonicalize(outside.path()).unwrap();
        let store = store(Duration::from_secs(5));

        // A link whose target is missing is refused before any request.
        std::os::unix::fs::symlink(outside.join("gone"), root.join("link")).unwrap();
        assert_eq!(
            store.write_file(
                "p1",
                "main",
                &root.join("link").join("a.txt").to_string_lossy(),
                "x",
                None,
            ),
            LocalOpResponse::Error {
                message: "error: parent is not a directory".into()
            }
        );

        // A link put in place of the folder after Allow does not carry the access outside.
        let target = root.join("new").join("sub").join("a.txt");
        allow_write(&store, "p1", &target);
        std::os::unix::fs::symlink(&outside, root.join("new")).unwrap();
        let req = require_needs_access(store.write_file(
            "p1",
            "main",
            &target.to_string_lossy(),
            "x",
            None,
        ));
        assert_eq!(req.folder_path, display_path(&outside.join("sub")));
        assert!(!outside.join("sub").exists());
    }

    #[test]
    fn allowing_a_write_grant_writes_the_file_and_records_read_write() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("notes.txt");
        let canonical_file = std::fs::canonicalize(dir.path()).unwrap().join("notes.txt");
        let store = store(Duration::from_secs(5));

        allow_write(&store, "p1", &file);
        assert_eq!(
            store.write_file("p1", "main", &file.to_string_lossy(), "hello", None),
            LocalOpResponse::Ok {
                text: format!("wrote 5 bytes to {}", display_path(&canonical_file)),
                images: None,
            }
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "hello");
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, AccessKind::Folder);
        assert_eq!(rows[0].access, AccessLevel::ReadWrite);
        assert_eq!(
            rows[0].display_path,
            display_path(&std::fs::canonicalize(dir.path()).unwrap())
        );
    }

    #[test]
    fn a_read_approval_leaves_a_pending_write_pending() {
        let dir = tempdir().unwrap();
        let write_target = dir.path().join("new.txt");
        let read_target = dir.path().join("old.txt");
        std::fs::write(&read_target, "old").unwrap();
        let store = store(Duration::from_secs(5));

        let write_req = require_needs_access(store.write_file(
            "p1",
            "main",
            &write_target.to_string_lossy(),
            "x",
            None,
        ));
        let read_req = require_needs_access(store.read_file(
            "p1",
            "main",
            &read_target.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(write_req.folder_path, read_req.folder_path);

        store
            .answer(&read_req.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.wait(&read_req.id), LocalAccessOutcome::Allowed);

        // A read approval released no write, so the pending write is still answerable.
        store
            .answer(&write_req.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.wait(&write_req.id), LocalAccessOutcome::Allowed);
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].access, AccessLevel::ReadWrite);
    }

    #[test]
    fn a_write_grant_on_a_parent_supersedes_dropped_and_read_child_rows() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("docs");
        std::fs::create_dir(&sub).unwrap();
        let dropped = dir.path().join("top.txt");
        std::fs::write(&dropped, "top").unwrap();
        let new_file = dir.path().join("new.txt");
        let canonical_dir = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let token = take_tokens(&store, "main", "p1", std::slice::from_ref(&dropped))[0]
            .token
            .clone();
        assert!(matches!(
            store.activate_dropped("main", "p1", &[token]),
            ActivateOutcome::Attached { .. }
        ));
        allow_folder_via_answer(&store, "p1", &sub);
        assert_eq!(store.snapshot().folders.len(), 2);

        allow_write(&store, "p1", &new_file);
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].display_path, display_path(&canonical_dir));
        assert_eq!(rows[0].kind, AccessKind::Folder);
        assert_eq!(rows[0].access, AccessLevel::ReadWrite);

        store.take_back(&rows[0].id).unwrap();
        assert!(store.snapshot().folders.is_empty());
        assert_eq!(
            require_needs_access(store.write_file(
                "p1",
                "main",
                &new_file.to_string_lossy(),
                "x",
                None,
            ))
            .kind,
            "folder_write"
        );
    }

    #[test]
    fn a_read_grant_on_a_parent_keeps_a_child_read_write_row() {
        let dir = tempdir().unwrap();
        let sub = dir.path().join("docs");
        std::fs::create_dir(&sub).unwrap();
        let child_file = sub.join("one.txt");
        let canonical_child = std::fs::canonicalize(&sub).unwrap().join("one.txt");
        let store = store(Duration::from_secs(5));

        allow_write(&store, "p1", &child_file);
        allow_folder_via_answer(&store, "p1", dir.path());

        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 2);
        let child = rows
            .iter()
            .find(|row| row.access == AccessLevel::ReadWrite)
            .expect("expected the child Read & edit row");
        assert_eq!(
            child.display_path,
            display_path(&std::fs::canonicalize(&sub).unwrap())
        );
        let parent = rows
            .iter()
            .find(|row| row.access == AccessLevel::Read)
            .expect("expected the parent Read row");

        store.take_back(&parent.id).unwrap();
        let rows = store.snapshot().folders;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].access, AccessLevel::ReadWrite);
        assert_eq!(
            store.write_file("p1", "main", &child_file.to_string_lossy(), "ok", None),
            LocalOpResponse::Ok {
                text: format!("wrote 2 bytes to {}", display_path(&canonical_child)),
                images: None,
            }
        );
    }

    #[test]
    fn edit_replaces_one_exact_match_and_reports_its_refusals() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "one two one").unwrap();
        let canonical_file = std::fs::canonicalize(&file).unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &file);
        let path = file.to_string_lossy().into_owned();

        assert_eq!(
            store.edit_file("p1", "main", &path, "", "x", None),
            LocalOpResponse::Error {
                message: "error: old_string must not be empty".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &path, &"a".repeat(32 * 1024), "b", None),
            LocalOpResponse::Error {
                message: "error: edit strings are larger than 32 KiB".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &path, "absent", "x", None),
            LocalOpResponse::Error {
                message: "error: old_string not found".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &path, "one", "x", None),
            LocalOpResponse::Error {
                message: "error: old_string matched 2 times; provide more context".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &path, "two", "2", None),
            LocalOpResponse::Ok {
                text: format!("edited {}", display_path(&canonical_file)),
                images: None,
            }
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one 2 one");
    }

    #[test]
    fn edit_refuses_a_source_file_over_one_mib() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("big.txt");
        std::fs::write(&file, "a".repeat(1024 * 1024 + 1)).unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &file);

        assert_eq!(
            store.edit_file("p1", "main", &file.to_string_lossy(), "a", "b", None),
            LocalOpResponse::Error {
                message: "error: file is larger than 1 MiB".into()
            }
        );
        assert_eq!(
            std::fs::read_to_string(&file).unwrap().len(),
            1024 * 1024 + 1
        );
    }

    #[test]
    fn write_and_edit_refuse_a_directory_or_read_only_target() {
        let dir = tempdir().unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &dir.path().join("grant.txt"));

        let sub = dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        assert_eq!(
            store.write_file("p1", "main", &sub.to_string_lossy(), "x", None),
            LocalOpResponse::Error {
                message: "error: not a regular file".into()
            }
        );
        assert_eq!(
            store.edit_file("p1", "main", &sub.to_string_lossy(), "x", "y", None),
            LocalOpResponse::Error {
                message: "error: not a regular file".into()
            }
        );

        let locked = dir.path().join("locked.txt");
        std::fs::write(&locked, "keep").unwrap();
        let mut permissions = std::fs::metadata(&locked).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&locked, permissions).unwrap();
        assert_eq!(
            store.write_file("p1", "main", &locked.to_string_lossy(), "overwritten", None),
            LocalOpResponse::Error {
                message: "error: file is read-only".into()
            }
        );
        assert_eq!(
            store.edit_file(
                "p1",
                "main",
                &locked.to_string_lossy(),
                "keep",
                "changed",
                None
            ),
            LocalOpResponse::Error {
                message: "error: file is read-only".into()
            }
        );
        assert_eq!(std::fs::read_to_string(&locked).unwrap(), "keep");
    }

    #[cfg(unix)]
    #[test]
    fn write_into_a_read_only_folder_answers_permission_denied() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempdir().unwrap();
        let folder = std::fs::canonicalize(dir.path()).unwrap();
        let mode = std::fs::metadata(&folder).unwrap().permissions().mode();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &folder.join("grant.txt"));
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o555)).unwrap();
        let target = folder.join("new.txt");

        let response = store.write_file("p1", "main", &target.to_string_lossy(), "x", None);
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(mode)).unwrap();

        assert_eq!(
            response,
            LocalOpResponse::Error {
                message: format!("error: permission denied: {}", target.display())
            }
        );
    }

    #[cfg(unix)]
    #[test]
    fn write_and_edit_refuse_a_symlink_target() {
        use std::os::unix::fs::symlink;

        let dir = tempdir().unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &dir.path().join("grant.txt"));

        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, "keep").unwrap();
        let link = dir.path().join("link.txt");
        symlink(&secret, &link).unwrap();
        assert_eq!(
            store.write_file("p1", "main", &link.to_string_lossy(), "overwritten", None),
            LocalOpResponse::Error {
                message: "error: refused to follow symlink".into()
            }
        );
        assert_eq!(
            store.edit_file(
                "p1",
                "main",
                &link.to_string_lossy(),
                "keep",
                "changed",
                None
            ),
            LocalOpResponse::Error {
                message: "error: refused to follow symlink".into()
            }
        );
        assert_eq!(std::fs::read_to_string(&secret).unwrap(), "keep");
    }

    #[cfg(unix)]
    #[test]
    fn a_write_over_an_existing_file_keeps_its_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempdir().unwrap();
        let file = dir.path().join("kept.txt");
        std::fs::write(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &file);

        assert!(matches!(
            store.write_file("p1", "main", &file.to_string_lossy(), "new", None),
            LocalOpResponse::Ok { .. }
        ));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        let mode = std::fs::metadata(&file).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o640);
    }

    #[test]
    fn a_refused_edit_keeps_the_file_and_leaves_no_temporary_entry() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "one two").unwrap();
        let store = store(Duration::from_secs(5));
        allow_write(&store, "p1", &file);

        assert!(matches!(
            store.edit_file("p1", "main", &file.to_string_lossy(), "absent", "x", None),
            LocalOpResponse::Error { .. }
        ));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "one two");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);

        assert!(matches!(
            store.edit_file("p1", "main", &file.to_string_lossy(), "two", "2", None),
            LocalOpResponse::Ok { .. }
        ));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn an_oversized_write_or_edit_records_no_request() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("big.txt");
        std::fs::write(&file, "one").unwrap();
        let store = store(Duration::from_secs(5));

        assert_eq!(
            store.write_file(
                "p1",
                "main",
                &file.to_string_lossy(),
                &"a".repeat(32 * 1024 + 1),
                None
            ),
            LocalOpResponse::Error {
                message: "error: content is larger than 32 KiB".into()
            }
        );
        assert_eq!(
            store.edit_file(
                "p1",
                "main",
                &file.to_string_lossy(),
                &"a".repeat(32 * 1024),
                "b",
                None
            ),
            LocalOpResponse::Error {
                message: "error: edit strings are larger than 32 KiB".into()
            }
        );

        // Both refused calls raised no Ask, so the session is still on its first request.
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.id, "r1");
    }

    #[test]
    fn a_read_only_target_in_an_ungranted_folder_records_no_request() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("locked.txt");
        std::fs::write(&file, "keep").unwrap();
        let mut permissions = std::fs::metadata(&file).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&file, permissions).unwrap();
        let store = store(Duration::from_secs(5));

        assert_eq!(
            store.write_file("p1", "main", &file.to_string_lossy(), "overwritten", None),
            LocalOpResponse::Error {
                message: "error: file is read-only".into()
            }
        );
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.id, "r1");
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_target_in_an_ungranted_folder_records_no_request() {
        use std::os::unix::fs::symlink;

        let dir = tempdir().unwrap();
        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, "keep").unwrap();
        let link = dir.path().join("link.txt");
        symlink(&secret, &link).unwrap();
        let store = store(Duration::from_secs(5));

        assert_eq!(
            store.write_file("p1", "main", &link.to_string_lossy(), "overwritten", None),
            LocalOpResponse::Error {
                message: "error: refused to follow symlink".into()
            }
        );
        let req = require_needs_access(store.read_file(
            "p1",
            "main",
            &dir.path().to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(req.id, "r1");
    }

    const ONCE_USED: &str = "error: the Run once answer was used, stopped or expired";

    fn command_request(result: Result<ExecTicket, LocalOpResponse>) -> LocalAccessRequest {
        match result {
            Err(LocalOpResponse::NeedsAccess { request }) => request,
            _ => {
                panic!("expected a command request");
            }
        }
    }

    #[test]
    fn an_exact_command_and_cwd_allowance_skips_the_request_and_any_other_asks() {
        let dir = tempdir().unwrap();
        let other = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let elsewhere = std::fs::canonicalize(other.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        assert_eq!(request.kind, "exec");
        assert_eq!(request.folder_path, display_path(&cwd));
        assert_eq!(request.target_path, "");
        assert_eq!(request.command.as_deref(), Some("echo hi"));
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.wait(&request.id), LocalAccessOutcome::Allowed);

        let snapshot = store.snapshot();
        assert_eq!(snapshot.commands.len(), 1);
        assert_eq!(snapshot.commands[0].preset_id, "p1");
        assert_eq!(snapshot.commands[0].command, "echo hi");
        assert_eq!(snapshot.commands[0].display_cwd, display_path(&cwd));

        assert!(store
            .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
            .is_ok());
        assert!(matches!(
            store.request("main", "c3", "p1", "echo hi!", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));
        assert!(matches!(
            store.request("main", "c4", "p1", "echo hi", &elsewhere, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));
        assert!(matches!(
            store.request("main", "c5", "p2", "echo hi", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));
    }

    #[test]
    fn take_back_take_back_all_and_clear_preset_end_a_command_allowance() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        for (call_id, command) in [("c1", "echo a"), ("c2", "echo b")] {
            let request = command_request(
                store.request("main", call_id, "p1", command, &cwd, None, None, None),
            );
            store
                .answer(&request.id, "ask", Answer::Allow, None)
                .unwrap();
        }
        assert_eq!(store.snapshot().commands.len(), 2);

        let first = store.snapshot().commands[0].id.clone();
        store.take_back(&first).unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        assert!(matches!(
            store.request("main", "c3", "p1", "echo a", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));
        assert!(store
            .request("main", "c4", "p1", "echo b", &cwd, None, None, None)
            .is_ok());

        store.clear_preset("p1");
        assert!(matches!(
            store.request("main", "c5", "p1", "echo b", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));

        let request =
            command_request(store.request("main", "c6", "p1", "echo b", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert!(store
            .request("main", "c7", "p1", "echo b", &cwd, None, None, None)
            .is_ok());
        store.take_back_all();
        assert!(matches!(
            store.request("main", "c8", "p1", "echo b", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));
    }

    #[test]
    fn a_character_window_close_keeps_a_command_allowance() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);

        store.window_closed("main");
        assert_eq!(store.snapshot().commands.len(), 1);
        assert!(store
            .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
            .is_ok());
    }

    #[test]
    fn an_ask_window_close_keeps_a_running_command() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        let mut ticket = store
            .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
            .unwrap();

        // The Ask window destroys itself when its queue empties; its close keeps approved work.
        store.window_closed("ask");
        assert_eq!(
            store
                .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
                .unwrap_err(),
            LocalOpResponse::Error {
                message: "error: call id already running".into()
            }
        );
        store.exec_cancel("main", "c2");
        assert!(ticket.cancel.try_recv().is_ok());
    }

    #[test]
    fn run_once_runs_one_bound_invocation_and_is_refused_after_use_cancel_or_expiry() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let mut store = store(Duration::from_secs(5));

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::Once, None)
            .unwrap();
        assert_eq!(store.wait(&request.id), LocalAccessOutcome::AllowedOnce);
        assert!(store.snapshot().commands.is_empty());

        // Bound to the original call id and preset.
        assert_eq!(
            store
                .request(
                    "main",
                    "c2",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&request.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
        assert_eq!(
            store
                .request(
                    "main",
                    "c1",
                    "p2",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&request.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
        assert_eq!(
            store
                .request(
                    "pet-1",
                    "c1",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&request.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
        assert_eq!(
            store
                .request(
                    "main",
                    "c1",
                    "p1",
                    "echo hi",
                    &cwd,
                    Some(1_000),
                    Some(&request.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
        assert!(store
            .request(
                "main",
                "c1",
                "p1",
                "echo hi",
                &cwd,
                None,
                Some(&request.id),
                None
            )
            .is_ok());
        store.exec_finished("main", "c1");
        // Single use.
        assert_eq!(
            store
                .request(
                    "main",
                    "c1",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&request.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );

        // Cancel drops an unredeemed answer.
        let cancelled =
            command_request(store.request("main", "c9", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&cancelled.id, "ask", Answer::Once, None)
            .unwrap();
        store.cancel(&cancelled.id);
        assert_eq!(
            store
                .request(
                    "main",
                    "c9",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&cancelled.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );

        // Expiry after a short once limit.
        store.once_limit = Duration::from_millis(20);
        let expired =
            command_request(store.request("main", "c10", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&expired.id, "ask", Answer::Once, None)
            .unwrap();
        thread::sleep(Duration::from_millis(30));
        assert_eq!(
            store
                .request(
                    "main",
                    "c10",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some(&expired.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
    }

    #[test]
    fn an_invalid_run_once_is_refused_even_when_an_allowance_matches() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let granted =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&granted.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        assert_eq!(
            store
                .request(
                    "main",
                    "c1",
                    "p1",
                    "echo hi",
                    &cwd,
                    None,
                    Some("bogus"),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );
    }

    #[test]
    fn a_folder_request_refuses_run_once_and_a_folder_answer_leaves_a_command_pending() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "hi").unwrap();
        let store = store(Duration::from_secs(5));

        let folder_request = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(
            store.answer(&folder_request.id, "ask", Answer::Once, None),
            Err("error: Run once applies to a command request".into())
        );
        store
            .answer(&folder_request.id, "ask", Answer::Deny, None)
            .unwrap();
        assert_eq!(
            store.wait(&folder_request.id),
            LocalAccessOutcome::Denied { note: None }
        );

        // A folder Allow under the command's cwd must not answer the command.
        let folder_request = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        let command =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&folder_request.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.wait(&folder_request.id), LocalAccessOutcome::Allowed);
        store.cancel(&command.id);
        assert_eq!(store.wait(&command.id), LocalAccessOutcome::Stopped);
    }

    #[test]
    fn an_exec_allow_grants_no_folder_access() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "hi").unwrap();
        let store = store(Duration::from_secs(5));

        let command =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&command.id, "ask", Answer::Allow, None)
            .unwrap();
        assert_eq!(store.snapshot().commands.len(), 1);
        assert!(store.snapshot().folders.is_empty());
        assert!(matches!(
            store.read_file("p1", "main", &file.to_string_lossy(), None, None, None),
            LocalOpResponse::NeedsAccess { .. }
        ));
    }

    #[test]
    fn an_early_cancel_a_non_ask_answer_and_a_duplicate_call_id_are_refused() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let store = store(Duration::from_secs(5));

        store.exec_cancel("main", "c1");
        assert_eq!(
            store
                .request("main", "c1", "p1", "echo hi", &cwd, None, None, None)
                .unwrap_err(),
            LocalOpResponse::Error {
                message: "error: command cancelled".into()
            }
        );

        let request =
            command_request(store.request("main", "c2", "p1", "echo hi", &cwd, None, None, None));
        assert_eq!(
            store.answer(&request.id, "main", Answer::Allow, None),
            Err("error: only the Ask window can answer".into())
        );
        store
            .answer(&request.id, "ask", Answer::Allow, None)
            .unwrap();

        assert!(store
            .request("main", "c3", "p1", "echo hi", &cwd, None, None, None)
            .is_ok());
        assert_eq!(
            store
                .request("main", "c3", "p1", "echo hi", &cwd, None, None, None)
                .unwrap_err(),
            LocalOpResponse::Error {
                message: "error: call id already running".into()
            }
        );
    }

    #[test]
    fn allow_all_commands_releases_this_presets_waiting_commands_as_run_once() {
        let dir = tempdir().unwrap();
        let other = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let other_cwd = std::fs::canonicalize(other.path()).unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "hi").unwrap();
        let store = store(Duration::from_millis(150));

        let expired =
            command_request(store.request("main", "c0", "p1", "echo old", &cwd, None, None, None));
        thread::sleep(Duration::from_millis(200));
        let answered =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        let waiting = command_request(store.request(
            "main",
            "c2",
            "p1",
            "echo there",
            &cwd,
            None,
            None,
            None,
        ));
        let folder = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        let outsider = command_request(
            store.request("main", "c3", "p2", "echo hi", &other_cwd, None, None, None),
        );

        store
            .answer(&answered.id, "ask", Answer::AllowAll, None)
            .unwrap();

        assert_eq!(store.wait(&answered.id), LocalAccessOutcome::AllowedOnce);
        assert_eq!(store.wait(&waiting.id), LocalAccessOutcome::AllowedOnce);
        assert_eq!(
            store
                .request(
                    "main",
                    "c0",
                    "p1",
                    "echo old",
                    &cwd,
                    None,
                    Some(&expired.id),
                    None
                )
                .unwrap_err(),
            LocalOpResponse::Error {
                message: ONCE_USED.into()
            }
        );

        // The folder Ask and the other character's command stay waiting for an answer.
        store.cancel(&folder.id);
        assert_eq!(store.wait(&folder.id), LocalAccessOutcome::Stopped);
        store.cancel(&outsider.id);
        assert_eq!(store.wait(&outsider.id), LocalAccessOutcome::Stopped);

        let snapshot = store.snapshot();
        assert_eq!(snapshot.all_commands.len(), 1);
        assert_eq!(snapshot.all_commands[0].preset_id, "p1");
        assert!(snapshot.commands.is_empty());
    }

    #[test]
    fn a_command_under_allow_all_commands_skips_the_ask_for_that_character_only() {
        let dir = tempdir().unwrap();
        let other = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let other_cwd = std::fs::canonicalize(other.path()).unwrap();
        let store = store(Duration::from_secs(5));

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::AllowAll, None)
            .unwrap();
        assert_eq!(store.wait(&request.id), LocalAccessOutcome::AllowedOnce);

        let mut ticket = store
            .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
            .expect("a command under the mode runs without an Ask");
        assert!(matches!(
            store.request("main", "c3", "p2", "echo hi", &other_cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));

        store.exec_cancel("main", "c2");
        assert!(ticket.cancel.try_recv().is_ok());
    }

    #[test]
    fn allow_all_commands_is_refused_on_a_folder_request_and_from_a_non_ask_window() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let file = dir.path().join("note.txt");
        std::fs::write(&file, "hi").unwrap();
        let store = store(Duration::from_secs(5));

        let folder = require_needs_access(store.read_file(
            "p1",
            "main",
            &file.to_string_lossy(),
            None,
            None,
            None,
        ));
        assert_eq!(
            store.answer(&folder.id, "ask", Answer::AllowAll, None),
            Err("error: Allow all commands applies to a command request".into())
        );
        assert!(store.snapshot().all_commands.is_empty());
        store.cancel(&folder.id);
        assert_eq!(store.wait(&folder.id), LocalAccessOutcome::Stopped);

        let command =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        assert_eq!(
            store.answer(&command.id, "main", Answer::AllowAll, None),
            Err("error: only the Ask window can answer".into())
        );
        assert!(store.snapshot().all_commands.is_empty());
    }

    #[test]
    fn taking_back_the_row_or_everything_ends_allow_all_commands_without_killing_its_command() {
        let dir = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let published = Arc::new(Mutex::new(Vec::new()));
        let recorder = published.clone();
        let store = LocalAccessStore::new(Duration::from_secs(5), move |snap| {
            recorder
                .lock()
                .unwrap()
                .push((snap.revision, snap.all_commands.len()));
        });

        let request =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::AllowAll, None)
            .unwrap();
        let mut running = store
            .request("main", "c2", "p1", "echo hi", &cwd, None, None, None)
            .unwrap();

        let row = store.snapshot().all_commands[0].id.clone();
        store.take_back(&row).unwrap();

        assert!(store.snapshot().all_commands.is_empty());
        // Taking the mode row back keeps the command it let run.
        assert!(running.cancel.try_recv().is_err());
        assert!(matches!(
            store.request("main", "c3", "p1", "echo hi", &cwd, None, None, None),
            Err(LocalOpResponse::NeedsAccess { .. })
        ));

        let request =
            command_request(store.request("main", "c4", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::AllowAll, None)
            .unwrap();
        let mut running = store
            .request("main", "c5", "p1", "echo hi", &cwd, None, None, None)
            .unwrap();
        store.take_back_all();
        assert!(store.snapshot().all_commands.is_empty());
        // Take back all commands still stops everything that runs.
        assert!(running.cancel.try_recv().is_ok());

        let request =
            command_request(store.request("main", "c6", "p1", "echo hi", &cwd, None, None, None));
        store
            .answer(&request.id, "ask", Answer::AllowAll, None)
            .unwrap();
        store.clear_preset("p1");
        assert!(store.snapshot().all_commands.is_empty());

        // Each removal of the only row publishes, so every window hears the mode end.
        assert_eq!(
            *published.lock().unwrap(),
            vec![(1, 1), (2, 0), (3, 1), (4, 0), (5, 1), (6, 0)]
        );
    }

    #[test]
    fn ending_all_commands_for_one_character_lets_its_released_calls_run_once() {
        let dir = tempdir().unwrap();
        let other = tempdir().unwrap();
        let cwd = std::fs::canonicalize(dir.path()).unwrap();
        let other_cwd = std::fs::canonicalize(other.path()).unwrap();
        let published = Arc::new(Mutex::new(Vec::new()));
        let recorder = published.clone();
        let store = LocalAccessStore::new(Duration::from_secs(5), move |snap| {
            recorder
                .lock()
                .unwrap()
                .push((snap.revision, snap.all_commands.len()));
        });

        let answered =
            command_request(store.request("main", "c1", "p1", "echo hi", &cwd, None, None, None));
        let waiting = command_request(store.request(
            "main",
            "c2",
            "p1",
            "echo there",
            &cwd,
            None,
            None,
            None,
        ));
        let elsewhere = command_request(
            store.request("main", "c3", "p2", "echo hi", &other_cwd, None, None, None),
        );
        store
            .answer(&answered.id, "ask", Answer::AllowAll, None)
            .unwrap();
        store
            .answer(&elsewhere.id, "ask", Answer::AllowAll, None)
            .unwrap();
        assert!(store.all_commands_state("p1").on);
        assert!(store.all_commands_state("p2").on);
        assert!(!store.all_commands_state("p3").on);

        store.end_all_commands("p1");
        assert!(!store.all_commands_state("p1").on);
        assert!(store.all_commands_state("p2").on);
        let snapshot = store.snapshot();
        assert_eq!(snapshot.all_commands.len(), 1);
        assert_eq!(snapshot.all_commands[0].preset_id, "p2");

        // The call the confirmation released still runs once after the mode ended.
        assert!(store
            .request(
                "main",
                "c2",
                "p1",
                "echo there",
                &cwd,
                None,
                Some(&waiting.id),
                None
            )
            .is_ok());
        assert_eq!(store.wait(&waiting.id), LocalAccessOutcome::AllowedOnce);

        store.end_all_commands("p3");
        assert_eq!(*published.lock().unwrap(), vec![(1, 1), (2, 2), (3, 1)]);
    }
}
