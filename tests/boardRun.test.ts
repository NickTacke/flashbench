import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { type BoardKind, candidateKinds } from "../src/core/boardKinds.ts";
import { type RunDeps, testBoard } from "../src/core/boardRun.ts";
import { type BoardKindId, type ChipInfo, FlashError, type UsbPort } from "../src/core/types.ts";

const SERIAL_CHIP_KINDS = ["esp32", "uno", "nano-old", "mega"] as const;
const port: UsbPort = {
  address: "/dev/cu.usbserial-110",
  location: "1-1",
  serialNumber: null,
  device: { connection: "usb-serial-chip", boardKinds: SERIAL_CHIP_KINDS },
};
const chip: ChipInfo = {
  name: "ESP32-D0WD-V3",
  family: "ESP32",
  mac: "aa:bb:cc:dd:ee:ff",
  flashBytes: 4194304,
};
const atmega328p: ChipInfo = {
  name: "ATmega328P",
  family: "ATmega328P",
  mac: "",
  flashBytes: null,
};
const CHIP_ROW = "  Chip    ESP32-D0WD-V3";

type Overrides = {
  // what each kind's probe finds; a kind left out gets no answer
  answers?: Partial<Record<BoardKindId, ChipInfo | Error>>;
  chipRow?: string | null;
  heard?: string[];
  writeError?: Error;
};

function fakeDeps(overrides: Overrides = {}) {
  const probed: BoardKindId[] = [];
  const written: string[] = [];
  const requests: string[] = [];
  const answers = overrides.answers ?? { esp32: chip };

  const probe = async (kind: BoardKindId) => {
    probed.push(kind);
    const answer = answers[kind] ?? new FlashError("no-connection", `no ${kind} answered`);
    if (answer instanceof Error) {
      throw answer;
    }

    return answer;
  };
  const write = async (imagePath: string, onProgress: (fraction: number) => void) => {
    if (overrides.writeError !== undefined) {
      throw overrides.writeError;
    }

    onProgress(0.5);
    onProgress(1);
    written.push(imagePath);
  };

  const deps: RunDeps = {
    now: () => new Date("2026-12-07T09:00:00Z"),
    images: { helloWorldPath: (family) => `hello-${family}` },
    flashers: {
      esptool: {
        readChip: () => probe("esp32"),
        writeImage: (_port, imagePath, onProgress) => write(imagePath, onProgress),
      },
      avrdude: {
        readChip: (_port, kind) => probe(kind.id),
        writeImage: (_port, _kind, imagePath, onProgress) => write(imagePath, onProgress),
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

  return { deps, probed, written, requests };
}

const newBatchKinds: BoardKind[] = candidateKinds(SERIAL_CHIP_KINDS, null);

function runBoard(deps: RunDeps, kinds = newBatchKinds) {
  return testBoard(port, kinds, deps, () => {});
}

describe("testBoard", () => {
  test("writes hello world and passes a board that answers with its chip", async () => {
    const { deps, written, requests } = fakeDeps();
    const steps: string[] = [];

    const run = await testBoard(port, newBatchKinds, deps, (next) => steps.push(next.step));

    assert.equal(run.step, "passed");
    assert.equal(run.kind, "esp32");
    assert.deepEqual(run.report, { chip: "ESP32-D0WD-V3" });
    assert.deepEqual(run.finishedAt, new Date("2026-12-07T09:00:00Z"));
    assert.deepEqual(written, ["hello-ESP32"]);
    assert.deepEqual(requests, ["info"]);
    assert.deepEqual([...new Set(steps)], ["identify", "write", "check", "passed"]);
  });

  test("identifies an avr board by the first kind that answers, and passes it", async () => {
    const { deps, probed, written } = fakeDeps({
      answers: { "nano-old": atmega328p },
      chipRow: "  Chip    ATmega328P",
    });

    const run = await runBoard(deps);

    assert.deepEqual(probed, ["esp32", "uno", "nano-old"]);
    assert.equal(run.kind, "nano-old");
    assert.equal(run.chip?.name, "ATmega328P");
    assert.deepEqual(written, ["hello-ATmega328P"]);
    assert.equal(run.step, "passed");
  });

  test("tries the kinds in the order given, so the last passed kind costs nothing extra", async () => {
    const { deps, probed } = fakeDeps({
      answers: { uno: atmega328p },
      chipRow: "  Chip ATmega328P",
    });

    await runBoard(deps, candidateKinds(SERIAL_CHIP_KINDS, "uno"));

    assert.deepEqual(probed, ["uno"]);
  });

  test("stops at a busy port without trying other kinds", async () => {
    const { deps, probed } = fakeDeps({ answers: { esp32: new FlashError("port-busy", "busy") } });

    const run = await runBoard(deps);

    assert.deepEqual(probed, ["esp32"]);
    assert.deepEqual(run.problems, ["port-busy"]);
  });

  test("names the likeliest kind's reason when no kind answers", async () => {
    const { deps, probed } = fakeDeps({ answers: {} });

    const run = await runBoard(deps);

    assert.deepEqual(probed, ["esp32", "uno", "nano-old", "mega"]);
    assert.equal(run.kind, null);
    assert.deepEqual(run.problems, ["no-connection"]);
    assert.equal(run.detail, "no esp32 answered");
  });

  test("fails a board that stays silent after the write", async () => {
    const { deps } = fakeDeps({ chipRow: null });

    const run = await runBoard(deps);

    assert.deepEqual(run.problems, ["no-output"]);
  });

  test("fails an avr board that stays silent, or sends something else, after the write", async () => {
    const silent = fakeDeps({ answers: { uno: atmega328p }, chipRow: null }).deps;
    const chatty = fakeDeps({
      answers: { uno: atmega328p },
      chipRow: null,
      heard: ["Blink!"],
    }).deps;

    assert.deepEqual((await runBoard(silent)).problems, ["no-output"]);
    const chattyRun = await runBoard(chatty);
    assert.deepEqual(chattyRun.problems, ["other-output"]);
    assert.equal(chattyRun.detail, "Blink!");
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

    const run = await runBoard(deps);

    assert.equal(run.step, "failed");
    assert.deepEqual(run.problems, ["boot-loop"]);
    assert.equal(run.detail, "load partition table error");
  });

  test("fails a board that names another chip", async () => {
    const { deps } = fakeDeps({ chipRow: "  Chip    ESP32-S3" });

    const run = await runBoard(deps);

    assert.deepEqual(run.problems, ["chip-mismatch"]);
  });

  test("fails a chip it has no image for, without writing", async () => {
    const esp32s2 = { ...chip, name: "ESP32-S2", family: null };
    const { deps, written } = fakeDeps({ answers: { esp32: esp32s2 } });

    const run = await runBoard(deps);

    assert.deepEqual(run.problems, ["unknown-chip"]);
    assert.deepEqual(written, []);
  });

  test("names a write that fails", async () => {
    const { deps } = fakeDeps({ writeError: new FlashError("other", "No more data") });

    const run = await runBoard(deps);

    assert.deepEqual(run.problems, ["write-failed"]);
    assert.equal(run.detail, "No more data");
  });
});
