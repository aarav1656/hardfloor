#!/bin/sh
# Copies the contracts under audit into this workspace, unchanged. Run before
# "cargo test" to audit the current code. "./sync.sh wasm" also builds the Wasm
# the cost tests measure.
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"
mkdir -p src headers/src
cp ../../contracts/puts/src/lib.rs src/lib.rs
for f in lib btc sim; do cp "../../contracts/headers/src/$f.rs" "headers/src/$f.rs"; done
cp ../../contracts/headers/Cargo.toml headers/Cargo.toml
shasum -a 256 src/lib.rs headers/src/lib.rs headers/src/btc.rs
if [ "${1:-}" = wasm ]; then
  for p in headers puts-audit-poc; do timeout 900 stellar contract build --package "$p"; done
fi
