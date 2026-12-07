import type { ChipFamily, ChipInfo, UsbPort } from "./types.ts";

export interface PortLister {
  listUsbPorts(): Promise<UsbPort[]>;
}

export interface Esp32Flasher {
  readChip(port: UsbPort): Promise<ChipInfo>;
  writeImage(
    port: UsbPort,
    imagePath: string,
    onProgress: (fraction: number) => void,
  ): Promise<void>;
}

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
