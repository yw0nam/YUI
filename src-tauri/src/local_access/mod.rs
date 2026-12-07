//! Session-scoped local file and command access for preset backends.

pub mod commands;
pub mod exec_op;
pub mod fs_ops;
pub mod path_guard;
pub mod store;

pub use exec_op::{exec_command, ActiveExecs, ExecResponse};
pub use fs_ops::{edit_file, read_file, search_files, write_file, LocalOpResponse};
pub use store::{
    DroppedGrantItemDto, DroppedInspectDto, GrantDto, GrantScope, LocalAccessSnapshot,
    LocalAccessStore,
};
