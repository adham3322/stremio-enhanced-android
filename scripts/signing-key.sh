#!/usr/bin/env bash
# The app's signing key, locked with SIGNING_PASSWORD. Nothing here prints the key or the password.
# usage: signing-key.sh make signing/key.enc | signing-key.sh open signing/key.enc folder   (writes folder/signing.properties)
set -euo pipefail
: "${SIGNING_PASSWORD:?}"
export SIGNING_PASSWORD
lock=(-aes-256-cbc -pbkdf2 -iter 2000000 -md sha256 -pass env:SIGNING_PASSWORD)
# Java takes only plain letters here, and the password may have others. The file is locked by openssl, not by this
STORE_PASSWORD=$(printf 'keystore:%s' "$SIGNING_PASSWORD" | sha256sum | cut -d' ' -f1)
export STORE_PASSWORD
case ${1:-} in
    make)
        tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
        keytool -genkeypair -keystore "$tmp/key.p12" -storetype PKCS12 -storepass:env STORE_PASSWORD -alias release \
            -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Stremio Upscaler"
        mkdir -p "$(dirname "$2")"
        openssl enc "${lock[@]}" -salt -in "$tmp/key.p12" -out "$2" ;;
    open)
        folder=$(cd "$3" && pwd)
        openssl enc -d "${lock[@]}" -in "$2" -out "$folder/release.p12"
        printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=release\n' "$folder/release.p12" "$STORE_PASSWORD" > "$folder/signing.properties" ;;
    *) echo "usage: $0 make file | open file folder"; exit 2 ;;
esac
