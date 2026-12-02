#!/usr/bin/env bash
# Makes the self-signed code-signing certificate that .github/workflows/release.yml signs Snap.app
# with, and stores it only as the repo secrets SNAP_SIGNING_P12 (base64) and SNAP_SIGNING_PASSWORD.
# Every release signed with the same certificate has the same designated requirement, so macOS
# keeps Snap's Screen Recording permission across upgrades. Running this again replaces the
# certificate: the next release then needs Screen Recording allowed again.
set -euo pipefail

repo=${REPO:-carolineartz/snap}
name='Snap Release'
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

# /usr/bin/openssl (LibreSSL) writes the legacy PKCS#12 encryption that `security import` reads.
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$name" \
  -addext 'keyUsage=critical,digitalSignature' \
  -addext 'extendedKeyUsage=critical,codeSigning' \
  -addext 'basicConstraints=critical,CA:false' \
  -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
password=$(/usr/bin/openssl rand -base64 24)
P12_PASSWORD=$password /usr/bin/openssl pkcs12 -export -inkey "$dir/key.pem" -in "$dir/cert.pem" \
  -name "$name" -passout env:P12_PASSWORD -out "$dir/signing.p12"

base64 -i "$dir/signing.p12" | gh secret set SNAP_SIGNING_P12 -R "$repo"
printf '%s' "$password" | gh secret set SNAP_SIGNING_PASSWORD -R "$repo"
echo "Stored '$name' ($(/usr/bin/openssl x509 -in "$dir/cert.pem" -noout -fingerprint -sha1 | cut -d= -f2)) in $repo's secrets"
