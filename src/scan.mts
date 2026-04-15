/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join, resolve } from "path";

import * as core from "@actions/core";

import { findInstalledCli, type CliInstallConfig } from "./cli-ast-install.mjs";
import { runCli } from "./main.mjs";
import { logger } from "./logger.mjs";
import { bundle } from "./parse.mjs";
import { copyFile, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import {
  listScanConfigs,
  readScanConfig,
  createScanConfig,
  readApi,
  readScanReport,
  stringifyTags,
} from "./api.mjs";
import { createScanConfigWithCliBinary, scan } from "./cli-ast.mjs";
import { uploadReport } from "./upload-report.mjs";
import { readConfig, type ClassicAuditConfig } from "./config.mjs";
import { findMappedApis, findDiscoveredApis, type DiscoveryOptions } from "./discovery.mjs";
import {
  type FileScanMap,
  type ScanApiFound,
  type ScanResult,
  getScanFailures,
  displayScanReport,
} from "./scan-result.mjs";


function env(name: string): string {
  if (typeof process.env[name] === "undefined") {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return process.env[name]!;
}

function getReference() {
  const BRANCH_PREFIX = "refs/heads/";
  const TAG_PREFIX = "refs/tags/";
  const PR_PREFIX = "refs/pull/";
  const ref = env("GITHUB_REF");

  if (ref.startsWith(BRANCH_PREFIX)) {
    return { branch: ref.substring(BRANCH_PREFIX.length) };
  }
  if (ref.startsWith(TAG_PREFIX)) {
    return { tag: ref.substring(TAG_PREFIX.length) };
  }
  if (ref.startsWith(PR_PREFIX)) {
    const pr = ref.substring(PR_PREFIX.length, ref.length - "/merge".length);
    return { pr: { id: pr, target: env("GITHUB_BASE_REF") } };
  }
}

function cliInstallConfig(): CliInstallConfig {
  return {
    location: join(env("GITHUB_WORKSPACE"), ".42crunch", "versions"),
    temp: env("RUNNER_TEMP"),
  };
}

(async () => {
  const githubServerUrl = env("GITHUB_SERVER_URL");
  const githubRepository = env("GITHUB_REPOSITORY");
  const repositoryUrl = `${githubServerUrl}/${githubRepository}`;
  const logLevel = core.getInput("log-level", { required: true });
  const platformUrl = core.getInput("platform-url", { required: true });
  const apiToken = core.getInput("api-token", { required: false });
  const rootDirectory = core.getInput("root-directory", { required: false });
  const rootDir = resolve(process.cwd(), rootDirectory || ".");
  const scanEnvInput = core.getInput("scan-env", { required: false });
  const platformServices = core.getInput("platform-services", { required: false }) || "services.42crunch.com:8001";

  const reference = getReference();
  if (!reference) {
    core.setFailed("Unable to get the branch/tag/PR name");
    return;
  }

  const log = logger(logLevel);
  const config = cliInstallConfig();

  const [auditOptions, auditConfig, scanConfig] = readConfig({
    rootDir,
    platformUrl,
    apiToken,
    repoName: repositoryUrl,
    reference,
    logger: log,
    cicdName: "github",
    referer: repositoryUrl,
    userAgent: "GithubAction-CICD/2.0",
  });

  // action input env takes precedence over config file env
  const mergedScanEnv = { ...scanConfig.env, ...parseScanEnv(scanEnvInput) };

  const classicConfig = auditConfig as ClassicAuditConfig;

  const discoveryOptions: DiscoveryOptions = {
    platformUrl: auditOptions.platformUrl,
    apiToken: auditOptions.apiToken,
    rootDir: auditOptions.rootDir,
    repoName: auditOptions.repoName,
    reference: auditOptions.reference,
  };

  const mappedResult = await findMappedApis(
    auditOptions.rootDir,
    classicConfig.mappedFiles ?? {},
    log,
  );

  const discoveredResult = await findDiscoveredApis(
    discoveryOptions,
    classicConfig.discovery?.search ?? [],
    new Set(mappedResult.matched.map((m) => m.filename)),
    log,
  );

  log.info(
    `Found ${mappedResult.matched.length} mapped API(s), ` +
    `${discoveredResult.matched.length} discovered API(s), ` +
    `${discoveredResult.unmatched.length} unmatched`,
  );

  const installed = await findInstalledCli(config);

  const scanFiles: FileScanMap = new Map();

  for (const filename of [...mappedResult.missing, ...discoveredResult.unmatched]) {
    scanFiles.set(filename, { found: false });
  }

  for (const { apiId, filename } of [...mappedResult.matched, ...discoveredResult.matched]) {
    const entry: ScanApiFound = {
      apiId,
      found: true,
      scanned: false,
      reportUploaded: false,
    };

    const scanConfPath = join(config.temp, `scanconf-${apiId}.json`);

    log.info(`Listing scan configurations for API ${apiId}`);
    const configs = await listScanConfigs(apiId, auditOptions, log);
    log.debug(`Found ${configs.num ?? 0} scan configuration(s)`);

    const api = await readApi(apiId, auditOptions, log);
    log.info(`API: ${api.desc.name} (${api.desc.id})`);
    const tags = stringifyTags(api.tags ?? []);
    log.info(`API tags: ${tags.join(", ")}`);

    const refEntry = configs.list?.find(
      (c) => c.configuration?.reference === true,
    );

    let scanToken: string;

    if (refEntry?.configuration) {
      const refId = refEntry.configuration.id;
      log.info(
        `Reference scan configuration found: ${refEntry.configuration.name} (${refId})`,
      );

      const scanConfigWithFiles = await readScanConfig(
        refId,
        auditOptions,
        log,
      );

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
      entry.configId = refId;

      await writeFile(
        scanConfPath,
        Buffer.from(scanConfigWithFiles.file, "base64"),
      );
      log.info(`Reference scan configuration saved to ${scanConfPath}`);
    } else {
      log.info(`No reference scan configuration found for API ${apiId}`);

      const apiFile = join(rootDir, filename);

      const [bundled, bundlingError] = await bundle(rootDir, apiFile);
      if (bundlingError) {
        throw bundlingError;
      }

      const generatedConfigFile = await createScanConfigWithCliBinary(
        config.temp,
        JSON.stringify(bundled[0]),
        tags,
        installed,
        mergedScanEnv,
        log,
      );

      await copyFile(generatedConfigFile, scanConfPath);

      const configContent = JSON.parse(
        await readFile(generatedConfigFile, { encoding: "utf8" }),
      );
      const newConfigId = await createScanConfig(
        apiId,
        "default",
        configContent,
        auditOptions,
        log,
      );
      log.info(`New scan configuration created: ${newConfigId}`);

      await delay(5000); // wait for the platform to process the new configuration

      const newConfig = await readScanConfig(newConfigId, auditOptions, log);
      if (!newConfig.token) {
        throw new Error("No scan token received from platform");
      }
      scanToken = newConfig.token;
      entry.configId = newConfigId;
    }

    if (installed) {
      log.info(`Using cached 42c-ast ${installed.version}`);
      await runCli({ location: installed.location }, log);
      const reportBuffer = await scan(
        rootDir,
        config.temp,
        join(rootDir, filename),
        scanConfPath,
        installed,
        platformUrl,
        apiToken,
        mergedScanEnv,
        log,
      );
      entry.scanned = true;
      log.info("Scan complete, uploading report...");
      await uploadReport(platformServices, scanToken, reportBuffer, log);
      entry.reportUploaded = true;
      await delay(5000); // wait for the platform to process the new report

      const updatedConfigs = await listScanConfigs(apiId, auditOptions, log);
      const reportEntries =
        updatedConfigs.list?.flatMap((c) => (c.report ? [c.report] : [])) ?? [];
      for (const reportEntry of reportEntries) {
        const report = await readScanReport(reportEntry.taskId, auditOptions, log);
        entry.sqgPass = report.sqgPass;
        entry.reportId = report.taskId;
      }
    } else {
      throw new Error("No 42c-ast binary available and no update found");
    }

    scanFiles.set(filename, entry);
  }

  const result: ScanResult = {
    files: scanFiles,
    failures: getScanFailures(scanFiles),
  };

  displayScanReport(result.files, log, platformUrl);

  if (result.failures > 0) {
    core.setFailed(`${result.failures} API(s) failed the SQG check`);
  }
})().catch((err) => {
  core.setFailed(err instanceof Error ? err.message : String(err));
});

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseScanEnv(input: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of input.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1);
    if (key) result[key] = value;
  }
  return result;
}
