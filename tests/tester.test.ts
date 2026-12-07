import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { newRun } from "../src/core/boardRun.ts";
import { lastPassedKind, startTester } from "../src/core/tester.ts";
import {
  type BoardKindId,
  type BoardRun,
  type ChipInfo,
  FlashError,
  type UsbPort,
} from "../src/core/types.ts";

const SERIAL_CHIP_KINDS = ["esp32", "uno", "nano-old", "mega"] as const;
const portAt = (address: string): UsbPort => ({
  address,
  location: null,
  serialNumber: null,
  device: { connection: "usb-serial-chip", boardKinds: SERIAL_CHIP_KINDS },
});
const atmega328p: ChipInfo = {
  name: "ATmega328P",
  family: "ATmega328P",
  mac: "",
  flashBytes: null,
};

describe("last passed kind", () => {
  const finished = (kind: BoardKindId, step: "passed" | "failed", at: string): BoardRun => {
    const finishedAt = new Date(at);

    return { ...newRun(portAt("/dev/cu.usbserial-110"), finishedAt), kind, step, finishedAt };
  };

  test("is the kind of the board that passed last", () => {
    const runs = [
      finished("uno", "passed", "2026-12-07T09:00:00Z"),
      finished("mega", "passed", "2026-12-07T09:02:00Z"),
      finished("nano-old", "failed", "2026-12-07T09:03:00Z"),
    ];

    assert.equal(lastPassedKind(runs), "mega");
  });

  test("is null before any board passed", () => {
    assert.equal(lastPassedKind([finished("uno", "failed", "2026-12-07T09:00:00Z")]), null);
    assert.equal(lastPassedKind([]), null);
  });
});

describe("tester", () => {
  test("tries the kind that passed last first on the next board", async () => {
    let present = [portAt("/dev/cu.usbserial-110")];
    const probed: BoardKindId[] = [];
    const finishedRuns: BoardRun[] = [];
    const probe = async (kind: BoardKindId) => {
      probed.push(kind);
      if (kind !== "nano-old") {
        throw new FlashError("no-connection", `no ${kind} answered`);
      }

      return atmega328p;
    };
    const tester = startTester({
      now: () => new Date(),
      images: { helloWorldPath: (family) => `hello-${family}` },
      flashers: {
        esptool: { readChip: () => probe("esp32"), writeImage: async () => {} },
        avrdude: { readChip: (_port, kind) => probe(kind.id), writeImage: async () => {} },
        dfuUtil: {
          readChip: (_port, kind) => probe(kind.id),
          detach: async () => {},
          isInBootloader: async () => true,
          writeImage: async () => {},
        },
      },
      serial: { waitForLine: async () => ({ line: "Chip ATmega328P", heard: [] }) },
      ports: { listUsbPorts: async () => present },
      onFinished: (run) => finishedRuns.push(run),
      onChange: () => {},
    });

    await until(() => finishedRuns.length === 1);
    probed.length = 0;
    present = [...present, portAt("/dev/cu.usbserial-120")];
    await until(() => finishedRuns.length === 2);
    tester.stop();

    assert.deepEqual(probed, ["nano-old"]);
    assert.deepEqual(
      finishedRuns.map((run) => run.step),
      ["passed", "passed"],
    );
  });
});

describe("tester with an uno r4", () => {
  const r4At = (address: string): UsbPort => ({
    address,
    location: "1-1",
    serialNumber: "3912071A5832343085C633334B57303E",
    device: { connection: "native-usb", boardKinds: ["uno-r4"] },
  });
  const ra4m1: ChipInfo = { name: "RA4M1", family: "RA4M1", mac: "", flashBytes: null };
  // longer than a poll of the tester, so it sees the board gone and back while the run goes on
  const STEP_MS = 400;

  test("keeps one run for a board whose port comes back at another address", async () => {
    const sketchPort = r4At("/dev/cu.usbmodem1101");
    const backPort = r4At("/dev/cu.usbmodem1102");
    let present = [sketchPort];
    const finishedRuns: BoardRun[] = [];
    const unused = async () => assert.fail("no esp32 or avr board here");
    const tester = startTester({
      now: () => new Date(),
      images: { helloWorldPath: (family) => `hello-${family}` },
      flashers: {
        esptool: { readChip: unused, writeImage: unused },
        avrdude: { readChip: unused, writeImage: unused },
        dfuUtil: {
          readChip: async () => ra4m1,
          async detach() {
            present = [];
            await Bun.sleep(STEP_MS);
          },
          isInBootloader: async () => true,
          async writeImage() {
            present = [backPort];
            await Bun.sleep(STEP_MS);
          },
        },
      },
      serial: { waitForLine: async () => ({ line: "  Chip    R7FA4M1AB3CFM", heard: [] }) },
      ports: { listUsbPorts: async () => present },
      onFinished: (run) => finishedRuns.push(run),
      onChange: () => {},
    });

    await until(() => finishedRuns.length === 1);
    await Bun.sleep(STEP_MS);
    const state = tester.state();
    tester.stop();

    assert.equal(state.runs.length, 1);
    assert.equal(finishedRuns[0]?.step, "passed");
    assert.equal(finishedRuns[0]?.port.address, backPort.address);
    assert.ok(state.pluggedAddresses.has(backPort.address));
  });
});

async function until(isDone: () => boolean) {
  const deadline = Date.now() + 3_000;
  while (!isDone()) {
    if (Date.now() > deadline) {
      throw new Error("the tester did not get there within 3 s");
    }

    await Bun.sleep(10);
  }
}
