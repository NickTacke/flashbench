import type { ChipFamily, Connection } from "./types.ts";

const CONNECTION_BY_VENDOR_ID = new Map<number, Connection>([
  [0x1a86, "usb-serial-chip"], // wch ch340
  [0x10c4, "usb-serial-chip"], // silicon labs cp210x
  [0x0403, "usb-serial-chip"], // ftdi
  [0x303a, "native-usb"], // espressif
]);

const VARIANT_NAME = /^ESP32[-_ ]?(S3|C3|C6)(?![A-Z0-9])/;

// package names esptool reports for the classic chip, such as ESP32-D0WD-V3,
// ESP32-D2WDQ5, ESP32-U4WDH and ESP32-PICO-D4
const CLASSIC_NAME = /^ESP32(?:$|[\s(]|-[DSU]\dWD|-PICO)/;

export function connectionFrom(vendorId: number): Connection | null {
  return CONNECTION_BY_VENDOR_ID.get(vendorId) ?? null;
}

export function chipFamilyFrom(name: string): ChipFamily | null {
  const normalized = name.trim().toUpperCase();

  const variant = VARIANT_NAME.exec(normalized);
  if (variant) {
    return `ESP32-${variant[1]}` as ChipFamily;
  }

  if (CLASSIC_NAME.test(normalized)) {
    return "ESP32";
  }

  return null;
}
