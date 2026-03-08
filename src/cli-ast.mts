/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { createHash } from "crypto";
import { createWriteStream, existsSync, writeFileSync, chmodSync } from "fs";
import { join } from "path";
import { pipeline } from "stream/promises";
import * as io from "@actions/io";
import type { Logger } from "@xliic/cicd-core-node";
import got from "got";
import { gt } from "semver";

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

export function findCachedCli(version: string, arch: string): string {
  const toolCache = process.env["RUNNER_TOOL_CACHE"];
  if (!toolCache) {
    return "";
  }

  const filename = getCliFilename();
  const binaryPath = join(toolCache, "42c-ast", version, arch, filename);
  const markerPath = join(toolCache, "42c-ast", version, arch, ".complete");

  if (existsSync(binaryPath) && existsSync(markerPath)) {
    return binaryPath;
  }

  return "";
}

export async function downloadAndCacheCli(
  manifest: CliAstManifestEntry,
  logger: Logger,
): Promise<string> {
  const runnerTemp = process.env["RUNNER_TEMP"];
  if (!runnerTemp) {
    throw new Error("RUNNER_TEMP environment variable is not set");
  }

  const toolCache = process.env["RUNNER_TOOL_CACHE"];
  if (!toolCache) {
    throw new Error("RUNNER_TOOL_CACHE environment variable is not set");
  }

  const filename = getCliFilename();
  const tempPath = join(
    runnerTemp,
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
    toolCache,
    "42c-ast",
    manifest.version,
    manifest.architecture,
  );
  await io.mkdirP(destDir);

  const destPath = join(destDir, filename);
  await io.cp(tempPath, destPath, { force: true });

  if (process.platform !== "win32") {
    chmodSync(destPath, 0o755);
  }

  writeFileSync(join(destDir, ".complete"), "");

  logger.info(`42c-ast ${manifest.version} installed to ${destPath}`);

  return destPath;
}

export async function ensureCliInstalled(
  repository: string,
  currentVersion: string,
  logger: Logger,
): Promise<string> {
  const platform = getCliAstPlatform();
  if (!platform) {
    throw new Error(
      `Unsupported platform: ${process.platform}/${process.arch}`,
    );
  }

  const cached = findCachedCli(currentVersion, platform);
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

  return downloadAndCacheCli(update, logger);
}
