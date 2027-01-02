//! Image resize and JPEG data-URL encode.
//!
//! # Responsibilities
//! - `encode_capture`: pure pipeline (resize → JPEG → base64 data URL), unit-tested.
//! - `fit_long_edge`: pure resize-math helper (unit-tested).

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, Rgb, RgbImage, Rgba};

/// JPEG quality used when encoding images (0–100).
const JPEG_QUALITY: u8 = 72;

/// Scale `(width, height)` down so `max(w, h) ≤ max_edge`.
///
/// Returns the pair unchanged when already within bounds or when `max_edge == 0`.
/// Never returns 0 for a non-zero input dimension.
pub fn fit_long_edge(width: u32, height: u32, max_edge: u32) -> (u32, u32) {
    if max_edge == 0 || (width <= max_edge && height <= max_edge) {
        return (width, height);
    }
    let scale = max_edge as f64 / width.max(height) as f64;
    let w = ((width as f64 * scale).round() as u32).max(1);
    let h = ((height as f64 * scale).round() as u32).max(1);
    (w, h)
}

/// Resize `raw` to long edge ≤ `max_edge`, encode as JPEG, return a `data:image/jpeg;base64,` URL.
///
/// `max_edge == 0` skips resize entirely.
pub fn encode_capture(
    raw: ImageBuffer<Rgba<u8>, Vec<u8>>,
    max_edge: u32,
) -> Result<String, String> {
    let src_w = raw.width();
    let src_h = raw.height();
    let (dst_w, dst_h) = fit_long_edge(src_w, src_h, max_edge);

    let composited: RgbImage = RgbImage::from_fn(src_w, src_h, |x, y| {
        let Rgba([r, g, b, a]) = *raw.get_pixel(x, y);
        Rgb(blend_on_white([r, g, b], a))
    });

    let final_img: RgbImage = if (dst_w, dst_h) == (src_w, src_h) {
        composited
    } else {
        image::imageops::resize(
            &composited,
            dst_w,
            dst_h,
            image::imageops::FilterType::Lanczos3,
        )
    };

    let rgb = DynamicImage::ImageRgb8(final_img);

    let mut jpeg_bytes: Vec<u8> = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg_bytes, JPEG_QUALITY)
        .encode_image(&rgb)
        .map_err(|e| {
            log::error!("jpeg_encoding_failed error={e}");
            e.to_string()
        })?;

    Ok(format!(
        "data:image/jpeg;base64,{}",
        B64.encode(&jpeg_bytes)
    ))
}

/// Composites one straight-alpha pixel onto opaque white.
fn blend_on_white(rgb: [u8; 3], alpha: u8) -> [u8; 3] {
    if alpha == 255 {
        return rgb;
    }
    if alpha == 0 {
        return [255, 255, 255];
    }
    let blend = |v: u8| {
        ((u32::from(v) * u32::from(alpha) + 255 * (255 - u32::from(alpha)) + 127) / 255) as u8
    };
    [blend(rgb[0]), blend(rgb[1]), blend(rgb[2])]
}

#[cfg(test)]
mod tests {
    use super::*;

    // ── fit_long_edge ─────────────────────────────────────────────────────────

    #[test]
    fn fit_noop_when_within_bounds() {
        assert_eq!(fit_long_edge(1280, 720, 1280), (1280, 720));
    }

    #[test]
    fn fit_noop_when_equal_to_max_edge() {
        assert_eq!(fit_long_edge(800, 600, 800), (800, 600));
    }

    #[test]
    fn fit_noop_when_smaller_than_max_edge() {
        assert_eq!(fit_long_edge(640, 480, 1920), (640, 480));
    }

    #[test]
    fn fit_landscape_downscale() {
        // 3840×2160 → long edge 1280 → 1280×720
        assert_eq!(fit_long_edge(3840, 2160, 1280), (1280, 720));
    }

    #[test]
    fn fit_portrait_downscale() {
        // 2160×3840 → long edge 1080 → 607×1080
        let (w, h) = fit_long_edge(2160, 3840, 1080);
        assert_eq!(h, 1080);
        assert!(w > 0);
    }

