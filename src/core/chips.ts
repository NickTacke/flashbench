import type { AvrChip, ChipFamily, RenesasChip } from "./types.ts";

const VARIANT_NAME = /^ESP32[-_ ]?(S3|C3|C6)(?![A-Z0-9])/;

// package names esptool reports for the classic chip, such as ESP32-D0WD-V3,
// ESP32-D2WDQ5, ESP32-U4WDH and ESP32-PICO-D4
const CLASSIC_NAME = /^ESP32(?:$|[\s(]|-[DSU]\dWD|-PICO)/;

const AVR_CHIPS: readonly AvrChip[] = ["ATmega328P", "ATmega2560"];

// a renesas part number names its family after R7F, as R7FA4M1AB3CFM does RA4M1
const RENESAS_NAME = /^R(?:7F)?(A\d[A-Z]\d)/;
const RENESAS_CHIPS: readonly RenesasChip[] = ["RA4M1"];

export function chipFamilyFrom(name: string): ChipFamily | null {
  const normalized = name.trim().toUpperCase();

  const variant = VARIANT_NAME.exec(normalized);
  if (variant) {
    return `ESP32-${variant[1]}` as ChipFamily;
  }

  if (CLASSIC_NAME.test(normalized)) {
    return "ESP32";
  }

  const renesas = RENESAS_NAME.exec(normalized);
  if (renesas) {
    return RENESAS_CHIPS.find((chip) => chip === `R${renesas[1]}`) ?? null;
  }

  return AVR_CHIPS.find((chip) => chip.toUpperCase() === normalized) ?? null;
}
