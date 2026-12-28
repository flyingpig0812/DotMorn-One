#!/usr/bin/env bash
# linuxdeploy's AppImage plugin normally downloads the moving "continuous"
# runtime during packaging. Fetch one reviewed asset up front and fail closed.
# AppImage/type2-runtime fedfad51acc2860b2916a1eef32ba4a500ff31ef, x86_64.
set -euo pipefail
dest=${1:?pass an empty staging directory}
test -d "$dest" && test ! -e "$dest/runtime-x86_64" || exit 1
tmp=$(mktemp "$dest/.runtime-XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
if [[ -n ${LDAI_RUNTIME_FILE:-} ]]; then
  test -f "$LDAI_RUNTIME_FILE"
  cp -- "$LDAI_RUNTIME_FILE" "$tmp"
else
  curl --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 15 --max-time 180 \
    -fsSL -H 'Accept: application/octet-stream' \
    https://api.github.com/repos/AppImage/type2-runtime/releases/assets/657374641 -o "$tmp"
fi
expected=617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46
if [[ "$(sha256sum < "$tmp" | cut -d' ' -f1)" != "$expected" ]]; then
  echo 'Unexpected AppImage x86_64 runtime. Check LDAI_RUNTIME_FILE and the reviewed asset.' >&2
  exit 1
fi
chmod 755 "$tmp"
mv -- "$tmp" "$dest/runtime-x86_64"
