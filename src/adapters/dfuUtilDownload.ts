import { join } from "node:path";
import type { DfuUtil } from "./dfuUtil.ts";
import { downloadAndUnpack, findFile, type PinnedArchive } from "./pinnedDownload.ts";

// released 2026-11-16: upstream dfu-util with Arduino's -Q option, which the Uno
// R4 needs to leave its bootloader, and libusb built in; Arduino builds it for
// every system flashbench runs on, Apple silicon too
export const DFU_UTIL_VERSION = "0.11-arduino6";

const RELEASE = `https://github.com/arduino/dfu-util/releases/download/v${DFU_UTIL_VERSION}`;

const archive = (target: string, sha256: string): PinnedArchive => ({
  url: `${RELEASE}/dfu-util-${DFU_UTIL_VERSION}-${target}.tar.gz`,
  sha256,
});

const RELEASES: Record<string, PinnedArchive> = {
  "darwin-arm64": archive(
    "darwin_arm64",
    "25ff88faf26779bae11101d04d1b2449822f27a6c1523f5197f0a295c75ab9f7",
  ),
  "darwin-x64": archive(
    "darwin_amd64",
    "e8d51a8ec8d3709534b6a8cceb7187a1bad3904e80048a013c2ec926843ea774",
  ),
  "linux-x64": archive(
    "linux_amd64",
    "4fcf15936c76ecad2d32cd451ebc932274a714076053736a58cf3cb6a335e268",
  ),
  "linux-arm64": archive(
    "linux_arm64",
    "e88ce1fa7b75405552df82688777fb32e17fd1d74c1bc7a9563596f1c6e830e0",
  ),
  "win32-x64": archive(
    "windows_amd64",
    "d8f449c90520b015503b1116b4482e7cde3a22f1f329685298b29d00f506d2a0",
  ),
};

export function dfuUtilReleaseFor(platform: string, arch: string): PinnedArchive | null {
  return RELEASES[`${platform}-${arch}`] ?? null;
}

const DFU_UTIL_BINARY = process.platform === "win32" ? "dfu-util.exe" : "dfu-util";

// FLASHBENCH_DFU_UTIL when set, else a pinned copy in the cache, downloaded once
export async function findOrInstallDfuUtil(
  cacheDir: string,
  onStatus: (text: string) => void,
): Promise<DfuUtil> {
  const fromEnvironment = process.env.FLASHBENCH_DFU_UTIL;
  if (fromEnvironment) {
    return [fromEnvironment];
  }

  const installDir = join(cacheDir, `dfu-util-${DFU_UTIL_VERSION}`);
  const installed = findFile(installDir, DFU_UTIL_BINARY);
  if (installed !== null) {
    return [installed];
  }

  const release = dfuUtilReleaseFor(process.platform, process.arch);
  if (release === null) {
    const platform = `${process.platform} ${process.arch}`;
    throw new Error(`no dfu-util download for ${platform}; set FLASHBENCH_DFU_UTIL to a dfu-util`);
  }

  onStatus(`Downloading dfu-util ${DFU_UTIL_VERSION} (first start only)`);
  await downloadAndUnpack(release, installDir);

  const downloaded = findFile(installDir, DFU_UTIL_BINARY);
  if (downloaded === null) {
    throw new Error(`${release.url} holds no ${DFU_UTIL_BINARY}`);
  }

  return [downloaded];
}
