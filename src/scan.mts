/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join, resolve } from "path";

import * as core from "@actions/core";

import { logger } from "./logger.mjs";

import { scan, cliFind } from "@xliic/cicd-core-node";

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
  const userAgent = `GithubAction-CICD/2.0`;

  const reference = getReference();
  if (!reference) {
    core.setFailed("Unable to get the branch/tag/PR name");
    return;
  }

  const log = logger(logLevel);

  const cli = await cliFind(
    {
      location: join(env("GITHUB_WORKSPACE"), ".42crunch", "versions"),
      temp: env("RUNNER_TEMP"),
    },
    log,
  );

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
    env: parseScanEnv(scanEnvInput),
  });

  if (result.failures > 0) {
    core.setFailed(`${result.failures} API(s) failed the SQG check`);
  }
})().catch((err) => {
  core.setFailed(err instanceof Error ? err.message : String(err));
});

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
