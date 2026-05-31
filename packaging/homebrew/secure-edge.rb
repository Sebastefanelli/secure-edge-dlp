# Homebrew cask for Secure Edge (Apple Silicon).
#
# Install directly:
#   brew install --cask ./packaging/homebrew/secure-edge.rb
# Or via a tap once published (see packaging/README.md):
#   brew install --cask ShieldNet-360/tap/secure-edge
#
# NOTE: builds are not yet Apple Developer ID notarized. Until then macOS
# Gatekeeper may block the app; see the caveats below.
cask "secure-edge" do
  version "1.0.0"
  sha256 "54c3a79493b04aac7f82a72e8916ff694156d2e8c144c1507a9fbd2e9800938d"

  url "https://github.com/ShieldNet-360/secure-edge-dlp/releases/download/v#{version}/Secure.Edge-#{version}-arm64.dmg",
      verified: "github.com/ShieldNet-360/secure-edge-dlp/"
  name "Secure Edge"
  desc "Privacy-first, open-source AI Data Leakage Prevention agent"
  homepage "https://github.com/ShieldNet-360/secure-edge-dlp"

  depends_on arch:  :arm64
  depends_on macos: ">= :big_sur"

  app "Secure Edge.app"

  uninstall quit: "com.shieldnet.secure-edge"

  zap trash: [
    "~/.secure-edge",
    "~/Library/Application Support/secure-edge",
  ]

  caveats <<~EOS
    Secure Edge builds are not yet Apple notarized. If macOS blocks the app
    with "cannot be opened because the developer cannot be verified":

      xattr -cr "/Applications/Secure Edge.app"

    Verify the download first (recommended):
      gh attestation verify "$(brew --cache)/--secure-edge--#{version}-arm64.dmg" \\
        --repo ShieldNet-360/secure-edge-dlp
  EOS
end
