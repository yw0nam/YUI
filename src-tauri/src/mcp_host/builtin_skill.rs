//! The add-plugin skill YUI ships inside the app.

use super::manifest;
use std::sync::LazyLock;

/// A skill YUI ships: its name and its files, keyed by path relative to the skill folder.
pub struct Skill {
    /// The name the skill's `SKILL.md` declares.
    pub name: LazyLock<String>,
    files: &'static [(&'static str, &'static str)],
}

const SKILL_MD: &str = include_str!("add_plugin/SKILL.md");

impl Skill {
    /// The text of the file at `rel`, or of `SKILL.md` when `rel` is `None`.
    pub fn file(&self, rel: Option<&str>) -> Option<&'static str> {
        let key = rel.unwrap_or("SKILL.md");
        self.files
            .iter()
            .find_map(|&(path, text)| (path == key).then_some(text))
    }
}

static ADD_PLUGIN: Skill = Skill {
    name: LazyLock::new(|| {
        manifest::skill_name(SKILL_MD).expect("the add-plugin SKILL.md declares a name")
    }),
    files: &[
        ("SKILL.md", SKILL_MD),
        (
            "attach-existing.md",
            include_str!("add_plugin/attach-existing.md"),
        ),
        (
            "update-remove.md",
            include_str!("add_plugin/update-remove.md"),
        ),
        (
            "write-a-server.md",
            include_str!("add_plugin/write-a-server.md"),
        ),
        (
            "write-a-skill.md",
            include_str!("add_plugin/write-a-skill.md"),
        ),
    ],
};

/// Every skill YUI ships.
pub static SKILLS: &[&Skill] = &[&ADD_PLUGIN];
