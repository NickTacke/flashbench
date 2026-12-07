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

export interface SerialReader {
  // sends request every second and resolves with the first line that matches,
  // or null after timeoutMs
  waitForLine(
    port: UsbPort,
    matches: (line: string) => boolean,
    request: string,
    timeoutMs: number,
  ): Promise<string | null>;
}

export interface ImageStore {
  helloWorldPath(family: ChipFamily): string;
}
