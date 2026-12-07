import type { DfuKind } from "./boardKinds.ts";
import type { DfuFlasher, PortLister } from "./ports.ts";
import { boardSocket } from "./portWatch.ts";
import { FlashError, type UsbPort } from "./types.ts";

// an uno r4's bootloader shows up about 0.5 s after the sketch is asked to
// restart, and its sketch port about 1 s after the write
export type HandoverTimeouts = { bootloaderMs: number; sketchPortMs: number };

export const HANDOVER_TIMEOUTS: HandoverTimeouts = { bootloaderMs: 5_000, sketchPortMs: 5_000 };
const POLL_PAUSE_MS = 100;

export type HandoverDeps = { dfuUtil: DfuFlasher; ports: PortLister; timeouts: HandoverTimeouts };

// a board with a dfu bootloader takes its sketch in four steps: its sketch
// restarts into the bootloader and its serial port goes away, the bootloader
// shows up as a usb device without a serial port, takes the image and starts it,
// and the sketch port comes back in the same usb socket, maybe at another address.
// Returns that port, or null when no port came back
export async function writeInDfuBootloader(
  port: UsbPort,
  kind: DfuKind,
  imagePath: string,
  deps: HandoverDeps,
  onProgress: (fraction: number) => void,
): Promise<UsbPort | null> {
  const { timeouts } = deps;
  await deps.dfuUtil.detach(port);

  const isInBootloader = await pollUntil(
    () => deps.dfuUtil.isInBootloader(port, kind),
    timeouts.bootloaderMs,
  );
  if (!isInBootloader) {
    const seconds = timeouts.bootloaderMs / 1000;
    const message = `the bootloader of the board on ${port.address} did not show up within ${seconds} s`;
    throw new FlashError("no-connection", message);
  }

  await deps.dfuUtil.writeImage(port, kind, imagePath, onProgress);

  return findPortInSocket(deps.ports, boardSocket(port), timeouts.sketchPortMs);
}

// the port in the socket once it is listed, or null when none is within timeoutMs
export function findPortInSocket(
  ports: PortLister,
  socket: string,
  timeoutMs: number,
): Promise<UsbPort | null> {
  const portInSocket = async () => {
    const present = await ports.listUsbPorts();

    return present.find((candidate) => boardSocket(candidate) === socket) ?? null;
  };

  return pollUntil(portInSocket, timeoutMs);
}

// asks until the answer is neither false nor null, or timeoutMs has passed
async function pollUntil<Answer>(ask: () => Promise<Answer>, timeoutMs: number): Promise<Answer> {
  const deadline = Date.now() + timeoutMs;
  let answer = await ask();

  while (!answer && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_PAUSE_MS));
    answer = await ask();
  }

  return answer;
}
