# Snap

A floating screenshot app for the macOS menu bar: capture a region, pin it on screen above other windows, annotate it, tag it, and drag it out into other apps.

## Install

You need macOS on Apple Silicon and [Homebrew](https://brew.sh).

```sh
brew tap carolineartz/snap https://github.com/carolineartz/snap
brew trust carolineartz/snap
brew install --cask carolineartz/snap/snap
```

`brew upgrade --cask snap` updates it to the latest release. The cask also installs Homebrew's `ffmpeg`, which screen recording encodes with. Releases are signed with a self-signed certificate, not notarized; the cask clears the download quarantine so Snap opens normally.

**Screen Recording permission.** Snap captures the screen, so the first capture asks you to allow Snap under System Settings → Privacy & Security → Screen Recording; on an account without admin rights an admin has to allow it. Every release is signed with the same certificate, so the permission carries over to each upgrade. A `Snap.app` you built yourself is a different app to macOS, so allow the Homebrew one once after switching.

**Without admin rights.** Homebrew puts apps in `/Applications`, which only admins can write to. Put them in your own `~/Applications` instead, for this install and every later `brew upgrade`:

```sh
echo 'export HOMEBREW_CASK_OPTS="--appdir=~/Applications"' >> ~/.zprofile && source ~/.zprofile
brew install --cask carolineartz/snap/snap
```

or for one command only: `brew install --cask --appdir=~/Applications carolineartz/snap/snap`.

A `Snap.app` you copied into `/Applications` before stays there, since removing it from `/Applications` also needs an admin. Quit it and open `~/Applications/Snap.app`; both share the same settings and snaps (`~/Library/Application Support/snap`), and Spotlight lists both until an admin deletes the old one.

## Release

Set `package.json`'s version in a `Release vX.Y.Z` commit on `main`, then push its tag:

```sh
git tag vX.Y.Z && git push origin main vX.Y.Z
```

`.github/workflows/release.yml` builds `Snap.app` on GitHub's macOS runner, attaches `Snap-X.Y.Z-arm64.zip` to release `vX.Y.Z` (creating the release with generated notes if there is none yet; `gh release edit vX.Y.Z --notes-file …` replaces them), and commits the new version and checksum to `Casks/snap.rb`. Running the workflow by hand (Actions → Release → Run workflow) does the same for the version in `package.json` on the branch you pick, tagging that commit.

## Develop

```sh
pnpm install
pnpm dev
```

`pnpm package:macos` builds a DMG locally. See [AGENTS.md](AGENTS.md) for the architecture and the quality gate.
