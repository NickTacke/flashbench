import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { connectionFrom } from "../core/chips.ts";
import type { PortLister, SerialReader } from "../core/ports.ts";
import type { UsbPort } from "../core/types.ts";
import helperSource from "./serial_helper.py" with { type: "text" };

const PYSERIAL_PACKAGE = "pyserial==3.5";
const FIRST_REQUEST_MS = 300;
const REQUEST_INTERVAL_MS = 1_000;
// a native usb port can still be gone right after a write; the helper then stops at once
const MONITOR_RETRY_MS = 300;
// enough for a few boot cycles, or a crash dump and the boot after it
const HEARD_LINES = 200;
// terminal colour codes, which esp-idf puts in its log lines
const ESCAPE_SEQUENCE = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, "g");

// the command that starts serial_helper.py, ready for its arguments
export type SerialHelper = string[];

export function installSerialHelper(uv: string, cacheDir: string): SerialHelper {
  const helperPath = join(cacheDir, "serial_helper.py");
  const isCurrent = existsSync(helperPath) && readFileSync(helperPath, "utf8") === helperSource;
  if (!isCurrent) {
    writeFileSync(helperPath, helperSource);
  }

  return [uv, "run", "--no-project", "--quiet", "--with", PYSERIAL_PACKAGE, "python", helperPath];
}

// the first run downloads python and pyserial; doing it before the first board keeps that board fast
export async function prepareSerialHelper(helper: SerialHelper): Promise<void> {
  const [command = "", ...args] = helper;
  const prepare = spawn(command, [...args, "check"], { stdio: ["ignore", "ignore", "pipe"] });
  let errorOutput = "";
  prepare.stderr.on("data", (chunk: Buffer) => {
    errorOutput += chunk.toString();
  });

  const exitCode = await new Promise<number | null>((resolve) => prepare.on("close", resolve));
  if (exitCode !== 0) {
    throw new Error(`start the serial helper: ${errorOutput.trim()}`);
  }
}

type ListedPort = { address?: unknown; vid?: unknown };

export function usbPortsFromJson(line: string): UsbPort[] {
  const listed = JSON.parse(line) as ListedPort[];

  return listed.flatMap((port) => {
    const connection = typeof port.vid === "number" ? connectionFrom(port.vid) : null;
    if (typeof port.address !== "string" || connection === null) {
      return [];
    }

    return [{ address: port.address, connection }];
  });
}

// one helper keeps watching the ports; a list call returns what it last saw
export function createWatchedPortLister(helper: SerialHelper): PortLister {
  const [command = "", ...args] = helper;
  const watcher = spawn(command, [...args, "ports"], { stdio: ["ignore", "pipe", "ignore"] });
  process.on("exit", () => watcher.kill());

  let latest: UsbPort[] = [];
  createInterface({ input: watcher.stdout }).on("line", (line) => {
    latest = usbPortsFromJson(line);
  });

  return { listUsbPorts: async () => latest };
}

// a usb serial bridge wires DTR and RTS to the boot and reset pins; with both
// on an ESPduino stays in reset, so they stay off
export function monitorLines(port: UsbPort): { dtr: string; rts: string } {
  if (port.connection === "native-usb") {
    return { dtr: "1", rts: "1" };
  }

  return { dtr: "0", rts: "0" };
}

export function printableText(line: string): string {
  const withoutEscapes = line.replace(ESCAPE_SEQUENCE, "").replaceAll("\t", " ");
  const printable = [...withoutEscapes].filter(
    (character) => character >= " " && character !== "\u007f",
  );

  return printable.join("").trim();
}

export function createSerialReader(helper: SerialHelper): SerialReader {
  return {
    async waitForLine(port, matches, request, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      const heard: string[] = [];
      const onLine = (line: string) => {
        heard.push(line);
        if (heard.length > HEARD_LINES) {
          heard.shift();
        }

        return matches(line);
      };

      while (Date.now() < deadline) {
        const result = await readMonitor(helper, port, request, deadline, onLine);
        if (result.line !== null || !result.hasStoppedEarly) {
          return { line: result.line, heard };
        }

        await new Promise((resolve) => setTimeout(resolve, MONITOR_RETRY_MS));
      }

      return { line: null, heard };
    },
  };
}

type MonitorResult = { line: string | null; hasStoppedEarly: boolean };

function startMonitor(helper: SerialHelper, port: UsbPort): ChildProcessWithoutNullStreams {
  const [command = "", ...args] = helper;
  const { dtr, rts } = monitorLines(port);

  return spawn(command, [...args, "monitor", port.address, dtr, rts]);
}

// onLine gets every line that is not empty and says whether it is the one to wait for
function readMonitor(
  helper: SerialHelper,
  port: UsbPort,
  request: string,
  deadline: number,
  onLine: (line: string) => boolean,
): Promise<MonitorResult> {
  const monitor = startMonitor(helper, port);
  const lines = createInterface({ input: monitor.stdout });
  const sendRequest = () => monitor.stdin.write(`${request}\n`);
  // the first one as soon as the helper has had time to open the port
  const firstRequest = setTimeout(sendRequest, FIRST_REQUEST_MS);
  const requests = setInterval(sendRequest, REQUEST_INTERVAL_MS);
  monitor.stdin.on("error", () => {});
  monitor.stderr.resume();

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

    lines.on("line", (received) => {
      const line = printableText(received);
      if (line !== "" && onLine(line)) {
        finish({ line, hasStoppedEarly: false });
      }
    });
    monitor.on("exit", () => finish({ line: null, hasStoppedEarly: true }));
  });
}
