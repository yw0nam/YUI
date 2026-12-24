//! The activity record's per-generation key in the OS keychain, behind a trait for tests.
use std::sync::Arc;

const SERVICE: &str = "com.yui.desktop.activity";

/// Stores one 32-byte key per activity-record generation.
pub trait KeyStore: Send + Sync {
    fn load(&self, generation: &str) -> Result<Option<[u8; 32]>, String>;
    fn save(&self, generation: &str, key: &[u8; 32]) -> Result<(), String>;
    fn delete(&self, generation: &str) -> Result<(), String>;
}

/// Generates 32 random key bytes.
pub fn generate_key() -> Result<[u8; 32], String> {
    use chacha20poly1305::aead::Generate;
    <[u8; 32]>::try_generate().map_err(|error| error.to_string())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct SystemKeyStore {
    store: Arc<dyn keyring_core::api::CredentialStoreApi + Send + Sync>,
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
impl SystemKeyStore {
    fn entry(&self, generation: &str) -> keyring_core::Result<keyring_core::Entry> {
        #[cfg(target_os = "windows")]
        {
            // Local-machine persistence keeps the key on this computer rather than roaming with the profile.
            let modifiers = std::collections::HashMap::from([("persistence", "Local")]);
            keyring_core::Entry::new_in_store_with_modifiers(
                &self.store,
                SERVICE,
                generation,
                &modifiers,
            )
        }
        #[cfg(target_os = "macos")]
        {
            keyring_core::Entry::new_in_store(&self.store, SERVICE, generation)
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
impl KeyStore for SystemKeyStore {
    fn load(&self, generation: &str) -> Result<Option<[u8; 32]>, String> {
        let entry = self.entry(generation).map_err(|error| error.to_string())?;
        match entry.get_secret() {
            Ok(bytes) => bytes
                .try_into()
                .map(Some)
                .map_err(|_| "stored key has the wrong length".to_string()),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn save(&self, generation: &str, key: &[u8; 32]) -> Result<(), String> {
        let entry = self.entry(generation).map_err(|error| error.to_string())?;
        entry.set_secret(key).map_err(|error| error.to_string())
    }

    fn delete(&self, generation: &str) -> Result<(), String> {
        let entry = self.entry(generation).map_err(|error| error.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/// The OS keychain store for this platform: the login keychain on macOS, Credential Manager on Windows.
#[cfg(target_os = "macos")]
pub fn platform_store() -> Option<Arc<dyn KeyStore>> {
    let store: Arc<dyn keyring_core::api::CredentialStoreApi + Send + Sync> =
        apple_native_keyring_store::keychain::Store::new().ok()?;
    Some(Arc::new(SystemKeyStore { store }))
}

#[cfg(target_os = "windows")]
pub fn platform_store() -> Option<Arc<dyn KeyStore>> {
    let store: Arc<dyn keyring_core::api::CredentialStoreApi + Send + Sync> =
        windows_native_keyring_store::Store::new().ok()?;
    Some(Arc::new(SystemKeyStore { store }))
}

/// No keychain store exists on other platforms, so the record stays off.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn platform_store() -> Option<Arc<dyn KeyStore>> {
    None
}
