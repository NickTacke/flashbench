import { execFile, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { connectionFrom } from "../core/chips.ts";
import type { PortLister, SerialReader } from "../core/ports.ts";
import type { Connection, UsbPort } from "../core/types.ts";

const execFileAsync = promisify(execFile);

const BAUD_RATE = 115200;
const FIRST_REQUEST_MS = 300;
const REQUEST_INTERVAL_MS = 1_000;
// a native usb port can still be gone right after a write; the monitor then stops at once
const MONITOR_RETRY_MS = 300;

// usb serial device names on macOS and Linux; the usb modem ones are a chip's own usb
const USB_SERIAL_CHIP_NAME = /^(cu\.(usbserial|wchusbserial|SLAB_USBtoUART)|ttyUSB)/;
const NATIVE_USB_NAME = /^(cu\.usbmodem|ttyACM)/;

type DetectedPort = {
  port?: {
    address?: string;
    protocol?: string;
    properties?: { vid?: string };
  };
};

export function usbPortsFrom(boardListJson: string): UsbPort[] {
  const parsed = JSON.parse(boardListJson) as { detected_ports?: DetectedPort[] };
  const ports: UsbPort[] = [];

  for (const detected of parsed.detected_ports ?? []) {
    const port = detected.port;
    const vendorId = Number.parseInt(port?.properties?.vid ?? "", 16);
    const connection = Number.isNaN(vendorId) ? null : connectionFrom(vendorId);
    if (port?.address === undefined || port.protocol !== "serial" || connection === null) {
      continue;
    }

    ports.push({ address: port.address, connection });
  }

  return ports;
}

export function usbPortsIn(deviceNames: string[]): UsbPort[] {
  return deviceNames.flatMap((name) => {
    const connection = connectionOfDevice(name);

    return connection === null ? [] : [{ address: `/dev/${name}`, connection }];
  });
}

function connectionOfDevice(name: string): Connection | null {
  if (USB_SERIAL_CHIP_NAME.test(name)) {
    return "usb-serial-chip";
  }

  if (NATIVE_USB_NAME.test(name)) {
    return "native-usb";
  }

  return null;
}

async function boardList(): Promise<UsbPort[]> {
  const { stdout } = await execFileAsync("arduino-cli", ["board", "list", "--format", "json"]);

  return usbPortsFrom(stdout);
}

// arduino-cli board list takes over a second, so on macOS and Linux the device
// names in /dev say which ports there are and how the board is connected
export function createPortLister(): PortLister {
  if (process.platform === "win32") {
    return { listUsbPorts: boardList };
  }

  return { listUsbPorts: async () => usbPortsIn(readdirSync("/dev")) };
}

export function createSerialReader(): SerialReader {
  return {
    async waitForLine(port, matches, request, timeoutMs) {
      const deadline = Date.now() + timeoutMs;

      while (Date.now() < deadline) {
        const result = await readMonitor(port, matches, request, deadline);
        if (result.line !== null || !result.hasStoppedEarly) {
          return result.line;
        }

        await new Promise((resolve) => setTimeout(resolve, MONITOR_RETRY_MS));
      }

      return null;
    },
  };
}

// a usb serial bridge wires DTR and RTS to the boot and reset pins; arduino-cli
// turns both on, which holds an ESPduino in reset, so they stay off
export function monitorConfig(port: UsbPort): string {
  if (port.connection === "native-usb") {
    return `baudrate=${BAUD_RATE}`;
  }

  return `baudrate=${BAUD_RATE},dtr=off,rts=off`;
}

type MonitorResult = { line: string | null; hasStoppedEarly: boolean };

// arduino-cli monitor stops when its stdin closes, so stdin stays an open pipe,
// and it passes what is written to stdin on to the board
function readMonitor(
  port: UsbPort,
  matches: (line: string) => boolean,
  request: string,
  deadline: number,
): Promise<MonitorResult> {
  const monitor = spawn(
    "arduino-cli",
    ["monitor", "--port", port.address, "--config", monitorConfig(port), "--quiet"],
    { stdio: ["pipe", "pipe", "ignore"] },
  );
  const lines = createInterface({ input: monitor.stdout });
  const sendRequest = () => monitor.stdin.write(`${request}\n`);
  // the first one as soon as arduino-cli has had time to open the port
  const firstRequest = setTimeout(sendRequest, FIRST_REQUEST_MS);
  const requests = setInterval(sendRequest, REQUEST_INTERVAL_MS);
  monitor.stdin.on("error", () => {});

  return new Promise((resolve) => {
    const finish = (result: MonitorResult) => {
      clearTimeout(timer);
      clearTimeout(firstRequest);
      clearInterval(requests);
      lines.close();
      monitor.kill();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish({ line: null, hasStoppedEarly: false }),
      Math.max(0, deadline - Date.now()),
    );

    lines.on("line", (line) => {
      if (matches(line)) {
        finish({ line: line.trim(), hasStoppedEarly: false });
      }
    });
    monitor.on("exit", () => finish({ line: null, hasStoppedEarly: true }));
  });
}
