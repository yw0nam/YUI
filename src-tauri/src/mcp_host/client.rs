//! The host's MCP client handler: advertises the signals capability and turns a server's signals notification into a signals payload.

use super::host::Host;
use super::server::PluginLog;
use crate::agent_ingress::{validate_signals, SignalsPayload, SignalsRequest};
use rmcp::handler::client::ClientHandler;
use rmcp::model::{ClientConfig, CustomNotification, ExtensionCapabilities, JsonObject};
use rmcp::service::{NotificationContext, RoleClient};
use std::future::Future;
use std::sync::{Arc, Weak};

pub type SignalsSink = Arc<dyn Fn(SignalsPayload) + Send + Sync>;

const SIGNALS_METHOD: &str = "notifications/io.github.yw0nam.yui/signals";
const SIGNALS_UPDATED_METHOD: &str = "notifications/io.github.yw0nam.yui/signals/updated";
const SIGNALS_EXTENSION_ID: &str = "io.github.yw0nam.yui/signals";

pub struct HostClient {
    pub(super) plugin_id: String,
    /// The server's name, as the plugin log prefixes its lines.
    pub(super) server: String,
    pub(super) server_id: String,
    pub(super) epoch: u64,
    pub(super) log: Arc<PluginLog>,
    pub(super) host: Weak<Host>,
    pub(super) signals: SignalsSink,
}

impl HostClient {
    fn signals(&self, params: Option<serde_json::Value>, update: bool) {
        let live = self
            .host
            .upgrade()
            .is_some_and(|host| host.accepts_signals(&self.plugin_id, &self.server_id, self.epoch));
        if !live {
            return;
        }
        let checked = serde_json::from_value::<SignalsRequest>(params.unwrap_or_default())
            .map_err(|e| e.to_string())
            .and_then(|request| {
                validate_signals(request, Some(self.plugin_id.clone())).map_err(|e| e.to_string())
            });
        match checked {
            Ok(payload) => (self.signals)(SignalsPayload { update, ..payload }),
            Err(reason) => self
                .log
                .line(&self.server, &format!("signals refused: {reason}")),
        }
    }
}

impl ClientHandler for HostClient {
    fn get_info(&self) -> ClientConfig {
        let mut settings = JsonObject::new();
        settings.insert("version".to_owned(), 1.into());
        let mut config = ClientConfig::default();
        config.capabilities.extensions = Some(ExtensionCapabilities::from([(
            SIGNALS_EXTENSION_ID.to_owned(),
            settings,
        )]));
        config
    }

    fn on_custom_notification(
        &self,
        notification: CustomNotification,
        _: NotificationContext<RoleClient>,
    ) -> impl Future<Output = ()> + Send + '_ {
        match notification.method.as_str() {
            SIGNALS_METHOD => self.signals(notification.params, false),
            SIGNALS_UPDATED_METHOD => self.signals(notification.params, true),
            _ => {}
        }
        std::future::ready(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_support::{
        eventually, fixture_copy, host_sinks, no_catalog, require_python, set_mode, temp_dir,
        Signals,
    };
    use super::*;
    use serde_json::{json, Value};

    async fn signalled(mode: Option<&str>) -> (Arc<Host>, Signals) {
        let (host, _, signals) = host_sinks(&temp_dir(), no_catalog());
        let dir = fixture_copy("yui-test");
        if let Some(mode) = mode {
            set_mode(&dir, mode);
        }
        host.add(dir).unwrap();
        host.enable("yui-test").await.unwrap();
        (host, signals)
    }

    async fn notify(host: &Host, call_id: &str, params: Value) {
        let sent = host
            .call(
                "pet-a",
                call_id,
                "notify",
                json!({ "params": params }),
                "preset-1",
            )
            .await;
        assert_eq!(sent.unwrap()["content"][0]["text"], json!("\"sent\""));
    }

    #[tokio::test]
    async fn initialize_advertises_the_signals_capability_extension() {
        require_python();
        let (host, _) = signalled(Some("init")).await;
        let sent = host
            .call("pet-a", "c0", "echo_init", json!({}), "preset-1")
            .await
            .unwrap();
        let text = sent["content"][0]["text"].as_str().unwrap();
        let init: Value = serde_json::from_str(text).unwrap();
        host.shutdown().await;
        assert_eq!(
            init["capabilities"]["extensions"]["io.github.yw0nam.yui/signals"],
            json!({"version": 1})
        );
    }

    #[tokio::test]
    async fn a_signals_notification_reaches_the_sink_with_the_plugin_id() {
        require_python();
        let (host, signals) = signalled(None).await;
        let envelope = json!({"source": "fixture", "event_type": "ping", "delivery": "urgent",
            "event_id": "n-1", "occurred_at": 1});
        notify(
            &host,
            "c1",
            json!({"signals": [{"kind": "ping"}], "envelope": envelope}),
        )
        .await;
        assert!(eventually(|| signals.lock().unwrap().len() == 1).await);
        host.shutdown().await;
        let received = signals.lock().unwrap();
        let payload = &received[0];
        assert_eq!(received.len(), 1);
        assert_eq!(payload.plugin.as_deref(), Some("yui-test"));
        assert!(!payload.update);
        assert_eq!(payload.signals, vec![json!({"kind": "ping"})]);
        assert_eq!(payload.envelope, envelope);
        assert!(payload.ts > 0);
    }

    #[tokio::test]
    async fn an_updated_notification_reaches_the_sink_marked_as_an_update() {
        require_python();
        let (host, signals) = signalled(None).await;
        let envelope = json!({"event_id": "n-1"});
        let arguments = json!({
            "method": "notifications/io.github.yw0nam.yui/signals/updated",
            "params": {"signals": [], "envelope": envelope},
        });
        host.call("pet-a", "c1", "notify", arguments, "preset-1")
            .await
            .unwrap();
        assert!(eventually(|| signals.lock().unwrap().len() == 1).await);
        host.shutdown().await;
        let received = signals.lock().unwrap();
        let sent = serde_json::to_value(&received[0]).unwrap();
        assert_eq!(sent["update"], json!(true));
        assert_eq!(sent["plugin"], json!("yui-test"));
        assert_eq!(sent["signals"], json!([]));
        assert_eq!(sent["envelope"], envelope);
    }

    #[tokio::test]
    async fn a_refused_notification_is_a_plugin_log_line_and_never_reaches_the_sink() {
        require_python();
        let (host, signals) = signalled(None).await;
        notify(&host, "c1", json!({"signals": [{"kind": "ping"}]})).await;
        notify(
            &host,
            "c2",
            json!({"signals": [{"s": "x".repeat(16 * 1024)}], "envelope": {"event_id": "n-2"}}),
        )
        .await;
        let refused = [
            "[main] signals refused: the envelope is missing or null",
            "[main] signals refused: a signal item is over 16384 bytes",
        ];
        let logged = || {
            let tail = host.log_tail("yui-test").unwrap();
            refused.iter().all(|line| tail.iter().any(|l| l == line))
        };
        let all_logged = eventually(logged).await;
        let tail = host.log_tail("yui-test").unwrap();
        host.shutdown().await;
        assert!(all_logged, "tail: {tail:?}");
        assert!(signals.lock().unwrap().is_empty());
    }
}
