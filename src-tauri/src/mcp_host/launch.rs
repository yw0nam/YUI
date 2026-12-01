//! Builds the command for one MCP server: placeholder expansion, no shell.

use super::manifest::ServerSpec;
use super::shell_path;
use process_wrap::tokio::CommandWrap;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;

/// Expands `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` only, resolves the command on the
/// effective PATH, and creates the data folder.
pub fn command(
    spec: &ServerSpec,
    root: &Path,
    data: &Path,
    login_path: Option<&OsStr>,
) -> std::io::Result<CommandWrap> {
    std::fs::create_dir_all(data)?;
    let (root_text, data_text) = (root.to_string_lossy(), data.to_string_lossy());
    let env: HashMap<String, String> = spec
        .env
        .iter()
        .map(|(k, v)| (k.clone(), expand(v, &root_text, &data_text)))
        .collect();
    let path = shell_path::effective_path(login_path, &env);
    let program = shell_path::resolve(
        &expand(&spec.command, &root_text, &data_text),
        path.as_deref(),
        root,
    );
    Ok(CommandWrap::with_new(program, |c| {
        // The manifest's own PATH, applied after, keeps its value.
        if let Some(path) = &path {
            c.env("PATH", path);
        }
        c.args(spec.args.iter().map(|a| expand(a, &root_text, &data_text)))
            .envs(&env)
            .current_dir(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    }))
}

/// The launch command and its arguments after placeholder expansion, joined by spaces.
pub fn display(spec: &ServerSpec, root: &Path, data: &Path) -> String {
    let (root_text, data_text) = (root.to_string_lossy(), data.to_string_lossy());
    let mut parts = vec![quote(&expand(&spec.command, &root_text, &data_text))];
    parts.extend(
        spec.args
            .iter()
            .map(|a| quote(&expand(a, &root_text, &data_text))),
    );
    parts.join(" ")
}

/// The folder a plugin's data lives in: `<plugins dir>/data/<plugin id>`.
pub fn data_dir(plugins_dir: &Path, plugin_id: &str) -> PathBuf {
    plugins_dir.join("data").join(plugin_id)
}

/// The part as a command line shows it: bare when it reads as one part, quoted otherwise.
fn quote(part: &str) -> String {
    if !part.is_empty() && !part.contains(char::is_whitespace) && !part.contains('"') {
        return part.to_string();
    }
    let mut quoted = String::with_capacity(part.len() + 2);
    quoted.push('"');
    for c in part.chars() {
        match c {
            '\\' => quoted.push_str("\\\\"),
            '"' => quoted.push_str("\\\""),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

/// Expands `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` in `s`.
fn expand(s: &str, root: &str, data: &str) -> String {
    s.replace("${CLAUDE_PLUGIN_ROOT}", root)
        .replace("${CLAUDE_PLUGIN_DATA}", data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn a_launch_command_shows_an_argument_with_spaces_in_quotes() {
        let spec = ServerSpec {
            name: "main".to_string(),
            command: "cmd".to_string(),
            args: vec![
                "a b".to_string(),
                "c".to_string(),
                String::new(),
                "say \"hi\"".to_string(),
            ],
            env: HashMap::new(),
        };
        assert_eq!(
            display(&spec, Path::new("/root"), Path::new("/data")),
            r##"cmd "a b" c "" "say \"hi\"""##
        );
    }
}
