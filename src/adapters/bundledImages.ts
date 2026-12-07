import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import buildInfo from "../../images/build-info.json" with { type: "json" };
import esp32 from "../../images/hello-world-esp32.bin" with { type: "file" };
import esp32c3 from "../../images/hello-world-esp32c3.bin" with { type: "file" };
import esp32c6 from "../../images/hello-world-esp32c6.bin" with { type: "file" };
import esp32s3 from "../../images/hello-world-esp32s3.bin" with { type: "file" };

const EMBEDDED_IMAGES: Record<string, string> = {
  "hello-world-esp32.bin": esp32,
  "hello-world-esp32s3.bin": esp32s3,
  "hello-world-esp32c3.bin": esp32c3,
  "hello-world-esp32c6.bin": esp32c6,
};

// a built flashbench holds the images inside itself, where esptool can't read
// them, so they are copied to the cache once per firmware version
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
