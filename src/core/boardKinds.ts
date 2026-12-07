import type { AvrChip, BoardKindId, RenesasChip } from "./types.ts";

export type UsbId = { vendorId: number; productId: number };

export type EspKind = { id: "esp32"; toolchain: "esptool" };

// an avr board that takes its sketch through a serial bootloader, written with
// avrdude -c programmer -p part -b baudRate
export type AvrKind = {
  id: "uno" | "nano-old" | "mega";
  toolchain: "avrdude";
  chip: AvrChip;
  programmer: "arduino" | "wiring";
  part: string;
  baudRate: number;
};

// a board that takes its sketch through a dfu bootloader: its sketch restarts into
// the bootloader when dfu-util asks, and the bootloader, which has the usb id
// bootloader and no serial port, takes the image at alt setting alt
export type DfuKind = {
  id: "uno-r4";
  toolchain: "dfu-util";
  chip: RenesasChip;
  bootloader: UsbId;
  alt: number;
};

export type BoardKind = EspKind | AvrKind | DfuKind;

export const BOARD_KINDS = {
  // esptool reads which esp32 it is, and that picks the image
  esp32: { id: "esp32", toolchain: "esptool" },
  // optiboot: the uno, and the nano since 2018
  uno: {
    id: "uno",
    toolchain: "avrdude",
    chip: "ATmega328P",
    programmer: "arduino",
    part: "m328p",
    baudRate: 115200,
  },
  // the old nano bootloader, which the pro mini 5 V has too
  "nano-old": {
    id: "nano-old",
    toolchain: "avrdude",
    chip: "ATmega328P",
    programmer: "arduino",
    part: "m328p",
    baudRate: 57600,
  },
  mega: {
    id: "mega",
    toolchain: "avrdude",
    chip: "ATmega2560",
    programmer: "wiring",
    part: "m2560",
    baudRate: 115200,
  },
  // the uno r4 minima, from boards.txt in arduino:renesas_uno 1.6.0; alt setting 0
  // is its code flash
  "uno-r4": {
    id: "uno-r4",
    toolchain: "dfu-util",
    chip: "RA4M1",
    bootloader: { vendorId: 0x2341, productId: 0x0369 },
    alt: 0,
  },
} as const satisfies { [Id in BoardKindId]: BoardKind & { id: Id } };

// the kinds to try on a port in order: the kind that passed last in this batch
// first, so a batch of one kind finds each board at the first try
export function candidateKinds(
  boardKinds: readonly BoardKindId[],
  lastPassed: BoardKindId | null,
): BoardKind[] {
  const isLastPassedPossible = lastPassed !== null && boardKinds.includes(lastPassed);
  const ordered = isLastPassedPossible
    ? [lastPassed, ...boardKinds.filter((id) => id !== lastPassed)]
    : boardKinds;

  return ordered.map((id) => BOARD_KINDS[id]);
}
