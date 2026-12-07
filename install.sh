#!/bin/sh
# Installs flashbench for macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/NickTacke/flashbench/main/install.sh | sh
set -eu

repository=NickTacke/flashbench
installDir=${FLASHBENCH_INSTALL_DIR:-$HOME/.local/bin}

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) target=darwin-arm64 ;;
  Darwin-x86_64) target=darwin-x64 ;;
  Linux-x86_64) target=linux-x64 ;;
  Linux-aarch64 | Linux-arm64) target=linux-arm64 ;;
  *)
    echo "flashbench has no build for $(uname -s) $(uname -m)" >&2
    exit 1
    ;;
esac

if command -v sha256sum >/dev/null; then
  sha256() { sha256sum "$1" | cut -d ' ' -f 1; }
else
  sha256() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
fi

workDir=$(mktemp -d)
trap 'rm -rf "$workDir"' EXIT

asset="flashbench-$target"
baseUrl="https://github.com/$repository/releases/latest/download"
echo "Downloading $asset"
curl -fL --progress-bar "$baseUrl/$asset" -o "$workDir/$asset"
curl -fsSL "$baseUrl/checksums.txt" -o "$workDir/checksums.txt"

expected=$(grep " $asset\$" "$workDir/checksums.txt" | cut -d ' ' -f 1)
if [ "$(sha256 "$workDir/$asset")" != "$expected" ]; then
  echo "checksum of $asset does not match checksums.txt" >&2
  exit 1
fi

mkdir -p "$installDir"
mv "$workDir/$asset" "$installDir/flashbench"
chmod 755 "$installDir/flashbench"
echo "Installed $("$installDir/flashbench" --version) in $installDir"

case ":$PATH:" in
  *":$installDir:"*) ;;
  *) echo "Add $installDir to your PATH to run flashbench from anywhere." ;;
esac

# serial ports on Linux belong to the dialout group (uucp on Arch)
if [ "$(uname -s)" = Linux ]; then
  for group in dialout uucp; do
    if getent group "$group" >/dev/null && ! id -nG | tr ' ' '\n' | grep -qx "$group"; then
      echo "To use serial ports: sudo usermod -aG $group \"\$USER\", then log out and in again."
      break
    fi
  done
fi
