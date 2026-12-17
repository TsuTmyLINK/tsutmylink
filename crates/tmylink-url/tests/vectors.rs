//! Test vector dùng chung với TypeScript (`admin/test/kiem-url.test.ts`) và Dart (`apps/tmylink/test/url_vectors_test.dart`).
#![allow(clippy::unwrap_used, clippy::panic)]

use tmylink_url::{UrlError, check_openable, check_publishable};

#[derive(serde::Deserialize)]
struct Vector {
    url: String,
    ket: String,
}

#[test]
fn vectors() {
    let all: Vec<Vector> = serde_json::from_str(include_str!("vectors.json")).unwrap();
    assert!(all.len() > 50);
    for v in all {
        let got = match check_publishable(&v.url) {
            Ok(()) => "dat",
            Err(UrlError::Format) => "cu-phap",
            Err(UrlError::Private) => "noi-bo",
            Err(UrlError::Secret) => "bi-mat",
        };
        assert_eq!(got, v.ket, "{}", v.url);
        assert_eq!(check_openable(&v.url).is_ok(), v.ket != "cu-phap", "{}", v.url);
    }
}
