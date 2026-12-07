import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { logFileName, logLine } from "../src/core/batchLog.ts";
import { newRun } from "../src/core/boardRun.ts";
import { isChipRow, problemsIn, reportFrom } from "../src/core/greeting.ts";
import { comparePorts, emptyWatch } from "../src/core/portWatch.ts";
import { heldAddresses } from "../src/core/tester.ts";
import type { ChipInfo, UsbPort } from "../src/core/types.ts";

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
const avrChip: ChipInfo = { name: "ATmega328P", family: "ATmega328P", mac: "", flashBytes: null };

describe("greeting", () => {
  test("reads the chip row of hello world", () => {
    assert.deepEqual(reportFrom("  Chip    ESP32-D0WD-V3"), { chip: "ESP32-D0WD-V3" });
    assert.deepEqual(reportFrom("  Chip    ESP32-D0WD-V3\r"), { chip: "ESP32-D0WD-V3" });
  });

  test("ignores other lines", () => {
    assert.equal(isChipRow("  #12   0:00:36   LED on"), false);
    assert.equal(isChipRow("  Cores   2 x 240 MHz"), false);
  });

  test("passes the same chip family and fails another", () => {
    assert.deepEqual(problemsIn({ chip: "ESP32-D0WD-V3" }, chip), []);
    assert.deepEqual(problemsIn({ chip: "ESP32-S3" }, chip), ["chip-mismatch"]);
  });

  test("passes an avr that names the chip avrdude found, and fails another", () => {
    assert.deepEqual(problemsIn({ chip: "ATmega328P" }, avrChip), []);
    assert.deepEqual(problemsIn({ chip: "ATmega2560" }, avrChip), ["chip-mismatch"]);
    assert.deepEqual(problemsIn({ chip: "1E950F" }, avrChip), ["chip-mismatch"]);
  });
});

describe("port watch", () => {
  test("reports a new port once", () => {
    const first = comparePorts(emptyWatch(), [port], new Set());
    const second = comparePorts(first.watch, [port], new Set());

    assert.deepEqual(first.plugged, [port]);
    assert.deepEqual(second.plugged, []);
  });

  test("counts a port that is gone as unplugged at once, so a swap is a new board", () => {
    const plugged = comparePorts(emptyWatch(), [port], new Set());
    const gone = comparePorts(plugged.watch, [], new Set());
    const swapped = comparePorts(gone.watch, [port], new Set());

    assert.deepEqual(gone.unplugged, [port.address]);
    assert.deepEqual(swapped.plugged, [port]);
  });

  test("keeps a held port that is gone for a moment", () => {
    const held = new Set([port.address]);
    const plugged = comparePorts(emptyWatch(), [port], held);
    const gone = comparePorts(plugged.watch, [], held);
    const back = comparePorts(gone.watch, [port], held);

    assert.deepEqual(gone.unplugged, []);
    assert.deepEqual(back.plugged, []);
  });
});

describe("held ports", () => {
  const nativePort: UsbPort = {
    ...port,
    address: "/dev/cu.usbmodem1101",
    device: { connection: "native-usb", boardKinds: ["esp32"] },
  };
  const now = new Date("2026-12-07T09:00:10Z");

  test("holds a port while its board is being tested", () => {
    const running = newRun(port, new Date("2026-12-07T09:00:00Z"));

    assert.deepEqual(heldAddresses([running], now), new Set([port.address]));
  });

  test("holds a native usb port for a moment after the write, while the board restarts", () => {
    const finishedAt = new Date("2026-12-07T09:00:09Z");
    const native = { ...newRun(nativePort, finishedAt), step: "passed" as const, finishedAt };
    const bridge = { ...newRun(port, finishedAt), step: "passed" as const, finishedAt };

    assert.deepEqual(heldAddresses([native, bridge], now), new Set([nativePort.address]));
    assert.deepEqual(heldAddresses([native], new Date("2026-12-07T09:00:13Z")), new Set());
  });
});

describe("batch log", () => {
  test("writes one csv line per board", () => {
    const run = {
      ...newRun(port, new Date("2026-12-07T09:00:00Z")),
      step: "passed" as const,
      chip,
      report: { chip: chip.name },
    };

    assert.equal(
      logLine(run, "NodeMCU, december", new Date("2026-12-07T09:01:00Z")),
      '2026-12-07T09:01:00.000Z,"NodeMCU, december",/dev/cu.usbserial-110,ESP32-D0WD-V3,aa:bb:cc:dd:ee:ff,4,passed,',
    );
  });

  test("leaves the mac and flash size of an avr board empty", () => {
    const run = {
      ...newRun(port, new Date("2026-12-07T09:00:00Z")),
      step: "passed" as const,
      chip: avrChip,
    };

    assert.equal(
      logLine(run, "Uno", new Date("2026-12-07T09:01:00Z")),
      "2026-12-07T09:01:00.000Z,Uno,/dev/cu.usbserial-110,ATmega328P,,,passed,",
    );
  });

  test("names the file after the date and the batch", () => {
    const startedAt = new Date("2026-12-07T09:00:00Z");

    assert.equal(
      logFileName("NodeMCU ESP32, December delivery!", startedAt),
      "2026-12-07-nodemcu-esp32-december-delivery.csv",
    );
    assert.equal(logFileName("  ", startedAt), "2026-12-07.csv");
  });
});
