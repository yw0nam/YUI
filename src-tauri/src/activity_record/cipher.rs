//! XChaCha20-Poly1305 line encryption for the activity record.
use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use chacha20poly1305::aead::{Aead, Generate, KeyInit};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};

const NONCE_LEN: usize = 24;

/// Encrypts one line as base64(nonce + ciphertext) with a random nonce.
pub fn encrypt_line(key: &[u8; 32], plaintext: &[u8]) -> Result<String, String> {
    let cipher = XChaCha20Poly1305::new(&Key::from(*key));
    let nonce = XNonce::try_generate().map_err(|error| error.to_string())?;
    let ciphertext = cipher
        .encrypt(&nonce, plaintext)
        .map_err(|_| "encrypt failed".to_string())?;
    let mut line = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    line.extend_from_slice(&nonce);
    line.extend_from_slice(&ciphertext);
    Ok(STANDARD.encode(line))
}

/// Decrypts one base64(nonce + ciphertext) line.
pub fn decrypt_line(key: &[u8; 32], line: &str) -> Result<Vec<u8>, String> {
    let bytes = STANDARD
        .decode(line.trim())
        .map_err(|error| error.to_string())?;
    if bytes.len() < NONCE_LEN {
        return Err("line too short".into());
    }
    let (nonce, ciphertext) = bytes.split_at(NONCE_LEN);
    let nonce = XNonce::try_from(nonce).map_err(|_| "line too short".to_string())?;
    let cipher = XChaCha20Poly1305::new(&Key::from(*key));
    cipher
        .decrypt(&nonce, ciphertext)
        .map_err(|_| "decrypt failed".to_string())
}
