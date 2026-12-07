import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { unpackBundledImages } from "./adapters/bundledImages.ts";
import { cacheDirectory } from "./adapters/cacheDirectory.ts";
import { createDevPortLister } from "./adapters/devPorts.ts";
import { createEsptool, esptoolPath, prepareEsptool } from "./adapters/esptool.ts";
import { createImageStore, missingImages } from "./adapters/images.ts";
import {
  createSerialReader,
  createWatchedPortLister,
  installSerialHelper,
  prepareSerialHelper,
} from "./adapters/pyserial.ts";
import { findOrInstallPythonEnvironment } from "./adapters/pythonEnvironment.ts";
import { findOrInstallUv } from "./adapters/uv.ts";
import type { Esp32Flasher, ImageStore, PortLister, SerialReader } from "./core/ports.ts";

export type Tools = {
  ports: PortLister;
  serial: SerialReader;
  flasher: Esp32Flasher;
  images: ImageStore;
};

// gets uv, python, esptool and pyserial ready; the first start downloads them, later ones take a moment
export async function prepareTools(
  firmwareDirectory: string | undefined,
  onStatus: (text: string) => void,
): Promise<Tools> {
  const cacheDir = cacheDirectory();
  mkdirSync(cacheDir, { recursive: true });

  const imageDirectory =
    firmwareDirectory === undefined
      ? await unpackBundledImages(cacheDir)
      : resolve(firmwareDirectory);
  const images = createImageStore(imageDirectory);
  const missing = missingImages(images);
  if (missing.length > 0) {
    throw new Error(`firmware images missing:\n${missing.join("\n")}`);
  }

  const uv = await findOrInstallUv(cacheDir, onStatus);
  const python = await findOrInstallPythonEnvironment(uv, cacheDir, onStatus);
  const esptool = esptoolPath(python.esptool);
  const helper = installSerialHelper(python.python, cacheDir);

  onStatus("Getting esptool and pyserial ready");
  await Promise.all([prepareEsptool(esptool), prepareSerialHelper(helper)]);

  const ports =
    process.platform === "win32" ? createWatchedPortLister(helper) : createDevPortLister();

  return { ports, serial: createSerialReader(helper), flasher: createEsptool(esptool), images };
}
