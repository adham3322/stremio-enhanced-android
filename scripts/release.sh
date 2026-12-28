#!/usr/bin/env bash
# Signed release APKs and their checksums in dist/. usage: SIGNING_PROPERTIES=... scripts/release.sh 1.2.3
set -euo pipefail
cd "$(dirname "$0")/.."
version=${1:?version}
: "${SIGNING_PROPERTIES:?a properties file with storeFile, storePassword and keyAlias}"
./gradlew -PappVersion="$version" :app:testReleaseUnitTest :app:lintRelease :app:assembleRelease
rm -rf dist && mkdir dist
for abi in arm64-v8a armeabi-v7a x86_64; do
    cp "app/build/outputs/apk/release/app-$abi-release.apk" "dist/stremio-enhanced-android-$version-$abi.apk"
done
cd dist && sha256sum ./*.apk | sed 's# \./# #' > SHA256SUMS && cat SHA256SUMS
