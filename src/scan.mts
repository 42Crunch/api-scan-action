/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join, resolve } from "path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";

import * as core from "@actions/core";

import {
  findInstalledCli,
  getCliFilename,
  InstalledCli,
  type CliInstallConfig,
} from "./cli-ast-install.mjs";
import { runCli } from "./main.mjs";
import { logger } from "./logger.mjs";
import { bundle } from "./parse.mjs";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { listScanConfigs, readScanConfig } from "./api.mjs";
import { createScanConfigWithCliBinary } from "./cli-ast.mjs";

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

  const auditOptions = {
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
  };

  log.info(`Listing scan configurations for API ${sampleApiId}`);
  const configs = await listScanConfigs(sampleApiId, auditOptions, log);
  log.debug(`Found ${configs.num ?? 0} scan configuration(s)`);

  const refEntry = configs.list?.find(
    (c) => c.configuration?.reference === true,
  );

  if (refEntry?.configuration) {
    const refId = refEntry.configuration.id;
    log.info(
      `Reference scan configuration found: ${refEntry.configuration.name} (${refId})`,
    );

    const scanConfigWithFiles = await readScanConfig(refId, auditOptions, log);

    if (!scanConfigWithFiles.file) {
      throw new Error(
        `Reference scan configuration ${refId} has no file content`,
      );
    }

    const scanConfDir = join(rootDir, ".42c", "scan", "samples");
    mkdirSync(scanConfDir, { recursive: true });
    const scanConfPath = join(scanConfDir, "scanconf.json");
    writeFileSync(
      scanConfPath,
      Buffer.from(scanConfigWithFiles.file, "base64"),
    );
    log.info(`Reference scan configuration saved to ${scanConfPath}`);
  } else {
    log.info(`No reference scan configuration found for API ${sampleApiId}`);

    const apiFile = join(rootDir, "httpbin.yaml");

    const [bundled, bundlingError] = await bundle(rootDir, apiFile);
    if (bundlingError) {
      throw bundlingError;
    }

    const scanConfigFile = await createScanConfigWithCliBinary(
      config.temp,
      JSON.stringify(bundled[0]),
      [],
      installed,
      join(rootDir, ".42c/scan/samples/scanconf.json"),
    );

    console.log("scanConfigFile:", scanConfigFile);
  }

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
