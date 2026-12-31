//! The configured excluded-app list shared by capture, watching and the activity record.

use std::sync::{Mutex, PoisonError};

/// The list the main window sent and whether it has been set yet.
pub struct ExcludedAppsPolicy {
    state: Mutex<PolicyState>,
}

struct PolicyState {
    configured: bool,
    excluded: Vec<String>,
}

impl Default for ExcludedAppsPolicy {
    fn default() -> Self {
        Self {
            state: Mutex::new(PolicyState {
                configured: false,
                excluded: Vec::new(),
            }),
        }
    }
}

impl ExcludedAppsPolicy {
    /// Records that main configured the list and replaces it.
    pub fn sync(&self, excluded: &[String]) {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.configured = true;
        state.excluded = excluded.to_vec();
    }

    #[allow(dead_code)] // called by the screen-capture and watcher guards.
    pub fn is_configured(&self) -> bool {
        self.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .configured
    }

    /// Fails closed until main configures the list and when no candidate names an app.
    #[allow(dead_code)] // called by the screen-capture and watcher guards.
    pub fn check_candidates(&self, candidates: &[Option<&str>]) -> Result<(), &'static str> {
        let state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        if !state.configured {
            return Err("capture_policy_unavailable");
        }
        let names: Vec<&str> = candidates
            .iter()
            .filter_map(|candidate| candidate.map(str::trim))
            .filter(|candidate| !candidate.is_empty())
            .collect();
        if names.is_empty() {
            return Err("app_excluded");
        }
        if names
            .iter()
            .any(|candidate| is_excluded_name(&state.excluded, Some(candidate)))
        {
            return Err("app_excluded");
        }
        Ok(())
    }
}

/// Trims and matches an app name or executable basename case-insensitively against the list.
pub fn is_excluded_name(excluded: &[String], candidate: Option<&str>) -> bool {
    let Some(candidate) = candidate else {
        return false;
    };
    let candidate = candidate.trim();
    if candidate.is_empty() {
        return false;
    }
    let candidate = candidate.to_lowercase();
    excluded
        .iter()
        .any(|name| name.trim().to_lowercase() == candidate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unconfigured_policy_reports_policy_unavailable() {
        let policy = ExcludedAppsPolicy::default();
        assert_eq!(
            policy.check_candidates(&[Some("Safari")]),
            Err("capture_policy_unavailable")
        );
    }

    #[test]
    fn configured_policy_fails_closed_when_no_candidate_identifies_the_app() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&[]);
        let cases: [Vec<Option<&str>>; 2] = [vec![], vec![Some("  "), None]];
        for candidates in cases {
            assert_eq!(
                policy.check_candidates(&candidates),
                Err("app_excluded"),
                "candidates: {candidates:?}"
            );
        }
    }

    #[test]
    fn configured_policy_matches_either_candidate_trimmed_and_case_insensitive() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["  Blender  ".into(), "Secret.app".into()]);
        let cases: [Vec<Option<&str>>; 2] = [
            vec![Some(" blender "), Some("/Applications/Finder.app")],
            vec![Some("Finder"), Some("secret.app")],
        ];
        for candidates in cases {
            assert_eq!(
                policy.check_candidates(&candidates),
                Err("app_excluded"),
                "candidates: {candidates:?}"
            );
        }
    }

    #[test]
    fn configured_policy_allows_a_non_excluded_candidate() {
        let policy = ExcludedAppsPolicy::default();
        policy.sync(&["Blender".into()]);
        assert_eq!(
            policy.check_candidates(&[Some("Finder"), Some("/Applications/Safari.app")]),
            Ok(())
        );
    }

    #[test]
    fn sync_replaces_the_list_and_marks_the_policy_configured() {
        let policy = ExcludedAppsPolicy::default();
        assert!(!policy.is_configured());
        policy.sync(&["Blender".into()]);
        assert!(policy.is_configured());
        assert_eq!(
            policy.check_candidates(&[Some("Blender")]),
            Err("app_excluded")
        );
        policy.sync(&["Mail".into()]);
        assert_eq!(policy.check_candidates(&[Some("Blender")]), Ok(()));
        assert_eq!(
            policy.check_candidates(&[Some("Mail")]),
            Err("app_excluded")
        );
    }
}
