// compile | check: pins src/adapters/requirements.in into requirements.txt
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheDirectory } from "../src/adapters/cacheDirectory.ts";
import { findOrInstallUv, PYTHON_VERSION } from "../src/adapters/uv.ts";

const ADAPTERS = join(import.meta.dirname, "../src/adapters");
const PINNED = join(ADAPTERS, "requirements.txt");

// the requirement lines without their hashes, one per line
function pinsIn(requirements: string): string {
  const requirementLines = requirements.split("\n").filter((line) => /^[A-Za-z0-9]/.test(line));

  return requirementLines.map((line) => line.replace(/\s*\\$/, "")).join("\n");
}

// with the same uv as the app, for every platform at once; uv keeps the pinned
// versions that still fit, and fetches their hashes again because it would keep
// the old ones from a full requirements.txt
async function recompile(): Promise<string> {
  const uv = await findOrInstallUv(cacheDirectory(), (text) => process.stderr.write(`${text}…\n`));
  const scratch = mkdtempSync(join(tmpdir(), "flashbench-requirements-"));
  const output = join(scratch, "requirements.txt");
  writeFileSync(output, existsSync(PINNED) ? pinsIn(readFileSync(PINNED, "utf8")) : "");

  const args = [
    ...["pip", "compile", "--quiet", "--universal", "--generate-hashes"],
    ...["--python-version", PYTHON_VERSION],
    ...["--custom-compile-command", "bun run requirements:compile"],
    ...["requirements.in", "--output-file", output],
  ];
  const compiled = Bun.spawnSync([uv, ...args], { cwd: ADAPTERS, stderr: "pipe" });
  const result = readFileSync(output, "utf8");
  rmSync(scratch, { recursive: true });
  if (compiled.exitCode !== 0) {
    throw new Error(`compile requirements.in: ${compiled.stderr.toString().trim()}`);
  }

  return result;
}

async function check() {
  const isCurrent = (await recompile()) === readFileSync(PINNED, "utf8");
  if (isCurrent) {
    return;
  }

  process.stderr.write(
    "src/adapters/requirements.txt is not what requirements.in compiles to; run bun run requirements:compile\n",
  );
  process.exit(1);
}

const [command] = process.argv.slice(2);
if (command === "compile") {
  writeFileSync(PINNED, await recompile());
} else if (command === "check") {
  await check();
} else {
  process.stderr.write("usage: bun scripts/requirements.ts compile | check\n");
  process.exit(1);
}
