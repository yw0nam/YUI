//! Process trees and the login-shell PATH shared by the MCP host and local commands.

#[cfg(unix)]
pub mod guard;
pub mod shell_path;
#[cfg(all(test, unix))]
pub mod test_support;
pub mod tree;
