import type { UsbPort } from "./types.ts";

export type PortWatch = {
  // the ports that have a board, by address
  ports: ReadonlyMap<string, UsbPort>;
};

export type PortChanges = {
  watch: PortWatch;
  plugged: UsbPort[];
  unplugged: string[];
};

export function emptyWatch(): PortWatch {
  return { ports: new Map() };
}

// where a board stays while it is tested: a board on its own usb restarts into
// its bootloader and may come back at another address, but in the same usb
// socket; a board behind a usb serial chip keeps its address
export function boardSocket(port: UsbPort): string {
  if (port.device.connection === "native-usb" && port.location !== null) {
    return port.location;
  }

  return port.address;
}

// a port that is gone counts as unplugged at once, so a board swapped for
// another in the same socket starts a new run; the ports of held sockets are
// kept, because a native usb board's port drops off for a moment when it restarts,
// and a port that shows up in a held socket is that board coming back
export function comparePorts(
  watch: PortWatch,
  present: UsbPort[],
  heldSockets: ReadonlySet<string>,
): PortChanges {
  const isHeld = (port: UsbPort) => heldSockets.has(boardSocket(port));
  const ports = new Map<string, UsbPort>();
  const plugged = present.filter((port) => !watch.ports.has(port.address) && !isHeld(port));
  const presentAddresses = new Set(present.map((port) => port.address));
  const unplugged: string[] = [];

  for (const port of present) {
    ports.set(port.address, port);
  }

  for (const [address, port] of watch.ports) {
    if (presentAddresses.has(address)) {
      continue;
    }

    if (isHeld(port)) {
      ports.set(address, port);
      continue;
    }

    unplugged.push(address);
  }

  return { watch: { ports }, plugged, unplugged };
}
