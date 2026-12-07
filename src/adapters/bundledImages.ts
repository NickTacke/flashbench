import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import buildInfo from "../../images/build-info.json" with { type: "json" };
import atmega32u4 from "../../images/hello-world-atmega32u4.hex" with { type: "file" };
import atmega328p from "../../images/hello-world-atmega328p.hex" with { type: "file" };
import atmega2560 from "../../images/hello-world-atmega2560.hex" with { type: "file" };
import esp32 from "../../images/hello-world-esp32.bin" with { type: "file" };
import esp32c3 from "../../images/hello-world-esp32c3.bin" with { type: "file" };
import esp32c6 from "../../images/hello-world-esp32c6.bin" with { type: "file" };
import esp32s3 from "../../images/hello-world-esp32s3.bin" with { type: "file" };
import ra4m1 from "../../images/hello-world-ra4m1.bin" with { type: "file" };

const EMBEDDED_IMAGES: Record<string, string> = {
  "hello-world-esp32.bin": esp32,
  "hello-world-esp32s3.bin": esp32s3,
  "hello-world-esp32c3.bin": esp32c3,
  "hello-world-esp32c6.bin": esp32c6,
  "hello-world-atmega328p.hex": atmega328p,
  "hello-world-atmega2560.hex": atmega2560,
  "hello-world-atmega32u4.hex": atmega32u4,
  "hello-world-ra4m1.bin": ra4m1,
};

// a built flashbench holds the images inside itself, where esptool, avrdude and
// dfu-util can't read them, so they are copied to the cache once per firmware version
export async function unpackBundledImages(cacheDir: string): Promise<string> {
  const imageDir = join(cacheDir, `images-${buildInfo.sourceSha256.slice(0, 12)}`);
  mkdirSync(imageDir, { recursive: true });

  for (const [fileName, embeddedPath] of Object.entries(EMBEDDED_IMAGES)) {
    const target = join(imageDir, fileName);
    if (!existsSync(target)) {
      await Bun.write(target, Bun.file(embeddedPath));
    }
  }

  return imageDir;
}
