import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { firstAppOffset, sourceHash, trimToAppEnd } from "../scripts/firmwareImages.ts";

function partitionEntry(type: number, offset: number): Uint8Array {
  const entry = new Uint8Array(32);
  const view = new DataView(entry.buffer);
  entry.set([0xaa, 0x50, type, 0x00]);
  view.setUint32(4, offset, true);

  return entry;
}

describe("firstAppOffset", () => {
  it("returns the offset of the first app partition", () => {
    const table = new Uint8Array(96).fill(0xff);
    table.set(partitionEntry(0x01, 0x9000), 0);
    table.set(partitionEntry(0x00, 0x10000), 32);

    assert.equal(firstAppOffset(table), 0x10000);
  });

  it("fails without an app partition", () => {
    const table = new Uint8Array(64).fill(0xff);
    table.set(partitionEntry(0x01, 0x9000), 0);

    assert.throws(() => firstAppOffset(table), /no app partition/);
  });
});

describe("trimToAppEnd", () => {
  const app = new Uint8Array([1, 2, 0xff]);

  it("cuts the merged image right after the app, keeping a trailing 0xFF", () => {
    const merged = new Uint8Array([9, 9, 1, 2, 0xff, 0xff, 0xff]);

    assert.deepEqual([...trimToAppEnd(merged, app, 2)], [9, 9, 1, 2, 0xff]);
  });

  it("fails when the app is not at the offset", () => {
    const merged = new Uint8Array([9, 9, 1, 3, 0xff, 0xff]);

    assert.throws(() => trimToAppEnd(merged, app, 2), /does not hold the app image/);
  });
});

describe("sourceHash", () => {
  it("changes with the sources and ignores other files", () => {
    const sketch = mkdtempSync(join(tmpdir(), "flashbench-"));
    mkdirSync(join(sketch, "src"));
    writeFileSync(join(sketch, "sketch.ino"), "void setup() {}");
    writeFileSync(join(sketch, "src/rows.h"), "#pragma once");
    const before = sourceHash(sketch);

    writeFileSync(join(sketch, "notes.txt"), "ignored");
    assert.equal(sourceHash(sketch), before);

    writeFileSync(join(sketch, "src/rows.h"), "#pragma once\n");
    assert.notEqual(sourceHash(sketch), before);
  });
});
