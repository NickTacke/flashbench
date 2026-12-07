import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createAvrdude, prepareAvrdude } from "./adapters/avrdude.ts";
import { findOrInstallAvrdude } from "./adapters/avrdudeDownload.ts";
import { unpackBundledImages } from "./adapters/bundledImages.ts";
import { cacheDirectory } from "./adapters/cacheDirectory.ts";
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
import type { Flashers, ImageStore, PortLister, SerialReader } from "./core/ports.ts";

export type Tools = {
  ports: PortLister;
  serial: SerialReader;
  flashers: Flashers;
  images: ImageStore;
  // such as "esptool 5.3.1, avrdude 8.3"
  versions: string;
};

// gets uv, python, esptool, pyserial and avrdude ready; the first start downloads
// them, later ones take a moment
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
  const avrdude = await findOrInstallAvrdude(cacheDir, onStatus);

  onStatus("Getting esptool, avrdude and pyserial ready");
  const [esptoolVersion, avrdudeVersion] = await Promise.all([
    prepareEsptool(esptool),
    prepareAvrdude(avrdude),
    prepareSerialHelper(helper),
  ]);

  return {
    ports: createWatchedPortLister(helper),
    serial: createSerialReader(helper),
    flashers: { esptool: createEsptool(esptool), avrdude: createAvrdude(avrdude) },
    images,
    versions: `esptool ${esptoolVersion}, avrdude ${avrdudeVersion}`,
  };
}
