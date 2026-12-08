//! Builds the command for one MCP server: placeholder expansion, no shell.

use super::manifest::ServerSpec;
use crate::process::shell_path;
use process_wrap::tokio::CommandWrap;
use std::collections::{BTreeMap, HashMap};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;

/// Expands `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` only, resolves the command on the
/// effective PATH, and creates the data folder. `secrets` join the env after the command is
/// found, over the manifest's entries.
pub fn command(
    spec: &ServerSpec,
    root: &Path,
    data: &Path,
    secrets: &BTreeMap<String, String>,
    login_path: Option<&OsStr>,
) -> std::io::Result<CommandWrap> {
    std::fs::create_dir_all(data)?;
    let (root_text, data_text) = (root.to_string_lossy(), data.to_string_lossy());
    let mut env: HashMap<String, String> = spec
        .env
        .iter()
        .map(|(k, v)| (k.clone(), expand(v, &root_text, &data_text)))
        .collect();
    let path = shell_path::effective_path(login_path, &env);
    let program = shell_path::resolve(
        &expand(&spec.command, &root_text, &data_text),
        path.as_deref(),
        root,
    )?;
    // The child gets one PATH, the one the command was found on.
    env.retain(|key, _| !shell_path::is_path_key(key));
    env.extend(secrets.clone());
    Ok(CommandWrap::with_new(program, |c| {
        c.args(spec.args.iter().map(|a| expand(a, &root_text, &data_text)))
            .envs(&env)
            .current_dir(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(path) = &path {
            c.env("PATH", path);
        }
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

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;
    use crate::process::tree::Tree;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[tokio::test]
    async fn a_bare_command_runs_a_cmd_file_on_the_effective_path_with_its_arguments_intact() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let dir = std::env::temp_dir().join(format!("yui-launch-{}-{nanos}", std::process::id()));
        let empty = dir.join("empty");
        std::fs::create_dir_all(&empty).unwrap();
        std::fs::write(
            dir.join("tool.cmd"),
            "@echo off\r\necho %*> \"%~dp0args.txt\"\r\n",
        )
        .unwrap();
        let manifest_path =
            HashMap::from([("Path".to_string(), dir.to_string_lossy().into_owned())]);
        for (login_path, env) in [
            (dir.as_os_str(), HashMap::new()),
            (empty.as_os_str(), manifest_path),
        ] {
            let _ = std::fs::remove_file(dir.join("args.txt"));
            let spec = ServerSpec {
                name: "main".to_string(),
                command: "tool".to_string(),
                args: vec!["a b".to_string(), "c".to_string()],
                env,
            };
            let wrapped = command(
                &spec,
                &dir,
                &dir.join("data"),
                &BTreeMap::new(),
                Some(login_path),
            )
            .unwrap();
            let (mut child, _tree) = Tree::start(wrapped).unwrap();
            child.stdin().take();
            let status = child.wait().await.unwrap();
            assert!(status.success(), "{status}");
            assert_eq!(
                std::fs::read_to_string(dir.join("args.txt")).unwrap(),
                "\"a b\" c\r\n"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
