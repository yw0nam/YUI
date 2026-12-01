//! The add-plugin skill YUI ships inside the app.

/// A skill YUI ships: its name and its files, keyed by path relative to the skill folder.
pub struct Skill {
    pub name: &'static str,
    files: &'static [(&'static str, &'static str)],
}

impl Skill {
    /// The text of the file at `rel`, or of `SKILL.md` when `rel` is `None`.
    pub fn file(&self, rel: Option<&str>) -> Option<&'static str> {
        let key = rel.unwrap_or("SKILL.md");
        self.files
            .iter()
            .find_map(|&(path, text)| (path == key).then_some(text))
    }

    /// Whether `folder` holds one of the skill's files.
    pub fn holds_folder(&self, folder: &str) -> bool {
        self.files.iter().any(|(path, _)| {
            path.strip_prefix(folder)
                .is_some_and(|rest| rest.starts_with('/'))
        })
    }
}

const ADD_PLUGIN: Skill = Skill {
    name: "add-plugin",
    files: &[
        ("SKILL.md", include_str!("add_plugin/SKILL.md")),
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

const SKILLS: &[&Skill] = &[&ADD_PLUGIN];

/// Every skill YUI ships, by name.
pub fn skills() -> &'static [&'static Skill] {
    SKILLS
}
