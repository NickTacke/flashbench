import { readdirSync } from "node:fs";
import type { PortLister } from "../core/ports.ts";
import type { Connection, UsbPort } from "../core/types.ts";

// usb serial device names on macOS and Linux; the usb modem ones are a chip's own usb
const USB_SERIAL_CHIP_NAME = /^(cu\.(usbserial|wchusbserial|SLAB_USBtoUART)|ttyUSB)/;
const NATIVE_USB_NAME = /^(cu\.usbmodem|ttyACM)/;

export function usbPortsIn(deviceNames: string[]): UsbPort[] {
  return deviceNames.flatMap((name) => {
    const connection = connectionOfDevice(name);

    return connection === null ? [] : [{ address: `/dev/${name}`, connection }];
  });
}

function connectionOfDevice(name: string): Connection | null {
  if (USB_SERIAL_CHIP_NAME.test(name)) {
    return "usb-serial-chip";
  }

  if (NATIVE_USB_NAME.test(name)) {
    return "native-usb";
  }

  return null;
}

// on macOS and Linux the device names in /dev say which ports there are and how
// the board is connected, without starting a process
export function createDevPortLister(): PortLister {
  return { listUsbPorts: async () => usbPortsIn(readdirSync("/dev")) };
}
