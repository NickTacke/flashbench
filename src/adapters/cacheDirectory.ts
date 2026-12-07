import { homedir } from "node:os";
import { join } from "node:path";

// where flashbench keeps uv, the serial helper and the unpacked images
export function cacheDirectory(): string {
  const fromEnvironment = process.env.FLASHBENCH_CACHE;
  if (fromEnvironment) {
    return fromEnvironment;
  }

  if (process.platform === "win32") {
    return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData/Local"), "flashbench");
  }

  if (process.platform === "darwin") {
    return join(homedir(), "Library/Caches/flashbench");
  }

  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "flashbench");
}
