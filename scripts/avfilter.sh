#!/usr/bin/env bash
# FFmpeg's filter library with the filters Clear speech uses (ClearSpeech.kt). libmpv's own copy comes without any, so this one
# takes its place: the same version of FFmpeg, from its own repository, and nothing else of it.
# usage: ANDROID_NDK_ROOT=... scripts/avfilter.sh [abi...]   makes app/build/avfilter/<abi>/libavfilter.so
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_NDK_ROOT:?where the Android NDK is}"
TAG=n9.0.2 COMMIT=946fcce07b6dcd0331c8cc609192aeff5e1924f8   # v_ffmpeg of the libmpv in gradle/libs.versions.toml: change them together
FILTERS=abuffer,abuffersink,acompressor,adelay,aformat,alimiter,amerge,amix,anull,aresample,arnndn,asetpts,asplit,buffer,buffersink,dialoguenhance,format,null,pan,scale
out=$PWD/app/build/avfilter src=$PWD/app/build/ffmpeg
tools=$(echo "$ANDROID_NDK_ROOT"/toolchains/llvm/prebuilt/*/bin)
mkdir -p app/build
[ -d "$src" ] || git clone -q --depth 1 -b "$TAG" https://github.com/FFmpeg/FFmpeg.git "$src"
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "FFmpeg $TAG isn't what it was" >&2; exit 1; }
for abi in "${@:-arm64-v8a armeabi-v7a x86_64}"; do for abi in $abi; do
    case $abi in
        arm64-v8a) arch=aarch64 cpu=armv8-a cc=aarch64-linux-android26 more= ;;
        armeabi-v7a) arch=arm cpu=armv7-a cc=armv7a-linux-androideabi26 more="-mfpu=neon" ;;
        x86_64) arch=x86_64 cpu=generic cc=x86_64-linux-android26 more= ;;
        *) echo "unknown: $abi" >&2; exit 1 ;;
    esac
    rm -rf "$src/_$abi" && mkdir "$src/_$abi" && cd "$src/_$abi"
    ../configure --target-os=android --enable-cross-compile --arch=$arch --cpu=$cpu --cc="$tools/$cc-clang" --cxx="$tools/$cc-clang++" \
        --ar="$tools/llvm-ar" --nm="$tools/llvm-nm" --ranlib="$tools/llvm-ranlib" --strip="$tools/llvm-strip" \
        --extra-cflags="$more" --extra-ldflags="-Wl,-z,max-page-size=16384" --enable-pic \
        --disable-static --enable-shared --enable-gpl --enable-version3 --disable-autodetect --disable-doc --disable-programs --disable-network \
        --disable-everything --enable-filter=$FILTERS --disable-vulkan > configure.log || { tail -20 configure.log ffbuild/config.log; exit 1; }
    make -j"$(nproc)" libavfilter/libavfilter.so > make.log 2>&1 || { tail -30 make.log; exit 1; }
    mkdir -p "$out/$abi" && "$tools/llvm-strip" --strip-unneeded -o "$out/$abi/libavfilter.so" libavfilter/libavfilter.so
    cd - > /dev/null
    for f in ${FILTERS//,/ }; do strings -n 3 "$out/$abi/libavfilter.so" | grep -qx "$f" || { echo "$f is missing" >&2; exit 1; }; done
    "$tools/llvm-readelf" -d "$out/$abi/libavfilter.so" | grep -E "NEEDED|SONAME"; ls -l "$out/$abi/libavfilter.so"
done; done
