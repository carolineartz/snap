cask 'snap' do
  version '0.5.1'
  sha256 '0000000000000000000000000000000000000000000000000000000000000000'

  # .github/workflows/release.yml rewrites version and sha256 on every release.
  url "https://github.com/carolineartz/snap/releases/download/v#{version}/Snap-#{version}-arm64.zip"
  name 'Snap'
  desc 'Floating screenshots in the menu bar: pin, annotate, tag and drag them out'
  homepage 'https://github.com/carolineartz/snap'

  depends_on arch: :arm64
  # Screen recording encodes MP4 and GIF with Homebrew's ffmpeg.
  depends_on formula: 'ffmpeg'

  app 'Snap.app'

  postflight_steps do
    # Ad-hoc signed, not notarized: clear the download quarantine so Gatekeeper opens it.
    run '/usr/bin/xattr', args: ['-dr', 'com.apple.quarantine', '{{appdir}}/Snap.app']
  end

  uninstall quit: 'com.carolineartz.snap'

  zap trash: [
    '~/Library/Application Support/snap',
    '~/Library/Logs/snap',
    '~/Library/Preferences/com.carolineartz.snap.plist'
  ]
end
