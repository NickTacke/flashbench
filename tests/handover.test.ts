import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { BOARD_KINDS } from "../src/core/boardKinds.ts";
import { type HandoverDeps, writeInDfuBootloader } from "../src/core/handover.ts";
import { FlashError, type UsbPort } from "../src/core/types.ts";

const sketchPort: UsbPort = {
  address: "/dev/cu.usbmodem1101",
  location: "1-1",
  serialNumber: "3912071A5832343085C633334B57303E",
  device: { connection: "native-usb", boardKinds: ["uno-r4"] },
};
const unoR4 = BOARD_KINDS["uno-r4"];

type Board = {
  // how many times dfu-util lists no bootloader before it lists it
  bootloaderAfterLists?: number;
  portsAfterWrite?: UsbPort[];
};

// a board that leaves its port on the detach and lists portsAfterWrite after the write
function fakeBoard({ bootloaderAfterLists = 0, portsAfterWrite = [sketchPort] }: Board) {
  const steps: string[] = [];
  let listed: UsbPort[] = [sketchPort];
  let lists = 0;

  const deps: HandoverDeps = {
    timeouts: { bootloaderMs: 300, sketchPortMs: 300 },
    ports: { listUsbPorts: async () => listed },
    dfuUtil: {
      readChip: async () => assert.fail("the hand-over does not identify the board"),
      async detach() {
        steps.push("detach");
        listed = [];
      },
      async isInBootloader() {
        lists++;
        return lists > bootloaderAfterLists;
      },
      async writeImage(_port, _kind, imagePath, onProgress) {
        steps.push(`write ${imagePath}`);
        onProgress(1);
        listed = portsAfterWrite;
      },
    },
  };

  return { deps, steps, lists: () => lists };
}

const write = (deps: HandoverDeps) =>
  writeInDfuBootloader(sketchPort, unoR4, "hello-world-ra4m1.bin", deps, () => {});

describe("dfu hand-over", () => {
  test("writes once the bootloader shows up, and returns the port that comes back", async () => {
    const backElsewhere = { ...sketchPort, address: "/dev/ttyACM1" };
    const board = fakeBoard({ bootloaderAfterLists: 2, portsAfterWrite: [backElsewhere] });

    const port = await write(board.deps);

    assert.deepEqual(board.steps, ["detach", "write hello-world-ra4m1.bin"]);
    assert.equal(board.lists(), 3);
    assert.equal(port, backElsewhere);
  });

  test("gives up on a bootloader that does not show up", async () => {
    const board = fakeBoard({ bootloaderAfterLists: Number.POSITIVE_INFINITY });

    await assert.rejects(
      write(board.deps),
      (error) => error instanceof FlashError && error.kind === "no-connection",
    );
    assert.deepEqual(board.steps, ["detach"]);
  });

  test("finds no port when only a board in another socket shows up", async () => {
    const otherBoard = { ...sketchPort, address: "/dev/cu.usbmodem1201", location: "1-2" };
    const board = fakeBoard({ portsAfterWrite: [otherBoard] });

    assert.equal(await write(board.deps), null);
  });
});
