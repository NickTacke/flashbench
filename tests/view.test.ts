import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { createTestApp } from "tui";
import { newRun } from "../src/core/boardRun.ts";
import type { TesterState } from "../src/core/tester.ts";
import type { BoardRun, ChipInfo, UsbPort } from "../src/core/types.ts";
import { drawScreen } from "../src/ui/view.ts";

const port: UsbPort = {
  address: "/dev/cu.usbserial-110",
  location: "1-1",
  serialNumber: null,
  device: { connection: "usb-serial-chip", boardKinds: ["esp32"] },
};
const chip: ChipInfo = {
  name: "ESP32-D0WD-V3",
  family: "ESP32",
  mac: "aa:bb:cc:dd:ee:ff",
  flashBytes: 4194304,
};

function screenOf(state: TesterState, columns = 80): string {
  const app = createTestApp({
    columns,
    rows: 12,
    view: (frame) =>
      drawScreen(frame, { kind: "testing", batchName: "NodeMCU", logPath: "log.csv", state }),
  });

  return app.screen().join("\n");
}

function run(changes: Partial<BoardRun>): BoardRun {
  return { ...newRun(port, new Date("2026-12-07T09:42:00Z")), chip, ...changes };
}

describe("testing screen", () => {
  test("asks for a board before the first one", () => {
    const screen = screenOf({ runs: [], pluggedAddresses: new Set(), pollError: "" });

    assert.ok(screen.includes("No boards tested yet."));
    assert.ok(screen.includes("Plug in a board."));
  });

  test("shows the write progress of a running board", () => {
    const screen = screenOf({
      runs: [run({ step: "write", writeProgress: 0.6 })],
      pluggedAddresses: new Set([port.address]),
      pollError: "",
    });

    assert.ok(screen.includes("60% writing"));
  });

  test("counts results and spells out the newest problem in full", () => {
    const failed = run({ step: "failed", problems: ["no-connection"] });
    const passed = run({ step: "passed" });
    const screen = screenOf({
      runs: [failed, passed],
      pluggedAddresses: new Set([port.address]),
      pollError: "",
    });

    assert.ok(screen.includes("1 passed  1 failed"));
    assert.ok(screen.includes("No connection. Hold BOOT and plug the board in again."));
  });

  test("gives advice for the board kinds a port without an answer could hold", () => {
    const serialChipPort: UsbPort = {
      ...port,
      device: { connection: "usb-serial-chip", boardKinds: ["esp32", "uno", "nano-old", "mega"] },
    };
    const footerFor = (failed: BoardRun) =>
      screenOf({ runs: [failed], pluggedAddresses: new Set([port.address]), pollError: "" }, 110);
    const unknown = {
      ...run({ step: "failed", problems: ["no-connection"] }),
      port: serialChipPort,
    };
    const uno = { ...unknown, kind: "uno" as const };
    const unoR4 = {
      ...unknown,
      port: {
        ...port,
        device: { connection: "native-usb" as const, boardKinds: ["uno-r4" as const] },
      },
    };

    assert.ok(
      footerFor(unknown).includes(
        "No connection. Try another cable, or hold BOOT on an ESP32 and plug it in again.",
      ),
    );
    assert.ok(
      footerFor(uno).includes("No connection. Try another cable and plug the board in again."),
    );
    assert.ok(
      footerFor(unoR4).includes("No connection. Try another cable and plug the board in again."),
    );
  });

  test("names an avr chip in the chip column", () => {
    const avrChip: ChipInfo = {
      name: "ATmega328P",
      family: "ATmega328P",
      mac: "",
      flashBytes: null,
    };
    const state = {
      runs: [run({ step: "passed", kind: "uno", chip: avrChip })],
      pluggedAddresses: new Set<string>(),
      pollError: "",
    };

    assert.match(screenOf(state, 110), /usbserial-110\s+ATmega328P\s+passed/);
  });

  test("follows the newest problem with what the board said", () => {
    const failed = run({
      step: "failed",
      problems: ["boot-loop"],
      detail: "load partition table error",
    });
    const screen = screenOf(
      { runs: [failed], pluggedAddresses: new Set([port.address]), pollError: "" },
      110,
    );

    assert.ok(screen.includes("The board restarts over and over.  load partition table error"));
  });

  test("shows an older run on a port as gone once another board is on it", () => {
    const older = run({ step: "failed", problems: ["no-output"] });
    const newer = {
      ...run({ step: "write", writeProgress: 0.2 }),
      startedAt: new Date("2026-12-07T09:43:00Z"),
    };
    const screen = screenOf({
      runs: [newer, older],
      pluggedAddresses: new Set([port.address]),
      pollError: "",
    });

    assert.ok(!screen.includes("The board sent nothing after writing."));
  });

  test("labels the columns", () => {
    const state = {
      runs: [run({ step: "passed" })],
      pluggedAddresses: new Set<string>(),
      pollError: "",
    };

    assert.match(screenOf(state, 110), /Time\s+Port\s+Chip\s+MAC\s+Result/);
  });

  test("shows the start time in full", () => {
    const startedAt = new Date(2026, 11, 7, 14, 5);
    const state = {
      runs: [{ ...run({ step: "passed" }), startedAt }],
      pluggedAddresses: new Set<string>(),
      pollError: "",
    };

    assert.match(screenOf(state, 110), /14:05\s+usbserial-110/);
  });

  test("shows the mac address only on a wide screen", () => {
    const state = {
      runs: [run({ step: "passed" })],
      pluggedAddresses: new Set<string>(),
      pollError: "",
    };

    assert.ok(!screenOf(state, 80).includes("aa:bb:cc"));
    assert.ok(screenOf(state, 120).includes("aa:bb:cc:dd:ee:ff"));
  });
});
