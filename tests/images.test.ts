import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unpackBundledImages } from "../src/adapters/bundledImages.ts";

const IMAGES = join(import.meta.dirname, "../images");

describe("bundled images", () => {
  test("unpacks every hello world image, the avr ones too", async () => {
    const imageDir = await unpackBundledImages(mkdtempSync(join(tmpdir(), "flashbench-")));
    const images = readdirSync(IMAGES).filter((name) => name.startsWith("hello-world-"));

    assert.deepEqual(readdirSync(imageDir).sort(), images.sort());
    for (const name of ["hello-world-atmega328p.hex", "hello-world-atmega2560.hex"]) {
      assert.deepEqual(readFileSync(join(imageDir, name)), readFileSync(join(IMAGES, name)));
    }
  });
});
