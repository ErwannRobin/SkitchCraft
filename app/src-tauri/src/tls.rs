//! The TLS crypto provider of the app (issue #266): aws-lc-rs, which offers the post-quantum key exchange
//! X25519MLKEM768 first (`prefer-post-quantum` of rustls), then the classical groups for servers without it.
//!
//! reqwest is built without a provider of its own (`rustls-no-provider`) and the updater installs none (its
//! `rustls-tls` feature is off, see Cargo.toml): every TLS client of the app (publish.rs, the cloud modules and
//! tauri-plugin-updater) takes the default provider of the process, and building one before a provider is installed
//! panics. So `run()` installs it first, here and nowhere else.

/// Makes aws-lc-rs the default provider of the process. Safe to call again: `install_default` then returns the
/// provider it was given as an error, without panicking, and the first one stays.
pub(crate) fn install_provider() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use rustls::NamedGroup;
    use rustls::crypto::CryptoProvider;

    use super::install_provider;

    /// The bytes of the first flight (the ClientHello) of a connection made with the default provider, taken the way
    /// reqwest takes it.
    fn client_hello() -> Vec<u8> {
        let provider = CryptoProvider::get_default().unwrap().clone();
        let config = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_root_certificates(rustls::RootCertStore::empty())
            .with_no_client_auth();
        let name = rustls::pki_types::ServerName::try_from("skitchcraft.example").unwrap();
        let mut connection = rustls::ClientConnection::new(Arc::new(config), name).unwrap();
        let mut hello = Vec::new();
        connection.write_tls(&mut hello).unwrap();
        hello
    }

    #[test]
    fn installing_twice_keeps_the_first_provider() {
        install_provider();
        let first = CryptoProvider::get_default().expect("a provider is installed");
        install_provider();
        let second = CryptoProvider::get_default().expect("a provider is installed");
        assert!(Arc::ptr_eq(first, second));
        // what a second install returns instead of panicking: the provider it was given
        assert!(
            rustls::crypto::aws_lc_rs::default_provider()
                .install_default()
                .is_err()
        );
    }

    #[test]
    fn the_post_quantum_group_comes_first() {
        install_provider();
        let groups: Vec<NamedGroup> = CryptoProvider::get_default()
            .unwrap()
            .kx_groups
            .iter()
            .map(|group| group.name())
            .collect();
        assert_eq!(groups.first(), Some(&NamedGroup::X25519MLKEM768));
        // the classical groups stay, for servers without the post-quantum one
        assert!(groups.contains(&NamedGroup::X25519));
    }

    #[test]
    fn the_client_hello_offers_a_post_quantum_key_share() {
        install_provider();
        let hello = client_hello();
        // A key share entry: the group (X25519MLKEM768 = 0x11EC), then the length of the share, 1216 bytes (an ML-KEM-768
        // encapsulation key of 1184 bytes and an X25519 key of 32).
        let entry = [0x11, 0xEC, 0x04, 0xC0];
        assert!(
            hello.windows(entry.len()).any(|bytes| bytes == entry),
            "no X25519MLKEM768 key share in the ClientHello"
        );
    }

    #[test]
    fn clients_are_built_with_the_installed_provider() {
        install_provider();
        // the clients of SkitchCraft Cloud (publish.rs, cloud_account.rs, cloud_library.rs)
        crate::publish::client().expect("the cloud client");
        // what tauri-plugin-updater builds at an update check: a plain reqwest client, with no provider of its own
        reqwest::ClientBuilder::new()
            .user_agent("tauri-updater")
            .build()
            .expect("the client of the updater");
    }
}
