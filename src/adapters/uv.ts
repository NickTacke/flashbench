import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

// three weeks old when pinned; it installs python, esptool and pyserial
export const UV_VERSION = "0.13.9";
// the newest 3.14 this uv downloads; requirements.txt is compiled for it
export const PYTHON_VERSION = "3.14.10";

type UvRelease = { asset: string; sha256: string };

const RELEASES: Record<string, UvRelease> = {
  "darwin-arm64": {
    asset: "uv-aarch64-apple-darwin.tar.gz",
    sha256: "5aeca67f2283f75235de40d0bd9c0a5bbc5fce23b6d48b3bf9fa1b2db08382ca",
  },
  "darwin-x64": {
    asset: "uv-x86_64-apple-darwin.tar.gz",
    sha256: "617a3211261b0fc739562f0071aa34e9739797c510208ede8e2977c30903d041",
  },
  "linux-x64": {
    asset: "uv-x86_64-unknown-linux-gnu.tar.gz",
    sha256: "a7fbaff2b9a271d85c1bdb540941090fd1ce011797b4abeb48e4dcd39c2471d5",
  },
  "linux-arm64": {
    asset: "uv-aarch64-unknown-linux-gnu.tar.gz",
    sha256: "0797542018e541a9288855df555c8077eed06f7a47d206362030480e8ecc9f3d",
  },
  "win32-x64": {
    asset: "uv-x86_64-pc-windows-msvc.zip",
    sha256: "edd61f7f5728a56cc62455386661860bdfc7bab65872f39b0c25bdcc1d8e1beb",
  },
};

export function uvReleaseFor(platform: string, arch: string): UvRelease | null {
  return RELEASES[`${platform}-${arch}`] ?? null;
}

const UV_BINARY = process.platform === "win32" ? "uv.exe" : "uv";

// a pinned copy in the cache, downloaded once, so every computer runs the same uv
export async function findOrInstallUv(cacheDir: string, onStatus: (text: string) => void) {
  const installDir = join(cacheDir, `uv-${UV_VERSION}`);
  const installed = findFile(installDir, UV_BINARY);
  if (installed !== null) {
    return installed;
  }

  const release = uvReleaseFor(process.platform, process.arch);
  if (release === null) {
    throw new Error(`no uv download for ${process.platform} ${process.arch}; install uv yourself`);
  }

  onStatus(`Downloading uv ${UV_VERSION} (first start only)`);
  await downloadUv(release, installDir);

  const downloaded = findFile(installDir, UV_BINARY);
  if (downloaded === null) {
    throw new Error(`uv archive ${release.asset} holds no ${UV_BINARY}`);
  }

  return downloaded;
}

async function downloadUv(release: UvRelease, installDir: string) {
  const url = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${release.asset}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`download ${url}: HTTP ${response.status}`);
  }

  const archive = new Uint8Array(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(archive).digest("hex");
  if (sha256 !== release.sha256) {
    throw new Error(`download ${url}: checksum ${sha256} does not match ${release.sha256}`);
  }

  rmSync(installDir, { recursive: true, force: true });
  mkdirSync(installDir, { recursive: true });
  const archivePath = join(installDir, release.asset);
  await Bun.write(archivePath, archive);

  const unpack = Bun.spawnSync([systemTar(), "-xf", archivePath, "-C", installDir]);
  rmSync(archivePath);
  if (unpack.exitCode !== 0) {
    throw new Error(`unpack ${release.asset}: ${unpack.stderr.toString().trim()}`);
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

function findFile(directory: string, name: string): string | null {
  if (!existsSync(directory)) {
    return null;
  }

  const entries = readdirSync(directory, { recursive: true, encoding: "utf8" });
  const match = entries.find(
    (entry) => entry === name || entry.endsWith(`/${name}`) || entry.endsWith(`\\${name}`),
  );

  return match === undefined ? null : join(directory, match);
}
