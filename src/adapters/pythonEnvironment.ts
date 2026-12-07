import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import requirements from "./requirements.txt" with { type: "text" };
import { PYTHON_VERSION } from "./uv.ts";

const execFileAsync = promisify(execFile);

export type PythonEnvironment = { python: string; esptool: string };

// a virtual environment with esptool and pyserial, installed once per set of
// requirements, so later starts need no network
export async function findOrInstallPythonEnvironment(
  uv: string,
  cacheDir: string,
  onStatus: (text: string) => void,
): Promise<PythonEnvironment> {
  const fingerprint = createHash("sha256").update(`${PYTHON_VERSION}\n${requirements}`);
  const environmentDir = join(cacheDir, `python-env-${fingerprint.digest("hex").slice(0, 12)}`);
  const readyMarker = join(environmentDir, "flashbench-ready");
  if (existsSync(readyMarker)) {
    return programsIn(environmentDir);
  }

  onStatus(`Installing Python ${PYTHON_VERSION}, esptool and pyserial (first start only)`);
  rmSync(environmentDir, { recursive: true, force: true });
  await installEnvironment(uv, cacheDir, environmentDir);
  writeFileSync(readyMarker, "");

  return programsIn(environmentDir);
}

// uv checks every package, and the setuptools that builds esptool, against the
// hashes in requirements.txt; uv run and uv tool run skip that check
async function installEnvironment(uv: string, cacheDir: string, environmentDir: string) {
  // python and uv's downloads stay in the cache folder, out of reach of another uv
  const env = {
    ...process.env,
    UV_CACHE_DIR: join(cacheDir, "uv-cache"),
    UV_PYTHON_INSTALL_DIR: join(cacheDir, "python"),
  };
  const venvArgs = ["venv", "--quiet", "--managed-python", "--python", PYTHON_VERSION];
  await runUv(uv, [...venvArgs, environmentDir], env, `set up Python ${PYTHON_VERSION}`);

  const requirementsPath = join(environmentDir, "requirements.txt");
  writeFileSync(requirementsPath, requirements);
  const syncArgs = [
    ...["pip", "sync", "--quiet", "--python", environmentDir],
    ...["--require-hashes", "--require-build-hashes", "--build-constraints", requirementsPath],
  ];
  await runUv(uv, [...syncArgs, requirementsPath], env, "install esptool and pyserial");
}

async function runUv(uv: string, args: string[], env: NodeJS.ProcessEnv, task: string) {
  try {
    await execFileAsync(uv, args, { env });
  } catch (error) {
    const failed = error as { stderr?: string; message: string };

    throw new Error(`${task}: ${failed.stderr?.trim() || failed.message}`);
  }
}

function programsIn(environmentDir: string): PythonEnvironment {
  if (process.platform === "win32") {
    const scripts = join(environmentDir, "Scripts");

    return { python: join(scripts, "python.exe"), esptool: join(scripts, "esptool.exe") };
  }

  const bin = join(environmentDir, "bin");

  return { python: join(bin, "python"), esptool: join(bin, "esptool") };
}
