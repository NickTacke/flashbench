import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ImageStore } from "../core/ports.ts";
import type { ChipFamily } from "../core/types.ts";

const FILE_NAME_BY_FAMILY: Record<ChipFamily, string> = {
  ESP32: "hello-world-esp32.bin",
  "ESP32-S3": "hello-world-esp32s3.bin",
  "ESP32-C3": "hello-world-esp32c3.bin",
  "ESP32-C6": "hello-world-esp32c6.bin",
  ATmega328P: "hello-world-atmega328p.hex",
  ATmega2560: "hello-world-atmega2560.hex",
  RA4M1: "hello-world-ra4m1.bin",
};

// esp32 images are merged images written at 0x0, avr images intel hex, the ra4m1
// image the plain sketch; see firmware/README.md for what they must do
export function createImageStore(imageDirectory: string): ImageStore {
  return {
    helloWorldPath(family: ChipFamily) {
      return join(imageDirectory, FILE_NAME_BY_FAMILY[family]);
    },
  };
}

export function missingImages(store: ImageStore): string[] {
  const families = Object.keys(FILE_NAME_BY_FAMILY) as ChipFamily[];
  const paths = families.map((family) => store.helloWorldPath(family));

  return paths.filter((path) => !existsSync(path));
}
