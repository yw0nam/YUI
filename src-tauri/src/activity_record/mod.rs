//! The encrypted activity record: front windows and idle periods kept under a switch.
mod cipher;
mod key;
mod record;
mod store;

pub use record::{ActivityEntry, RecordKind, Sample};
pub use store::{ActivityStatus, ActivityStore, Configure};
