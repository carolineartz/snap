#!/usr/bin/env bash
# Run by .github/workflows/release.yml after electron-builder: zips Snap.app, attaches it to
# release v$VERSION (creating the release if there is none yet), then points Casks/snap.rb at
# it on main.
set -euo pipefail

: "${VERSION:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
tag="v$VERSION"
app=dist/mac-arm64/Snap.app
[ -d "$app" ] || { echo "no $app" >&2; exit 1; }
# A bundle whose signature no longer matches its contents opens as "damaged".
codesign --verify --deep --strict "$app"
# electron-builder signs ad-hoc when it can't find the identity. An ad-hoc designated requirement
# is the build's own hash, so Screen Recording would need allowing again after the upgrade.
requirement=$(codesign -d -r- "$app" 2>&1)
grep -q 'designated => .*certificate ' <<<"$requirement" ||
  { echo "Snap.app is not signed with ${SIGNING_IDENTITY:-the release identity}:" >&2; echo "$requirement" >&2; exit 1; }
echo "$requirement" | grep 'designated =>'
asset="Snap-${VERSION}-arm64.zip"
# ditto keeps the bundle's symlinks and code signature intact
ditto -c -k --keepParent "$app" "$asset"

if gh release view "$tag" >/dev/null 2>&1; then
  gh release upload "$tag" "$asset" --clobber
else
  gh release create "$tag" "$asset" --target "$GITHUB_SHA" --title "$tag" --generate-notes
fi
sha=$(shasum -a 256 "$asset" | cut -d' ' -f1)

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
# a push to main can land while this runs; start again from the new tip
for attempt in 1 2 3; do
  git fetch origin main
  git checkout -qf -B main origin/main
  sed -i '' \
    -e "s/^  version ['\"].*['\"]/  version '$VERSION'/" \
    -e "s/^  sha256 ['\"].*['\"]/  sha256 '$sha'/" \
    Casks/snap.rb
  grep -qx "  version '$VERSION'" Casks/snap.rb && grep -qx "  sha256 '$sha'" Casks/snap.rb ||
    { echo "sed patterns no longer match Casks/snap.rb" >&2; exit 1; }
  git diff --quiet Casks/snap.rb && { echo "Casks/snap.rb already points at $asset"; exit 0; }
  git commit -qm "Cask: snap $VERSION" Casks/snap.rb
  git push origin main && exit 0
  echo "push $attempt lost a race with main; retrying" >&2
done
exit 1
