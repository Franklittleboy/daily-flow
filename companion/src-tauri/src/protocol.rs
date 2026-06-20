use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};

pub const PROTOCOL_VERSION: u32 = 1;
pub const COMPANION_PORT: u16 = 47321;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    pub protocol_version: u32,
    pub r#type: String,
    #[serde(default)]
    pub request_id: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HelloPayload {
    pub token: String,
    pub plugin_version: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ProtocolError {
    Unauthorized,
    UnsupportedProtocol,
    InvalidMessage,
}

pub fn listener_addr() -> SocketAddr {
    SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), COMPANION_PORT)
}

pub fn parse_envelope(raw: &str) -> Result<Envelope, ProtocolError> {
    serde_json::from_str::<Envelope>(raw).map_err(|_| ProtocolError::InvalidMessage)
}

pub fn validate_hello(raw: &str, expected_token: &str) -> Result<HelloPayload, ProtocolError> {
    let envelope = parse_envelope(raw)?;
    if envelope.protocol_version != PROTOCOL_VERSION {
      return Err(ProtocolError::UnsupportedProtocol);
    }
    if envelope.r#type != "hello" {
      return Err(ProtocolError::InvalidMessage);
    }
    let payload: HelloPayload = serde_json::from_value(envelope.payload).map_err(|_| ProtocolError::InvalidMessage)?;
    if payload.token != expected_token {
      return Err(ProtocolError::Unauthorized);
    }
    Ok(payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_authenticated_hello_passes() {
        let raw = r#"{"protocolVersion":1,"type":"hello","payload":{"token":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","pluginVersion":"0.6.0"}}"#;
        let payload = validate_hello(raw, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").unwrap();
        assert_eq!(payload.plugin_version, "0.6.0");
    }

    #[test]
    fn wrong_token_returns_unauthorized() {
        let raw = r#"{"protocolVersion":1,"type":"hello","payload":{"token":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","pluginVersion":"0.6.0"}}"#;
        assert_eq!(
            validate_hello(raw, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").unwrap_err(),
            ProtocolError::Unauthorized
        );
    }

    #[test]
    fn wrong_version_returns_unsupported_protocol() {
        let raw = r#"{"protocolVersion":2,"type":"hello","payload":{"token":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","pluginVersion":"0.6.0"}}"#;
        assert_eq!(
            validate_hello(raw, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").unwrap_err(),
            ProtocolError::UnsupportedProtocol
        );
    }

    #[test]
    fn invalid_json_returns_invalid_message() {
        assert_eq!(validate_hello("{", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").unwrap_err(), ProtocolError::InvalidMessage);
    }

    #[test]
    fn listener_binds_exact_localhost_port() {
        let addr = listener_addr();
        assert_eq!(addr.ip(), IpAddr::V4(Ipv4Addr::LOCALHOST));
        assert_eq!(addr.port(), 47321);
    }
}
