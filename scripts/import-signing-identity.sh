#!/usr/bin/env bash
# Run by .github/workflows/release.yml before electron-builder: puts the release signing identity
# (secrets SNAP_SIGNING_P12 and SNAP_SIGNING_PASSWORD, from scripts/create-signing-identity.sh) in a
# temporary keychain and trusts it for code signing. electron-builder only finds identities that
# `security find-identity -v` lists, and that leaves out an untrusted self-signed certificate.
set -euo pipefail

: "${SNAP_SIGNING_P12:?secret SNAP_SIGNING_P12 is not set; run scripts/create-signing-identity.sh}"
: "${SNAP_SIGNING_PASSWORD:?secret SNAP_SIGNING_PASSWORD is not set; run scripts/create-signing-identity.sh}"
: "${SIGNING_IDENTITY:?}" "${RUNNER_TEMP:?}"

keychain="$RUNNER_TEMP/signing.keychain-db"
keychain_password=$(uuidgen)
p12="$RUNNER_TEMP/signing.p12"
cert="$RUNNER_TEMP/signing.pem"
trap 'rm -f "$p12"' EXIT

printf '%s' "$SNAP_SIGNING_P12" | base64 --decode > "$p12"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$p12" -k "$keychain" -P "$SNAP_SIGNING_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
# shellcheck disable=SC2046 # keychain paths have no spaces on the runner
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')

security find-certificate -c "$SIGNING_IDENTITY" -p "$keychain" > "$cert"
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$cert"
security find-identity -v -p codesigning "$keychain" | grep -F "\"$SIGNING_IDENTITY\""
