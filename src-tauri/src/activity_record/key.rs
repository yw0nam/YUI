//! The activity record's per-generation key in the OS keychain, behind a trait for tests.

/// Stores one 32-byte key per activity-record generation.
pub trait KeyStore: Send + Sync {
    fn load(&self, generation: &str) -> Result<Option<[u8; 32]>, String>;
    fn save(&self, generation: &str, key: &[u8; 32]) -> Result<(), String>;
    fn delete(&self, generation: &str) -> Result<(), String>;
}
