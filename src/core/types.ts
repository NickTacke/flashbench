// an avr chip by the name avrdude gives it
export type AvrChip = "ATmega328P" | "ATmega2560";

// a renesas ra chip by its family; hello world prints its part number, such as R7FA4M1AB3CFM
export type RenesasChip = "RA4M1";

// the chips flashbench has a hello world image for
export type ChipFamily = "ESP32" | "ESP32-S3" | "ESP32-C3" | "ESP32-C6" | AvrChip | RenesasChip;

// how the board talks usb: through a usb serial chip such as a CH340, or the chip's
// own usb (ESP32-S3, C3, C6, Uno R4), whose port drops off when the board restarts
export type Connection = "usb-serial-chip" | "native-usb";

// what a board can be, which decides the tool that writes it; see boardKinds.ts
export type BoardKindId = "esp32" | "uno" | "nano-old" | "mega" | "uno-r4";

// what sits behind a usb id: how it connects, and the board kinds it can hold, most likely first
export type UsbDevice = {
  connection: Connection;
  boardKinds: readonly BoardKindId[];
};

export type UsbPort = {
  address: string;
  // the usb socket the board sits in, such as "1-1.2", or null when the system names none
  location: string | null;
  // the usb serial number, or null when the board has none
  serialNumber: string | null;
  device: UsbDevice;
};

export type ChipInfo = {
  name: string;
  family: ChipFamily | null;
  mac: string;
  // null when the chip's flash size is fixed, as on an avr
  flashBytes: number | null;
};

// what hello world says about itself in its greeting
export type BoardReport = {
  chip: string;
};

// why hello world did not answer, read from what the board sent instead
export type BootProblem =
  | "no-output"
  | "boot-loop"
  | "crash"
  | "brownout"
  | "download-mode"
  | "other-output";

export type Problem =
  | "port-busy"
  | "no-connection"
  | "unknown-chip"
  | "write-failed"
  | "chip-mismatch"
  | BootProblem;

export type Step = "identify" | "write" | "check" | "passed" | "failed";

export type BoardRun = {
  port: UsbPort;
  startedAt: Date;
  finishedAt: Date | null;
  step: Step;
  // null until a kind answered
  kind: BoardKindId | null;
  writeProgress: number;
  chip: ChipInfo | null;
  report: BoardReport | null;
  problems: Problem[];
  detail: string;
};

export type FlashErrorKind = "port-busy" | "no-connection" | "other";

export class FlashError extends Error {
  readonly kind: FlashErrorKind;

  constructor(kind: FlashErrorKind, message: string) {
    super(message);
    this.name = "FlashError";
    this.kind = kind;
  }
}
