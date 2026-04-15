import {
  writeFile,
  readFile,
  copyFile,
  mkdtemp,
  mkdir,
  readdir,
} from "node:fs/promises";
import { stringify } from "@xliic/preserving-json-yaml-parser";
import {
  findInstalledCli,
  getCliFilename,
  InstalledCli,
  type CliInstallConfig,
} from "./cli-ast-install.mjs";
import { bundle } from "./parse.mjs";
import { join, dirname } from "path";
import { execFile } from "node:child_process";
import { promisify } from "util";
import type { Logger } from "@xliic/cicd-core-node";

const asyncExecFile = promisify(execFile);

export async function scan(
  rootDir: string,
  tmpDir: string,
  apiFile: string,
  scanconfFile: string,
  cli: InstalledCli,
  platformUrl: string,
  apiToken: string,
  env: Record<string, string>,
  logger: Logger,
): Promise<Buffer> {
  const [bundled, bundlingError] = await bundle(rootDir, apiFile);
  if (bundlingError) {
    throw bundlingError;
  }

  const oasString = stringify(bundled[0]);

  const scanDir = await mkdtemp(join(tmpDir, "scan-"));

  const oasFilename = join(scanDir, "openapi.json");
  const scanconfFilename = join(scanDir, "scanconf.json");
  const reportFilename = join(scanDir, "report.json");

  const scanconfString = await readFile(scanconfFile, { encoding: "utf8" });

  await writeFile(oasFilename, oasString, { encoding: "utf8" });
  await writeFile(scanconfFilename, scanconfString, { encoding: "utf8" });

  const args = [
    "scan",
    "run",
    "openapi.json",
    "--conf-file",
    "scanconf.json",
    "--output",
    "report.json",
    "--output-format",
    "json",
    "--verbose",
    "error",
    "--enrich=false",
  ];

  const scanEnv: Record<string, string> = { ...env };

  scanEnv["API_KEY"] = apiToken;
  scanEnv["PLATFORM_HOST"] = platformUrl;

  logger.info(`Running: ${cli.location} ${args.join(" ")}`);
  logger.debug(`Working directory: ${scanDir}`);
  const logEnv = { ...scanEnv, API_KEY: "***" };
  logger.debug(`Environment: ${JSON.stringify(logEnv)}`);

  const execMaxBuffer = 1024 * 1024 * 20; // 20MB

  try {
    const output = await asyncExecFile(cli.location, args, {
      cwd: scanDir,
      windowsHide: true,
      env: scanEnv,
      maxBuffer: execMaxBuffer,
    });
    if (output.stdout) {
      logger.debug(`stdout: ${output.stdout.trim()}`);
    }
    if (output.stderr) {
      logger.debug(`stderr: ${output.stderr.trim()}`);
    }
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; code?: number | string; message: string };
    if (execErr.stdout) logger.error(`stdout: ${execErr.stdout.trim()}`);
    if (execErr.stderr) logger.error(`stderr: ${execErr.stderr.trim()}`);
    throw new Error(`42c-ast scan run failed (exit code ${execErr.code ?? "unknown"}): ${execErr.message}`);
  }

  const scanDirContents = await readdir(scanDir);

  return readFile(reportFilename);
}

export async function createScanConfigWithCliBinary(
  tmpDir: string,
  oasContent: string,
  tags: string[],
  cli: InstalledCli,
  env: Record<string, string>,
  logger: Logger,
): Promise<string> {
  const scanDir = await mkdtemp(join(tmpDir, "scan-conf-"));
  const oasFilename = join(scanDir, "openapi.json");

  const args = [
    "scan",
    "conf",
    "generate",
    "--output-format",
    "json",
    "--output",
    "scanconfig.json",
  ];

  // re-enable when tagging is supported
  if (tags.length > 0) {
    args.push("--tag", tags.join(","));
  }

  args.push("openapi.json");

  await writeFile(oasFilename, oasContent, { encoding: "utf8" });

  logger.debug(`Running: ${cli.location} ${args.join(" ")}`);
  logger.debug(`Working directory: ${scanDir}`);
  if (Object.keys(env).length > 0) {
    logger.debug(`Environment: ${JSON.stringify(env)}`);
  }

  const execMaxBuffer = 1024 * 1024 * 20; // 20MB

  try {
    const output = await asyncExecFile(cli.location, args, {
      cwd: scanDir,
      windowsHide: true,
      env: Object.keys(env).length > 0 ? env : undefined,
      maxBuffer: execMaxBuffer,
    });
    if (output.stdout) {
      logger.debug(`stdout: ${output.stdout.trim()}`);
    }
    if (output.stderr) {
      logger.debug(`stderr: ${output.stderr.trim()}`);
    }
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; code?: number | string; message: string };
    if (execErr.stdout) logger.error(`stdout: ${execErr.stdout.trim()}`);
    if (execErr.stderr) logger.error(`stderr: ${execErr.stderr.trim()}`);
    throw new Error(`42c-ast scan conf generate failed (exit code ${execErr.code ?? "unknown"}): ${execErr.message}`);
  }

  const scanconfigFilename = join(scanDir, "scanconfig.json");
  return scanconfigFilename;
}