    #[test]
    fn fit_square_downscale() {
        assert_eq!(fit_long_edge(2000, 2000, 1000), (1000, 1000));
    }

    #[test]
    fn fit_max_edge_zero_returns_unchanged() {
        assert_eq!(fit_long_edge(3840, 2160, 0), (3840, 2160));
    }

    #[test]
    fn fit_never_returns_zero_width() {
        // Very tall image: 1×10000 → max_edge=1 should produce (1, 1) not (0, 1)
        let (w, _h) = fit_long_edge(1, 10000, 1);
        assert!(w >= 1);
    }

    #[test]
    fn fit_never_returns_zero_height() {
        let (_w, h) = fit_long_edge(10000, 1, 1);
        assert!(h >= 1);
    }

    // ── encode_capture ────────────────────────────────────────────────────────

    /// The JPEG carried by the data URL, decoded.
    fn decoded(data_url: &str) -> image::RgbImage {
        let b64 = data_url.strip_prefix("data:image/jpeg;base64,").unwrap();
        image::load_from_memory(&B64.decode(b64).unwrap())
            .unwrap()
            .to_rgb8()
    }

    /// Whether every pixel is the source colour, within JPEG loss.
    fn is_source_colour(img: &image::RgbImage) -> bool {
        img.pixels()
            .all(|p| (0..3).all(|c| p.0[c].abs_diff([10, 20, 30][c]) <= 4))
    }

    #[test]
    fn encode_capture_no_resize_preserves_dimensions() {
        let raw = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_pixel(4, 4, Rgba([10, 20, 30, 255]));
        let img = decoded(&encode_capture(raw, 0).unwrap());
        assert_eq!(img.dimensions(), (4, 4));
        assert!(is_source_colour(&img));
    }

    #[test]
    fn encode_capture_downscales_to_fit_long_edge() {
        let raw = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_pixel(8, 4, Rgba([10, 20, 30, 255]));
        let img = decoded(&encode_capture(raw, 2).unwrap());
        assert_eq!(img.dimensions(), fit_long_edge(8, 4, 2));
        assert_eq!(img.dimensions(), (2, 1));
        assert!(is_source_colour(&img));
    }

    #[test]
    fn encode_capture_payload_decodes_non_empty() {
        let raw = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_pixel(4, 4, Rgba([10, 20, 30, 255]));
        let data_url = encode_capture(raw, 0).unwrap();
        let b64 = data_url.strip_prefix("data:image/jpeg;base64,").unwrap();
        let bytes = B64.decode(b64).unwrap();
        assert!(!bytes.is_empty());
    }

    #[test]
    fn encode_capture_transparent_corners_composite_to_white() {
        let mut raw =
            ImageBuffer::<Rgba<u8>, Vec<u8>>::from_pixel(8, 8, Rgba([255, 255, 255, 255]));
        for (x, y) in [(0, 0), (7, 0), (0, 7), (7, 7)] {
            raw.put_pixel(x, y, Rgba([0, 0, 0, 0]));
        }
        let img = decoded(&encode_capture(raw, 4).unwrap());
        assert_eq!(img.dimensions(), (4, 4));
        for (x, y) in [(0, 0), (3, 0), (0, 3), (3, 3)] {
            let pixel = img.get_pixel(x, y);
            assert!(
                pixel.0.iter().all(|&channel| channel >= 250),
                "corner ({x}, {y}) is near-white: {pixel:?}"
            );
        }
    }

    #[test]
    fn encode_capture_semi_transparent_pixels_blend_to_mid_gray() {
        let raw = ImageBuffer::<Rgba<u8>, Vec<u8>>::from_pixel(8, 8, Rgba([0, 0, 0, 128]));
        let img = decoded(&encode_capture(raw, 4).unwrap());
        assert_eq!(img.dimensions(), (4, 4));
        for (x, y) in [(0, 0), (3, 0), (0, 3), (3, 3)] {
            let pixel = img.get_pixel(x, y);
            assert!(
                pixel
                    .0
                    .iter()
                    .all(|&channel| (115..=140).contains(&channel)),
                "corner ({x}, {y}) is mid-gray: {pixel:?}"
            );
        }
    }
}
