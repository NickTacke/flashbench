import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { type RunDeps, testBoard } from "../src/core/boardRun.ts";
import { type ChipInfo, FlashError, type UsbPort } from "../src/core/types.ts";

const port: UsbPort = {
  address: "/dev/cu.usbserial-110",
  device: { connection: "usb-serial-chip", boardKinds: ["esp32"] },
};
const chip: ChipInfo = {
  name: "ESP32-D0WD-V3",
  family: "ESP32",
  mac: "aa:bb:cc:dd:ee:ff",
  flashBytes: 4194304,
};
const CHIP_ROW = "  Chip    ESP32-D0WD-V3";

type Overrides = {
  chip?: ChipInfo | Error;
  chipRow?: string | null;
  heard?: string[];
  writeError?: Error;
};

function fakeDeps(overrides: Overrides = {}) {
  const written: string[] = [];
  const requests: string[] = [];
  const deps: RunDeps = {
    now: () => new Date("2026-12-07T09:00:00Z"),
    images: { helloWorldPath: (family) => `hello-${family}.bin` },
    flasher: {
      async readChip() {
        if (overrides.chip instanceof Error) {
          throw overrides.chip;
        }

        return overrides.chip ?? chip;
      },
      async writeImage(_port, imagePath, onProgress) {
        if (overrides.writeError !== undefined) {
          throw overrides.writeError;
        }

        onProgress(0.5);
        onProgress(1);
        written.push(imagePath);
      },
    },
    serial: {
      async waitForLine(_port, _matches, request) {
        requests.push(request);
        const line = overrides.chipRow === undefined ? CHIP_ROW : overrides.chipRow;

        return { line, heard: overrides.heard ?? (line === null ? [] : [line]) };
      },
    },
  };

  return { deps, written, requests };
}

describe("testBoard", () => {
  test("writes hello world and passes a board that answers with its chip", async () => {
    const { deps, written, requests } = fakeDeps();
    const steps: string[] = [];

    const run = await testBoard(port, deps, (next) => steps.push(next.step));

    assert.equal(run.step, "passed");
    assert.deepEqual(run.report, { chip: "ESP32-D0WD-V3" });
    assert.deepEqual(run.finishedAt, new Date("2026-12-07T09:00:00Z"));
    assert.deepEqual(written, ["hello-ESP32.bin"]);
    assert.deepEqual(requests, ["info"]);
    assert.deepEqual([...new Set(steps)], ["identify", "write", "check", "passed"]);
  });

  test("fails a board that stays silent after the write", async () => {
    const { deps } = fakeDeps({ chipRow: null });

    const run = await testBoard(port, deps, () => {});

    assert.deepEqual(run.problems, ["no-output"]);
  });

  test("names a board that restarts over and over after the write, with the reason", async () => {
    const bootCycle = [
      "rst:0x3 (SW_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)",
      "entry 0x4008059c",
      "E (56) flash_parts: partition 0 invalid magic number 0xffff",
      "E (57) boot: Failed to verify partition table",
      "E (57) boot: load partition table error!",
    ];
    const { deps } = fakeDeps({ chipRow: null, heard: [...bootCycle, ...bootCycle] });

    const run = await testBoard(port, deps, () => {});

    assert.equal(run.step, "failed");
    assert.deepEqual(run.problems, ["boot-loop"]);
    assert.equal(run.detail, "load partition table error");
  });

  test("fails a board that names another chip", async () => {
    const { deps } = fakeDeps({ chipRow: "  Chip    ESP32-S3" });

    const run = await testBoard(port, deps, () => {});

    assert.deepEqual(run.problems, ["chip-mismatch"]);
  });

  test("fails a chip it has no image for, without writing", async () => {
    const { deps, written } = fakeDeps({ chip: { ...chip, name: "ESP32-S2", family: null } });

    const run = await testBoard(port, deps, () => {});

    assert.deepEqual(run.problems, ["unknown-chip"]);
    assert.deepEqual(written, []);
  });

  test("names a busy port and a board that does not answer esptool", async () => {
    const busy = fakeDeps({ chip: new FlashError("port-busy", "busy") }).deps;
    const silent = fakeDeps({ chip: new FlashError("no-connection", "no data") }).deps;

    assert.deepEqual((await testBoard(port, busy, () => {})).problems, ["port-busy"]);
    assert.deepEqual((await testBoard(port, silent, () => {})).problems, ["no-connection"]);
  });

  test("names a write that fails", async () => {
    const { deps } = fakeDeps({ writeError: new FlashError("other", "No more data") });

    const run = await testBoard(port, deps, () => {});

    assert.deepEqual(run.problems, ["write-failed"]);
    assert.equal(run.detail, "No more data");
  });
});
