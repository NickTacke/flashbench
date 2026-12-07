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

// a port that is gone counts as unplugged at once, so a board swapped for
// another in the same socket starts a new run; held ports are kept, because
// esptool resets a native usb board and its port drops off for a moment
export function comparePorts(
  watch: PortWatch,
  present: UsbPort[],
  heldAddresses: ReadonlySet<string>,
): PortChanges {
  const ports = new Map<string, UsbPort>();
  const plugged = present.filter((port) => !watch.ports.has(port.address));
  const presentAddresses = new Set(present.map((port) => port.address));
  const unplugged: string[] = [];

  for (const port of present) {
    ports.set(port.address, port);
  }

  for (const [address, port] of watch.ports) {
    if (presentAddresses.has(address)) {
      continue;
    }

    if (heldAddresses.has(address)) {
      ports.set(address, port);
      continue;
    }

    unplugged.push(address);
  }

  return { watch: { ports }, plugged, unplugged };
}
