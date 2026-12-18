/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { resolve } from "path";

import * as core from "@actions/core";

import { logger } from "./logger.mjs";

import { scan, cliFind } from "@xliic/cicd-core-node";

import { env, cliInstallConfig } from "./util.mjs";
import { setupProxy } from "./proxy.mjs";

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

(async () => {
  const ignoreNetworkErrors = core.getInput("ignore-network-errors") === "true";
  try {
    const githubServerUrl = env("GITHUB_SERVER_URL");
    const githubRepository = env("GITHUB_REPOSITORY");
    const repositoryUrl = `${githubServerUrl}/${githubRepository}`;
    const logLevel = core.getInput("log-level", { required: true });
    const platformUrl = core.getInput("platform-url", { required: true });
    const apiToken = core.getInput("api-token", { required: true });
    const rootDirectory = core.getInput("root-directory", { required: false });
    const rootDir = resolve(process.cwd(), rootDirectory || ".");
    const enableGraphql = core.getInput("enable-graphql") === "true";
    const ignoreFailures = core.getInput("ignore-failures") === "true";
    const disableLogRedaction =
      core.getInput("disable-log-redaction") === "true";

    const userAgent = `GithubAction-CICD/2.0`;

    const reference = getReference();
    if (!reference) {
      core.setFailed("Unable to get the branch/tag/PR name");
      return;
    }

    const log = logger(logLevel);

    setupProxy();

    const config = cliInstallConfig();
    const cli = await cliFind(config, log);
    if (!cli) {
      throw new Error(
        `42c-ast binary not found in ${config.location}, add 42Crunch/api-scan-action/setup step before the scan`,
      );
    }

    const result = await scan({
      rootDir,
      referer: repositoryUrl,
      userAgent,
      apiToken,
      onboardingUrl:
        "https://docs.42crunch.com/latest/content/tasks/integrate_github_actions.htm",
      platformUrl,
      logger: logger(logLevel),
      reference,
      repoName: repositoryUrl,
      cicdName: "github",
      cli: cli,
      tmpDir: env("RUNNER_TEMP"),
      env: process.env,
      enableGraphql,
      disableLogRedaction,
    });

    if (!ignoreFailures) {
      if (result!.failures > 0) {
        throw new Error(`${result.failures} API(s) failed the SQG check`);
      }
    }
  } catch (ex) {
    if (ignoreNetworkErrors && ex?.isNetworkError === true) {
      core.info(ex.message);
    } else {
      core.setFailed(
        `${ex.message} ${(ex?.code || "", ex?.response?.body || "")}`,
      );
    }
  }
})();
