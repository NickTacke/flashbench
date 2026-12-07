import type { UsbDevice } from "./types.ts";

// a usb serial chip can sit on any of these boards; esp32 boards are most of
// the stock, so they go first
const USB_SERIAL_CHIP: UsbDevice = {
  connection: "usb-serial-chip",
  boardKinds: ["esp32", "uno", "nano-old", "mega"],
};

const DEVICE_BY_VENDOR_ID = new Map<number, UsbDevice>([
  [0x1a86, USB_SERIAL_CHIP], // wch ch340
  [0x10c4, USB_SERIAL_CHIP], // silicon labs cp210x
  [0x0403, USB_SERIAL_CHIP], // ftdi
  [0x303a, { connection: "native-usb", boardKinds: ["esp32"] }], // espressif
]);

// an arduino's own usb serial chip (an atmega16u2) names the board
const ARDUINO_UNO: UsbDevice = { connection: "usb-serial-chip", boardKinds: ["uno"] };
const ARDUINO_MEGA: UsbDevice = { connection: "usb-serial-chip", boardKinds: ["mega"] };
// the uno r4's own usb: its port goes away while its bootloader takes the sketch
const ARDUINO_UNO_R4: UsbDevice = { connection: "native-usb", boardKinds: ["uno-r4"] };

// from boards.txt in arduino:avr 1.8.8: arduino.cc ids are 2341, arduino.org ones 2a03
const DEVICE_BY_USB_ID = new Map<string, UsbDevice>([
  ["2341:0043", ARDUINO_UNO],
  ["2341:0001", ARDUINO_UNO],
  ["2a03:0043", ARDUINO_UNO],
  ["2341:0243", ARDUINO_UNO],
  ["2341:006a", ARDUINO_UNO],
  ["2341:0010", ARDUINO_MEGA],
  ["2341:0042", ARDUINO_MEGA],
  ["2a03:0010", ARDUINO_MEGA],
  ["2a03:0042", ARDUINO_MEGA],
  ["2341:0210", ARDUINO_MEGA],
  ["2341:0242", ARDUINO_MEGA],
  ["2341:003f", ARDUINO_MEGA], // mega adk
  ["2341:0044", ARDUINO_MEGA],
  ["2a03:003f", ARDUINO_MEGA],
  ["2a03:0044", ARDUINO_MEGA],
  ["2341:0069", ARDUINO_UNO_R4], // from boards.txt in arduino:renesas_uno 1.6.0
]);

// such as "2341:0069", as dfu-util and boards.txt write it
export function usbIdKey(vendorId: number, productId: number): string {
  const hex = (id: number) => id.toString(16).padStart(4, "0");

  return `${hex(vendorId)}:${hex(productId)}`;
}

// null for a usb device flashbench can't test, so its port is left alone
export function usbDeviceFor(vendorId: number, productId: number): UsbDevice | null {
  const byUsbId = DEVICE_BY_USB_ID.get(usbIdKey(vendorId, productId));

  return byUsbId ?? DEVICE_BY_VENDOR_ID.get(vendorId) ?? null;
}
