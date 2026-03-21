/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { createHash } from "crypto";
import { createWriteStream } from "fs";
import { access, chmod, readdir, writeFile } from "fs/promises";
import { join } from "path";
import { pipeline } from "stream/promises";
import * as io from "@actions/io";
import type { Logger } from "@xliic/cicd-core-node";
import got from "got";
import { gt, valid } from "semver";
import { promisify } from "util";
import { execFile } from "child_process";

export type CliAstPlatform =
  | "windows-amd64"
  | "darwin-arm64"
  | "darwin-amd64"
  | "linux-amd64";

export type CliAstManifestEntry = {
  name: string;
  architecture: CliAstPlatform;
  version: string;
  releaseDate: string;
  downloadUrl: string;
  sha256: string;
};

export type CliAstManifest = CliAstManifestEntry[];

export type CliInstallConfig = {
  location: string;
  temp: string;
};

export function getCliAstPlatform(): CliAstPlatform | undefined {
  const platform = process.platform;
  const arch = process.arch;

  if (platform === "win32") {
    return "windows-amd64";
  } else if (platform === "darwin" && arch === "arm64") {
    return "darwin-arm64";
  } else if (platform === "darwin" && arch === "x64") {
    return "darwin-amd64";
  } else if (platform === "linux" && arch === "x64") {
    return "linux-amd64";
  }
  return undefined;
}

export function getCliFilename(): string {
  return process.platform === "win32" ? "42c-ast.exe" : "42c-ast";
}

export async function readManifest(
  repository: string,
): Promise<CliAstManifest> {
  const base = repository.endsWith("/") ? repository : repository + "/";
  const url = new URL("42c-ast-manifest.json", base).toString();
  return got(url).json<CliAstManifest>();
}

export async function getCliUpdate(
  repository: string,
  currentVersion: string,
): Promise<CliAstManifestEntry | undefined> {
  const platform = getCliAstPlatform();
  if (!platform) {
    return undefined;
  }

  const manifest = await readManifest(repository);
  const entry = manifest.find((e) => e.architecture === platform);
  if (!entry) {
    return undefined;
  }

  if (currentVersion === "0.0.0") {
    return entry;
  }

  return gt(entry.version, currentVersion) ? entry : undefined;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function findCachedCli(
  version: string,
  arch: string,
  config: CliInstallConfig,
): Promise<string> {
  const filename = getCliFilename();
  const binaryPath = join(config.location, "42c-ast", version, arch, filename);
  const markerPath = join(
    config.location,
    "42c-ast",
    version,
    arch,
    ".complete",
  );

  if ((await fileExists(binaryPath)) && (await fileExists(markerPath))) {
    return binaryPath;
  }

  return "";
}

export type InstalledCli = {
  version: string;
  location: string;
};

export async function findInstalledCli(
  config: CliInstallConfig,
): Promise<InstalledCli | undefined> {
  const platform = getCliAstPlatform();
  if (!platform) {
    return undefined;
  }

  const baseDir = join(config.location, "42c-ast");
  if (!(await fileExists(baseDir))) {
    return undefined;
  }

  const versions = (await readdir(baseDir))
    .filter((v) => valid(v) !== null)
    .sort((a, b) => (gt(a, b) ? -1 : 1));

  for (const version of versions) {
    const location = await findCachedCli(version, platform, config);
    if (location) {
      return { version, location };
    }
  }

  return undefined;
}

export async function downloadAndCacheCli(
  manifest: CliAstManifestEntry,
  logger: Logger,
  config: CliInstallConfig,
): Promise<string> {
  const filename = getCliFilename();
  const tempPath = join(
    config.temp,
    `42c-ast-${manifest.version}-${Date.now()}`,
  );

  logger.info(
    `Downloading 42c-ast ${manifest.version} from ${manifest.downloadUrl}`,
  );

  const hash = createHash("sha256");
  const writeStream = createWriteStream(tempPath);

  await pipeline(
    got.stream(manifest.downloadUrl),
    async function* (source) {
      for await (const chunk of source) {
        hash.update(chunk);
        yield chunk;
      }
    },
    writeStream,
  );

  const actualSha256 = hash.digest("hex");
  if (actualSha256.toLowerCase() !== manifest.sha256.toLowerCase()) {
    throw new Error(
      `SHA256 mismatch for 42c-ast ${manifest.version}: expected ${manifest.sha256}, got ${actualSha256}`,
    );
  }

  const destDir = join(
    config.location,
    "42c-ast",
    manifest.version,
    manifest.architecture,
  );
  await io.mkdirP(destDir);

  const destPath = join(destDir, filename);
  await io.cp(tempPath, destPath, { force: true });

  if (process.platform !== "win32") {
    await chmod(destPath, 0o755);
  }

  await writeFile(join(destDir, ".complete"), "");

  logger.info(`42c-ast ${manifest.version} installed to ${destPath}`);

  return destPath;
}

export async function ensureCliInstalled(
  repository: string,
  currentVersion: string,
  logger: Logger,
  config: CliInstallConfig,
): Promise<string> {
  const platform = getCliAstPlatform();
  if (!platform) {
    throw new Error(
      `Unsupported platform: ${process.platform}/${process.arch}`,
    );
  }

  const cached = await findCachedCli(currentVersion, platform, config);
  if (cached) {
    logger.info(`Using cached 42c-ast ${currentVersion} at ${cached}`);
    return cached;
  }

  const update = await getCliUpdate(repository, currentVersion);
  if (!update) {
    throw new Error(
      `No 42c-ast binary found for platform ${platform} and version ${currentVersion}`,
    );
  }

  return downloadAndCacheCli(update, logger, config);
}
