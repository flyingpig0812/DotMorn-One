#!/usr/bin/env bash
# Run from the checkout root on a Linux x64 runner after npm run bootstrap.
# Only the container installs OS packages. Use the runner's Node and Rust
# toolchains, not its libc, native libraries or previously built release files.
set -euo pipefail
test "$(uname -m)" = x86_64
test -f apps/desktop/package-lock.json
test -d apps/desktop/node_modules
test "$(id -u)" != 0
node_root=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
rust_root=$(rustc --print sysroot)
test -x "$node_root/bin/npm"
test -x "$rust_root/bin/cargo"
mkdir -p target/jammy-cargo
dest=$(mktemp -d "$PWD/target/linux-22.04-XXXXXXXX")
bash tools/linux/prepare-runtime.sh "$dest"
docker run --rm --init \
  --mount "type=bind,src=$PWD,dst=/work" \
  --mount "type=bind,src=$node_root,dst=/opt/node,readonly" \
  --mount "type=bind,src=$rust_root,dst=/opt/rust,readonly" \
  --env "BUILD_UID=$(id -u)" --env "BUILD_GID=$(id -g)" \
  --env CARGO_HOME=/work/target/jammy-cargo \
  --env "CARGO_TARGET_DIR=/work/target/$(basename "$dest")" \
  --env "LDAI_RUNTIME_FILE=/work/target/$(basename "$dest")/runtime-x86_64" \
  --env DOTMORN_UPDATE_PUBLIC_KEY \
  --env APPIMAGE_EXTRACT_AND_RUN=1 --env NO_STRIP=1 --env CI=true \
  --workdir /work ubuntu:22.04 bash -euc '
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y --no-install-recommends \
      ca-certificates curl file git build-essential binutils cmake pkg-config util-linux passwd \
      libssl-dev libdbus-1-dev libglib2.0-dev libgdk-pixbuf2.0-bin \
      libwebkit2gtk-4.1-dev libayatana-appindicator3-dev libxdo-dev libgtk-3-dev \
      librsvg2-dev librsvg2-bin librsvg2-common libfuse2 patchelf wget xdg-utils desktop-file-utils \
      gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
      gstreamer1.0-tools libglib2.0-bin python3
    useradd --create-home --uid "$BUILD_UID" builder
    export PATH="/opt/rust/bin:/opt/node/bin:$PATH" HOME=/home/builder
    exec setpriv --reuid="$BUILD_UID" --regid="$BUILD_GID" --clear-groups npm run package:linux
  '
echo "Linux packages: $dest/release/bundle"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  echo "bundle=$dest/release/bundle" >> "$GITHUB_OUTPUT"
fi
