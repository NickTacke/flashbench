import type { AvrKind, DfuKind } from "./boardKinds.ts";
import type { ChipFamily, ChipInfo, UsbPort } from "./types.ts";

export interface PortLister {
  listUsbPorts(): Promise<UsbPort[]>;
}

// readChip throws a FlashError of kind no-connection when no esp32 answers
export interface Esp32Flasher {
  readChip(port: UsbPort): Promise<ChipInfo>;
  writeImage(
    port: UsbPort,
    imagePath: string,
    onProgress: (fraction: number) => void,
  ): Promise<void>;
}

// readChip asks the kind's bootloader for the chip's signature, and throws a
// FlashError of kind no-connection when that bootloader doesn't answer
export interface AvrFlasher {
  readChip(port: UsbPort, kind: AvrKind): Promise<ChipInfo>;
  writeImage(
    port: UsbPort,
    kind: AvrKind,
    imagePath: string,
    onProgress: (fraction: number) => void,
  ): Promise<void>;
}

// finds the board by the usb serial number of its port. readChip checks that its
// sketch answers on a dfu interface, and throws a FlashError of kind no-connection
// when it doesn't
export interface DfuFlasher {
  readChip(port: UsbPort, kind: DfuKind): Promise<ChipInfo>;
  // asks the sketch to restart into its bootloader
  detach(port: UsbPort): Promise<void>;
  isInBootloader(port: UsbPort, kind: DfuKind): Promise<boolean>;
  // writes the image in the bootloader and leaves it, so the new sketch starts
  writeImage(
    port: UsbPort,
    kind: DfuKind,
    imagePath: string,
    onProgress: (fraction: number) => void,
  ): Promise<void>;
}

export type Flashers = { esptool: Esp32Flasher; avrdude: AvrFlasher; dfuUtil: DfuFlasher };

export type SerialReply = {
  // the first line that matched, or null when none came within the timeout
  line: string | null;
  // the last lines the board sent, oldest first, without empty ones
  heard: string[];
};

export interface SerialReader {
  // sends request every second until a line matches or timeoutMs has passed
  waitForLine(
    port: UsbPort,
    matches: (line: string) => boolean,
    request: string,
    timeoutMs: number,
  ): Promise<SerialReply>;
}

export interface ImageStore {
  helloWorldPath(family: ChipFamily): string;
}
