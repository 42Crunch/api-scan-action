/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join, resolve } from "path";
import { writeFile, readFile, copyFile, mkdtemp } from "node:fs/promises";
import { promisify } from "node:util";
import { execFile } from "node:child_process";

import * as core from "@actions/core";
import { stringify } from "@xliic/preserving-json-yaml-parser";

import {
  findInstalledCli,
  getCliFilename,
  InstalledCli,
  type CliInstallConfig,
} from "./cli-ast.mjs";
import { runCli } from "./main.mjs";
import { logger } from "./logger.mjs";
import { bundle } from "./parse.mjs";
import { mkdtempSync } from "node:fs";
import { listScanConfigs } from "./api.mjs";

const asyncExecFile = promisify(execFile);

function env(name: string): string {
  if (typeof process.env[name] === "undefined") {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return process.env[name]!;
}

function cliInstallConfig(): CliInstallConfig {
  return {
    location: join(env("GITHUB_WORKSPACE"), ".42crunch", "versions"),
    temp: env("RUNNER_TEMP"),
  };
}

async function scan(
  rootDir: string,
  tmpDir: string,
  apiFile: string,
  scanconfFile: string,
  cli: InstalledCli,
  platformUrl: string,
  apiToken: string,
): Promise<void> {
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
}

(async () => {
  const logLevel = core.getInput("log-level", { required: true });
  const platformUrl = core.getInput("platform-url", { required: true });
  const apiToken = core.getInput("api-token", { required: false });

  const rootDir = resolve(process.cwd());

  const log = logger(logLevel);
  const config = cliInstallConfig();

  console.log(`Root directory: ${rootDir} ${config.temp} ${config.location}`);

  const installed = await findInstalledCli(config);

  const sampleApiId = "b8cc670a-0fc9-44e5-b926-2cb4bbb5b0d3";

  const configs = await listScanConfigs(
    sampleApiId,
    {
      platformUrl,
      apiToken,
      referer: "",
      userAgent: "",
      onboardingUrl: "",
      logger: undefined,
      reference: {
        branch: "",
        tag: "",
        pr: {
          id: "",
          target: "",
        },
      },
      repoName: "",
      cicdName: "",
      rootDir: "",
      apiTags: [],
      assessmentMaxWaitTime: 0,
      lineNumbers: false,
      defaultCollectionName: "",
    },
    log,
  );

  console.log("configs:", JSON.stringify(configs));

  // if (installed) {
  //   log.info(`Using cached 42c-ast ${installed.version}`);
  //   await runCli({ location: installed.location }, log);
  //   await scan(
  //     rootDir,
  //     config.temp,
  //     join(rootDir, "httpbin.yaml"),
  //     join(rootDir, ".42c/scan/samples/scanconf.json"),
  //     installed,
  //     platformUrl,
  //     apiToken,
  //   );
  // } else {
  //   throw new Error("No 42c-ast binary available and no update found");
  // }
})();
