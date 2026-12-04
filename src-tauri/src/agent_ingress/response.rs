//! HTTP responses for the ingress.

use http_body_util::{channel::Channel, Either, Full};
use hyper::body::Bytes;
use hyper::Response;

/// The body is a full buffer, or the channel of a live SSE stream.
pub(super) type HttpResponse = Response<Either<Full<Bytes>, Channel<Bytes>>>;

pub(super) fn status(code: u16) -> HttpResponse {
    Response::builder()
        .status(code)
        .body(Either::Left(Full::new(Bytes::new())))
        .expect("valid ingress status")
}

pub(super) fn respond_json(outcome: Result<serde_json::Value, u16>) -> HttpResponse {
    match outcome {
        Ok(value) => Response::builder()
            .status(200)
            .header(hyper::header::CONTENT_TYPE, "application/json")
            .body(Either::Left(Full::new(Bytes::from(value.to_string()))))
            .expect("valid JSON response"),
        Err(code) => status(code),
    }
}

/// Answers a refusal: `code` with a JSON error body, the body shape `respond_json` uses.
pub(super) fn refuse_json(code: u16, error: &str) -> HttpResponse {
    Response::builder()
        .status(code)
        .header(hyper::header::CONTENT_TYPE, "application/json")
        .body(Either::Left(Full::new(Bytes::from(
            serde_json::json!({ "error": error }).to_string(),
        ))))
        .expect("valid JSON refusal")
}

/// Answers a live SSE stream: 200 with `text/event-stream` and no caching.
pub(super) fn event_stream(body: Channel<Bytes>) -> HttpResponse {
    Response::builder()
        .status(200)
        .header(hyper::header::CONTENT_TYPE, "text/event-stream")
        .header(hyper::header::CACHE_CONTROL, "no-cache")
        .body(Either::Right(body))
        .expect("valid event stream response")
}
