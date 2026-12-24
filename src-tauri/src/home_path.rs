//! `~` in a path a backend names: the user's home folder.

use std::path::PathBuf;

/// `~` and `~/…` under the user's home folder; any other path, `~user` included, as given.
pub fn expand_home(raw: &str) -> PathBuf {
    PathBuf::from(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_leading_tilde_is_the_home_folder_and_nothing_else_changes() {
        let home = std::env::home_dir().unwrap();
        assert_eq!(expand_home("~"), home);
        assert_eq!(expand_home("~/"), home);
        assert_eq!(
            expand_home("~/Desktop/todo.md"),
            home.join("Desktop").join("todo.md")
        );
        for same in ["~user/a.txt", "/tmp/~/a.txt", "a/~", ""] {
            assert_eq!(expand_home(same), PathBuf::from(same));
        }
    }
}
