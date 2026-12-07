#!/usr/bin/env bash
# Builds hello world for each chip into images/, with its own arduino-cli setup so
# an Arduino IDE install is left alone.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
sketch="$root/firmware/hello-world"
outputDir="$root/images"

coreIds=(esp32:esp32@3.3.13 arduino:avr@1.8.8 arduino:renesas_uno@1.6.0)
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
for coreId in "${coreIds[@]}"; do
  "${cli[@]}" core install "$coreId"
done

# image file, board with options; the S3, C3 and C6 print on their own usb too. The
# uno image also runs on a Nano and a 5 V Pro Mini, the leonardo one on a Pro Micro
builds=(
  "hello-world-esp32.bin esp32:esp32:esp32:FlashSize=4M,PartitionScheme=default"
  "hello-world-esp32s3.bin esp32:esp32:esp32s3:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
  "hello-world-esp32c3.bin esp32:esp32:esp32c3:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
  "hello-world-esp32c6.bin esp32:esp32:esp32c6:FlashSize=4M,PartitionScheme=default,CDCOnBoot=cdc"
  "hello-world-atmega328p.hex arduino:avr:uno"
  "hello-world-atmega2560.hex arduino:avr:mega:cpu=atmega2560"
  "hello-world-atmega32u4.hex arduino:avr:leonardo"
  "hello-world-ra4m1.bin arduino:renesas_uno:minima"
)

imageLines=()
for build in "${builds[@]}"; do
  read -r imageName fqbn <<<"$build"
  buildDir="$workDir/$imageName"
  image="$outputDir/$imageName"

  "${cli[@]}" compile --fqbn "$fqbn" --build-path "$buildDir" "$sketch"

  # avr boards take intel hex, the uno r4 the plain sketch that dfu-util writes,
  # an esp32 the merged image with its bootloader and partition table
  case $fqbn in
  arduino:avr:*)
    cp "$buildDir/hello-world.ino.hex" "$image"
    ;;
  arduino:renesas_uno:*)
    cp "$buildDir/hello-world.ino.bin" "$image"
    ;;
  *)
    cp "$buildDir/hello-world.ino.merged.bin" "$image"
    bun "$root/scripts/firmware.ts" trim "$image" "$buildDir/hello-world.ino.bin" "$buildDir/hello-world.ino.partitions.bin"
    ;;
  esac
  imageLines+=("    \"$imageName\": \"$fqbn\"")
done

sourceSha256=$(bun "$root/scripts/firmware.ts" hash)
cores=$(printf ', "%s"' "${coreIds[@]}")
images=$(printf ',\n%s' "${imageLines[@]}")
cat >"$outputDir/build-info.json" <<JSON
{
  "cores": [${cores:2}],
  "sourceSha256": "$sourceSha256",
  "images": {${images:1}
  }
}
JSON

ls -l "$outputDir"
