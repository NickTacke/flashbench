import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { logFileName, logLine } from "../src/core/batchLog.ts";
import { newRun } from "../src/core/boardRun.ts";
import { isChipRow, problemsIn, reportFrom } from "../src/core/greeting.ts";
import { comparePorts, emptyWatch } from "../src/core/portWatch.ts";
import { heldSockets } from "../src/core/tester.ts";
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

describe("held sockets", () => {
  const nativePort: UsbPort = {
    ...port,
    address: "/dev/cu.usbmodem1101",
    location: "1-1",
    device: { connection: "native-usb", boardKinds: ["esp32"] },
  };
  const startedAt = new Date("2026-12-07T09:00:00Z");
  const now = new Date("2026-12-07T09:00:10Z");
  const finished = (testedPort: UsbPort, finishedAt: Date) => ({
    ...newRun(testedPort, startedAt),
    step: "passed" as const,
    finishedAt,
  });

  test("keeps a board's port while it is tested, and lets it go after", () => {
    const watched = comparePorts(emptyWatch(), [port], new Set()).watch;
    const running = newRun(port, startedAt);
    const passed = finished(port, new Date("2026-12-07T09:00:09Z"));

    assert.deepEqual(comparePorts(watched, [], heldSockets([running], now)).unplugged, []);
    assert.deepEqual(comparePorts(watched, [], heldSockets([passed], now)).unplugged, [
      port.address,
    ]);
  });

  test("takes a native usb board back at another address in its socket, not as a new board", () => {
    const running = newRun(nativePort, startedAt);
    const watched = comparePorts(emptyWatch(), [nativePort], new Set()).watch;
    const elsewhere = { ...nativePort, address: "/dev/ttyACM1" };

    const gone = comparePorts(watched, [], heldSockets([running], now));
    const back = comparePorts(gone.watch, [elsewhere], heldSockets([running], now));
    const afterRun = comparePorts(back.watch, [elsewhere], new Set());

    assert.deepEqual(gone.unplugged, []);
    assert.deepEqual(back.plugged, []);
    assert.deepEqual(afterRun.plugged, []);
    assert.deepEqual(afterRun.unplugged, [nativePort.address]);
  });

  test("counts a new address in a usb serial chip board's socket as a new board", () => {
    const running = newRun(port, startedAt);
    const watched = comparePorts(emptyWatch(), [port], new Set()).watch;
    const secondPort = { ...port, address: "/dev/cu.usbserial-111" };

    const changes = comparePorts(watched, [port, secondPort], heldSockets([running], now));

    assert.deepEqual(changes.plugged, [secondPort]);
  });

  test("keeps a native usb board's socket for a moment after the run, while it restarts", () => {
    const finishedAt = new Date("2026-12-07T09:00:09Z");
    const runs = [finished(nativePort, finishedAt), finished(port, finishedAt)];
    const watched = comparePorts(emptyWatch(), [nativePort, port], new Set()).watch;

    const soon = comparePorts(watched, [], heldSockets(runs, now));
    const later = comparePorts(watched, [], heldSockets(runs, new Date("2026-12-07T09:00:13Z")));

    assert.deepEqual(soon.unplugged, [port.address]);
    assert.deepEqual(later.unplugged, [nativePort.address, port.address]);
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
