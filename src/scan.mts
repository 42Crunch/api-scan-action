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
import { findDiscoveredApis, type DiscoveryOptions } from "./discovery.mjs";

const PLATFORM_SERVICE = "services.dev.42crunch.com:8001";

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

  const reference = getReference();
  if (!reference) {
    core.setFailed("Unable to get the branch/tag/PR name");
    return;
  }

  const log = logger(logLevel);
  const config = cliInstallConfig();

  const [auditOptions, auditConfig] = readConfig({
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

  const classicConfig = auditConfig as ClassicAuditConfig;

  const discoveryOptions: DiscoveryOptions = {
    platformUrl: auditOptions.platformUrl,
    apiToken: auditOptions.apiToken,
    rootDir: auditOptions.rootDir,
    repoName: auditOptions.repoName,
    reference: auditOptions.reference,
  };

  const discoveryResult = await findDiscoveredApis(
    discoveryOptions,
    classicConfig.discovery?.search ?? [],
    classicConfig.mappedFiles ?? {},
    log,
  );

  log.info(
    `Found ${discoveryResult.matched.length} matched API(s), ${discoveryResult.unmatched.length} unmatched`,
  );

  const installed = await findInstalledCli(config);

  for (const { apiId, filename } of discoveryResult.matched) {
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
      );
      log.info("Scan complete, uploading report...");
      await uploadReport(PLATFORM_SERVICE, scanToken, reportBuffer, log);
      await delay(5000); // wait for the platform to process the new report

      const updatedConfigs = await listScanConfigs(apiId, auditOptions, log);
      const reportEntries = updatedConfigs.list?.flatMap((c) =>
        c.report ? [c.report] : [],
      ) ?? [];
      log.info(`Scan reports for API ${apiId}:`);
      for (const entry of reportEntries) {
        const report = await readScanReport(entry.taskId, auditOptions, log);
        log.info(`  report ${report.taskId}: sqgPass=${report.sqgPass}`);
      }
    } else {
      throw new Error("No 42c-ast binary available and no update found");
    }
  }
})();

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
