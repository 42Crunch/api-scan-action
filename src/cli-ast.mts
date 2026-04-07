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

const asyncExecFile = promisify(execFile);

export async function scan(
  rootDir: string,
  tmpDir: string,
  apiFile: string,
  scanconfFile: string,
  cli: InstalledCli,
  platformUrl: string,
  apiToken: string,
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

  console.log(`Writing bundled OpenAPI spec to ${oasFilename}`, oasString);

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

  const scanEnv: Record<string, string> = {};

  scanEnv["API_KEY"] = apiToken;
  scanEnv["PLATFORM_HOST"] = platformUrl;

  const execMaxBuffer = 1024 * 1024 * 20; // 20MB

  const output = await asyncExecFile(cli.location, args, {
    cwd: scanDir,
    windowsHide: true,
    env: scanEnv,
    maxBuffer: execMaxBuffer,
  });

  console.log(output.stdout);

  const scanDirContents = await readdir(scanDir);
  console.log(`Contents of ${scanDir}:`, scanDirContents);

  return readFile(reportFilename);
}

export async function createScanConfigWithCliBinary(
  tmpDir: string,
  oasContent: string,
  tags: string[],
  cli: InstalledCli,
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

  const execMaxBuffer = 1024 * 1024 * 20; // 20MB

  await asyncExecFile(cli.location, args, {
    cwd: scanDir,
    windowsHide: true,
    maxBuffer: execMaxBuffer,
  });

  const scanconfigFilename = join(scanDir, "scanconfig.json");
  return scanconfigFilename;
}
