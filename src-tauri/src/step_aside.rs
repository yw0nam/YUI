//! Step aside: the manual and presentation holds that hide every character window.

use serde::{Deserialize, Serialize};

/// The two reasons she is away: a manual Step aside, and the presentation hold.
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct StepAsideState {
    pub manual: bool,
    pub presentation: bool,
}

/// Whether either hold is on.
pub fn hidden(_state: StepAsideState) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn she_is_hidden_while_either_hold_is_on() {
        let state = |manual, presentation| StepAsideState {
            manual,
            presentation,
        };
        assert!(!hidden(state(false, false)));
        assert!(hidden(state(true, false)));
        assert!(hidden(state(false, true)));
        assert!(hidden(state(true, true)));
    }
}