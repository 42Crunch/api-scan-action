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
import { readFile } from "node:fs/promises";
import {
  listScanConfigs,
  readScanConfig,
  createScanConfig,
  readApi,
  stringifyTags,
} from "./api.mjs";
import { createScanConfigWithCliBinary, scan } from "./cli-ast.mjs";
import { uploadReport } from "./upload-report.mjs";

const asyncExecFile = promisify(execFile);

const PLATFORM_SERVICE = "services.dev.42crunch.com:8001";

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

  //const sampleApiId = "b8cc670a-0fc9-44e5-b926-2cb4bbb5b0d3";
  const sampleApiId2 = "749e4da9-368a-4098-8e1e-ce1adc738c6e";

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

  log.info(`Listing scan configurations for API ${sampleApiId2}`);
  const configs = await listScanConfigs(sampleApiId2, auditOptions, log);
  log.debug(`Found ${configs.num ?? 0} scan configuration(s)`);

  const api = await readApi(sampleApiId2, auditOptions, log);
  log.info(`API: ${api.desc.name} (${api.desc.id})`);
  log.info(`API tags: ${stringifyTags(api.tags ?? []).join(", ")}`);

  if (true) {
    return;
  }

  const refEntry = configs.list?.find(
    (c) => c.configuration?.reference === true,
  );

  let scanToken: string;
  const scanConfPath = join(
    rootDir,
    ".42c",
    "scan",
    "samples",
    "scanconf.json",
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
    if (!scanConfigWithFiles.token) {
      throw new Error(
        `Reference scan configuration ${refId} has no scan token`,
      );
    }

    scanToken = scanConfigWithFiles.token;

    mkdirSync(join(rootDir, ".42c", "scan", "samples"), { recursive: true });
    writeFileSync(
      scanConfPath,
      Buffer.from(scanConfigWithFiles.file, "base64"),
    );
    log.info(`Reference scan configuration saved to ${scanConfPath}`);
  } else {
    log.info(`No reference scan configuration found for API ${sampleApiId2}`);

    const apiFile = join(rootDir, "httpbin.yaml");

    const [bundled, bundlingError] = await bundle(rootDir, apiFile);
    if (bundlingError) {
      throw bundlingError;
    }

    const generatedConfigFile = await createScanConfigWithCliBinary(
      config.temp,
      JSON.stringify(bundled[0]),
      [],
      installed,
      scanConfPath,
    );

    const configContent = JSON.parse(
      await readFile(generatedConfigFile, { encoding: "utf8" }),
    );
    const newConfigId = await createScanConfig(
      sampleApiId2,
      "test",
      configContent,
      auditOptions,
      log,
    );
    log.info(`New scan configuration created: ${newConfigId}`);

    const newConfig = await readScanConfig(newConfigId, auditOptions, log);
    if (!newConfig.token) {
      throw new Error("No scan token received from platform");
    }
    scanToken = newConfig.token;
  }

  if (installed) {
    log.info(`Using cached 42c-ast ${installed.version}`);
    await runCli({ location: installed.location }, log);
    const reportBuffer = await scan(
      rootDir,
      config.temp,
      join(rootDir, "httpbin.yaml"),
      scanConfPath,
      installed,
      platformUrl,
      apiToken,
    );
    log.info("Scan complete, uploading report...");
    await uploadReport(PLATFORM_SERVICE, scanToken, reportBuffer, log);
  } else {
    throw new Error("No 42c-ast binary available and no update found");
  }
})();
