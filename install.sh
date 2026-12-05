#!/bin/sh
# Installs wtree Cloud: downloads the `wtree-cloud` command for this server and runs `wtree-cloud install`.
# On a server that already runs wtree Cloud it only replaces the command; run `wtree-cloud update` then.
#
#   curl -fsSL https://github.com/w3panel/w3panel-installer/releases/latest/download/install.sh | sudo sh
#
# Pass installer options after `-s --`, e.g. `| sudo sh -s -- --version v0.31.6`.
# Set W3PANEL_INSTALLER_VERSION to pin an installer release (default: latest).
#
# Keep this POSIX sh: it runs as `curl ... | sh`, and sh is dash on Debian/Ubuntu.
set -eu

REPO="w3panel/w3panel-installer"
BIN_DIR="/usr/local/bin"

fail() {
    printf 'Error: %s\n' "$1" >&2
    exit 1
}

[ "$(uname -s)" = "Linux" ] || fail "wtree Cloud installs on Linux servers only."
[ "$(id -u)" = "0" ] || fail "Run this as root, e.g. with: curl ... | sudo sh"
command -v curl >/dev/null 2>&1 || fail "curl is required."

case "$(uname -m)" in
    x86_64 | amd64) arch="x64" ;;
    aarch64 | arm64) arch="arm64" ;;
    *) fail "Unsupported CPU architecture: $(uname -m). wtree Cloud supports x86_64 and arm64." ;;
esac

if [ -n "${W3PANEL_INSTALLER_VERSION:-}" ]; then
    base="https://github.com/$REPO/releases/download/$W3PANEL_INSTALLER_VERSION"
else
    base="https://github.com/$REPO/releases/latest/download"
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

file="wtree-cloud-linux-$arch"
printf 'Downloading the wtree Cloud installer (%s)...\n' "$arch"
curl -fsSL "$base/$file" -o "$tmp/$file" || fail "Could not download $base/$file"
curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "Could not download $base/SHA256SUMS"

expected=$(grep " $file\$" "$tmp/SHA256SUMS" | cut -d' ' -f1)
[ -n "$expected" ] || fail "No checksum for $file in SHA256SUMS"
if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$tmp/$file" | cut -d' ' -f1)
else
    actual=$(shasum -a 256 "$tmp/$file" | cut -d' ' -f1)
fi
[ "$expected" = "$actual" ] || fail "Checksum mismatch for $file; the download may be corrupted."

install -m 0755 "$tmp/$file" "$BIN_DIR/wtree-cloud"
# Servers set up before the rename, and scripts written for them, call `w3panel`.
ln -sf wtree-cloud "$BIN_DIR/w3panel"
printf 'Installed %s/wtree-cloud (also available as w3panel)\n' "$BIN_DIR"

if command -v docker >/dev/null 2>&1 && docker service inspect w3panel >/dev/null 2>&1; then
    printf 'wtree Cloud is already installed here, so only the command was updated.\n'
    printf 'Run `wtree-cloud update` to update the panel.\n'
    exit 0
fi

exec "$BIN_DIR/wtree-cloud" install "$@"
