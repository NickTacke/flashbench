// trim <merged.bin> <app.bin> <partitions.bin> | hash | check
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { firstAppOffset, sourceHash, trimToAppEnd } from "./firmwareImages.ts";

const ROOT = join(import.meta.dirname, "..");
const SKETCH = join(ROOT, "firmware/hello-world");
const BUILD_INFO = join(ROOT, "images/build-info.json");

function trim(mergedPath: string, appPath: string, partitionsPath: string) {
  const appOffset = firstAppOffset(readFileSync(partitionsPath));
  const trimmed = trimToAppEnd(readFileSync(mergedPath), readFileSync(appPath), appOffset);

  writeFileSync(mergedPath, trimmed);
}

function check() {
  const buildInfo = JSON.parse(readFileSync(BUILD_INFO, "utf8")) as { sourceSha256?: string };
  const current = sourceHash(SKETCH);
  if (buildInfo.sourceSha256 === current) {
    return;
  }

  process.stderr.write(
    "images/ was built from other sources than firmware/hello-world; run npm run firmware:build\n",
  );
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
if (command === "trim" && args.length === 3) {
  const [mergedPath = "", appPath = "", partitionsPath = ""] = args;
  trim(mergedPath, appPath, partitionsPath);
} else if (command === "hash") {
  process.stdout.write(`${sourceHash(SKETCH)}\n`);
} else if (command === "check") {
  check();
} else {
  process.stderr.write(
    "usage: node scripts/firmware.ts trim <merged.bin> <app.bin> <partitions.bin> | hash | check\n",
  );
  process.exit(1);
}
