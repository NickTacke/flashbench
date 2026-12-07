export type ChipFamily = "ESP32" | "ESP32-S3" | "ESP32-C3" | "ESP32-C6";

// how the board talks usb: through a usb serial chip such as a CH340, or the
// esp32's own usb (S3, C3, C6), whose port drops off when the board restarts
export type Connection = "usb-serial-chip" | "native-usb";

export type UsbPort = {
  address: string;
  connection: Connection;
};

export type ChipInfo = {
  name: string;
  family: ChipFamily | null;
  mac: string;
  flashBytes: number;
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
  | "no-greeting"
  | "chip-mismatch";

export type Step = "identify" | "write" | "check" | "passed" | "failed";

export type BoardRun = {
  port: UsbPort;
  startedAt: Date;
  finishedAt: Date | null;
  step: Step;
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
