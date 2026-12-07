#!/usr/bin/env bash
# Builds hello world for each chip family into images/, with its own arduino-cli
# setup so an Arduino IDE install is left alone.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
sketch="$root/firmware/hello-world"
outputDir="$root/images"

coreId=esp32:esp32@3.3.13
boardManagerUrl=https://espressif.github.io/arduino-esp32/package_esp32_index.json
cliHome=${FLASHBENCH_CLI_HOME:-$HOME/.cache/flashbench-arduino}

if ! command -v arduino-cli >/dev/null; then
  echo "arduino-cli not found on PATH; see https://arduino.github.io/arduino-cli/latest/installation/" >&2
  exit 1
fi

workDir=$(mktemp -d)
trap 'rm -rf "$workDir"' EXIT

mkdir -p "$cliHome" "$outputDir"
configFile="$cliHome/arduino-cli.yaml"
cat >"$configFile" <<YAML
directories:
  data: $cliHome/data
  downloads: $cliHome/downloads
  user: $cliHome/user
board_manager:
  additional_urls:
    - $boardManagerUrl
YAML

cli=(arduino-cli --config-file "$configFile")
"${cli[@]}" core update-index
"${cli[@]}" core install "$coreId"

# family file name, board with options; the S3, C3 and C6 print on their own usb too
builds=(
  "esp32 esp32:FlashSize=4M,PartitionScheme=default"
  "esp32s3 esp32s3:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
  "esp32c3 esp32c3:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
  "esp32c6 esp32c6:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
)

imageLines=()
for build in "${builds[@]}"; do
  read -r family board <<<"$build"
  buildDir="$workDir/$family"
  image="$outputDir/hello-world-$family.bin"
  fqbn="esp32:esp32:$board"

  "${cli[@]}" compile --fqbn "$fqbn" --build-path "$buildDir" "$sketch"

  cp "$buildDir/hello-world.ino.merged.bin" "$image"
  node "$root/scripts/firmware.ts" trim "$image" "$buildDir/hello-world.ino.bin" "$buildDir/hello-world.ino.partitions.bin"
  imageLines+=("    \"hello-world-$family.bin\": \"$fqbn\"")
done

sourceSha256=$(node "$root/scripts/firmware.ts" hash)
images=$(printf ',\n%s' "${imageLines[@]}")
cat >"$outputDir/build-info.json" <<JSON
{
  "core": "$coreId",
  "sourceSha256": "$sourceSha256",
  "images": {${images:1}
  }
}
JSON

ls -l "$outputDir"
