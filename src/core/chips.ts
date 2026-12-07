import type { AvrChip, ChipFamily } from "./types.ts";

const VARIANT_NAME = /^ESP32[-_ ]?(S3|C3|C6)(?![A-Z0-9])/;

// package names esptool reports for the classic chip, such as ESP32-D0WD-V3,
// ESP32-D2WDQ5, ESP32-U4WDH and ESP32-PICO-D4
const CLASSIC_NAME = /^ESP32(?:$|[\s(]|-[DSU]\dWD|-PICO)/;

const AVR_CHIPS: readonly AvrChip[] = ["ATmega328P", "ATmega2560"];

export function chipFamilyFrom(name: string): ChipFamily | null {
  const normalized = name.trim().toUpperCase();

  const variant = VARIANT_NAME.exec(normalized);
  if (variant) {
    return `ESP32-${variant[1]}` as ChipFamily;
  }

  if (CLASSIC_NAME.test(normalized)) {
    return "ESP32";
  }

  return AVR_CHIPS.find((chip) => chip.toUpperCase() === normalized) ?? null;
}
