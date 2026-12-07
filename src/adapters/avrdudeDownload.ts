import { join } from "node:path";
import type { Avrdude } from "./avrdude.ts";
import { downloadAndUnpack, findFile, type PinnedArchive } from "./pinnedDownload.ts";

// released 2026-09-11; it writes avr boards through their bootloader
export const AVRDUDE_VERSION = "8.3";

const OFFICIAL = `https://github.com/avrdudes/avrdude/releases/download/v${AVRDUDE_VERSION}`;
// avrdude has no build for apple silicon, so flashbench builds its own with
// .github/workflows/avrdude.yml from the build/avrdude-arm64 branch
const OWN_BUILD = `https://github.com/NickTacke/flashbench/releases/download/avrdude-v${AVRDUDE_VERSION}`;

// fails the checksum on purpose until that release is published and pinned
const NOT_PUBLISHED_YET = "pin the sha256 of the avrdude-v8.3 release once it is published";

const RELEASES: Record<string, PinnedArchive> = {
  "darwin-arm64": {
    url: `${OWN_BUILD}/avrdude_v${AVRDUDE_VERSION}_macOS_arm64.tar.gz`,
    sha256: NOT_PUBLISHED_YET,
  },
  "darwin-x64": {
    url: `${OFFICIAL}/avrdude_v${AVRDUDE_VERSION}_macOS_64bit.tar.gz`,
    sha256: "ad0268e2d24dd4ade1366c783a5c1f25386d0a737b4b07494246a1eedbdfc9eb",
  },
  "linux-x64": {
    url: `${OFFICIAL}/avrdude_v${AVRDUDE_VERSION}_Linux_64bit.tar.gz`,
    sha256: "ef7461a5e09d666dcbeedb9bcb451cb21d0f1ce1c885a6700462bb6c9518fb46",
  },
  "linux-arm64": {
    url: `${OFFICIAL}/avrdude_v${AVRDUDE_VERSION}_Linux_ARM64.tar.gz`,
    sha256: "3644f7e43b0e65697ae02ed118e0691bee10439993b6026c9e0072dd44fe2983",
  },
  "win32-x64": {
    url: `${OFFICIAL}/avrdude-v${AVRDUDE_VERSION}-windows-x64.zip`,
    sha256: "8630c7d8bb9682a1685aaa9ad42550ae1131c9d13528f0d20975368ba615e9b0",
  },
};

export function avrdudeReleaseFor(platform: string, arch: string): PinnedArchive | null {
  return RELEASES[`${platform}-${arch}`] ?? null;
}

const AVRDUDE_BINARY = process.platform === "win32" ? "avrdude.exe" : "avrdude";

// FLASHBENCH_AVRDUDE when set, else a pinned copy in the cache, downloaded once
export async function findOrInstallAvrdude(
  cacheDir: string,
  onStatus: (text: string) => void,
): Promise<Avrdude> {
  const fromEnvironment = process.env.FLASHBENCH_AVRDUDE;
  if (fromEnvironment) {
    return { command: [fromEnvironment], config: null };
  }

  const installDir = join(cacheDir, `avrdude-${AVRDUDE_VERSION}`);
  const installed = avrdudeIn(installDir);
  if (installed !== null) {
    return installed;
  }

  const release = avrdudeReleaseFor(process.platform, process.arch);
  if (release === null) {
    const platform = `${process.platform} ${process.arch}`;
    throw new Error(`no avrdude download for ${platform}; set FLASHBENCH_AVRDUDE to an avrdude`);
  }

  onStatus(`Downloading avrdude ${AVRDUDE_VERSION} (first start only)`);
  await downloadAndUnpack(release, installDir);

  const downloaded = avrdudeIn(installDir);
  if (downloaded === null) {
    throw new Error(`${release.url} holds no ${AVRDUDE_BINARY} with an avrdude.conf`);
  }

  return downloaded;
}

function avrdudeIn(installDir: string): Avrdude | null {
  const program = findFile(installDir, AVRDUDE_BINARY);
  const config = findFile(installDir, "avrdude.conf");

  return program === null || config === null ? null : { command: [program], config };
}
