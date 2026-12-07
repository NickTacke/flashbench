import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const PARTITION_ENTRY_BYTES = 32;
const PARTITION_MAGIC = [0xaa, 0x50];
const APP_PARTITION_TYPE = 0x00;
const ENTRY_TYPE_OFFSET = 2;
const ENTRY_FLASH_OFFSET = 4;

const SOURCE_EXTENSIONS = [".ino", ".h", ".cpp"];

export function firstAppOffset(partitionTable: Uint8Array): number {
  const view = new DataView(
    partitionTable.buffer,
    partitionTable.byteOffset,
    partitionTable.byteLength,
  );

  for (
    let start = 0;
    start + PARTITION_ENTRY_BYTES <= partitionTable.length;
    start += PARTITION_ENTRY_BYTES
  ) {
    const isEntry =
      partitionTable[start] === PARTITION_MAGIC[0] &&
      partitionTable[start + 1] === PARTITION_MAGIC[1];
    if (!isEntry) {
      break;
    }

    if (partitionTable[start + ENTRY_TYPE_OFFSET] === APP_PARTITION_TYPE) {
      return view.getUint32(start + ENTRY_FLASH_OFFSET, true);
    }
  }

  throw new Error("partition table has no app partition");
}

// the arduino core pads the merged image with 0xFF up to the flash size; this cuts
// it right after the app. Cutting trailing 0xFF instead would be wrong: the app
// ends with a checksum and a SHA-256 that can themselves end in 0xFF
export function trimToAppEnd(
  mergedImage: Uint8Array,
  appImage: Uint8Array,
  appOffset: number,
): Uint8Array {
  const appEnd = appOffset + appImage.length;

  if (appImage.length === 0) {
    throw new Error("app image is empty");
  }

  if (appEnd > mergedImage.length) {
    throw new Error(
      `app image ends at ${appEnd}, past the end of the merged image (${mergedImage.length} bytes)`,
    );
  }

  const mergedApp = mergedImage.subarray(appOffset, appEnd);
  if (!Buffer.from(mergedApp).equals(Buffer.from(appImage))) {
    throw new Error(`merged image does not hold the app image at offset ${appOffset}`);
  }

  return mergedImage.subarray(0, appEnd);
}

function sourcePaths(sketchDirectory: string, subdirectory = ""): string[] {
  const entries = readdirSync(join(sketchDirectory, subdirectory), { withFileTypes: true });

  return entries.flatMap((entry) => {
    const path = subdirectory ? `${subdirectory}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      return sourcePaths(sketchDirectory, path);
    }

    const isSource = SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension));

    return isSource ? [path] : [];
  });
}

// a fingerprint of a sketch's sources, kept next to the built images so they can't drift
export function sourceHash(sketchDirectory: string): string {
  const hash = createHash("sha256");

  for (const path of sourcePaths(sketchDirectory).sort()) {
    hash.update(`${path}\n${readFileSync(join(sketchDirectory, path), "utf8")}\n`);
  }

  return hash.digest("hex");
}
