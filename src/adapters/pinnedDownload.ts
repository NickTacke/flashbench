import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

// a release archive, checked against the sha256 it had when it was pinned
export type PinnedArchive = { url: string; sha256: string };

// downloads the archive, checks it and unpacks it into a fresh installDir
export async function downloadAndUnpack(archive: PinnedArchive, installDir: string) {
  const response = await fetch(archive.url);
  if (!response.ok) {
    throw new Error(`download ${archive.url}: HTTP ${response.status}`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== archive.sha256) {
    throw new Error(`download ${archive.url}: checksum ${sha256} does not match ${archive.sha256}`);
  }

  rmSync(installDir, { recursive: true, force: true });
  mkdirSync(installDir, { recursive: true });
  const fileName = basename(new URL(archive.url).pathname);
  const archivePath = join(installDir, fileName);
  await Bun.write(archivePath, bytes);

  const unpack = Bun.spawnSync([systemTar(), "-xf", archivePath, "-C", installDir]);
  rmSync(archivePath);
  if (unpack.exitCode !== 0) {
    throw new Error(`unpack ${fileName}: ${unpack.stderr.toString().trim()}`);
  }
}

// tar ships with macOS, Linux and Windows 10 and later, and reads zip files too;
// on Windows the one in System32, because a GNU tar from Git reads C: as a host
function systemTar(): string {
  if (process.platform !== "win32") {
    return "tar";
  }

  return join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
}

export function findFile(directory: string, name: string): string | null {
  if (!existsSync(directory)) {
    return null;
  }

  const entries = readdirSync(directory, { recursive: true, encoding: "utf8" });
  const match = entries.find(
    (entry) => entry === name || entry.endsWith(`/${name}`) || entry.endsWith(`\\${name}`),
  );

  return match === undefined ? null : join(directory, match);
}
