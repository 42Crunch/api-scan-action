/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { readFile } from "fs/promises";
import { relative } from "path";
import * as core from "@actions/core";

import { ensureCliInstalled } from "@xliic/cicd-core-node";

import { logger } from "./logger.mjs";
import { env, cliInstallConfig } from "./util.mjs";
import { setupProxy } from "./proxy.mjs";

(async () => {
  const logLevel = core.getInput("log-level", { required: true });
  const log = logger(logLevel);
  const repository = core.getInput("repository", { required: true });
  const config = cliInstallConfig();

  setupProxy();

  log.info(
    `Starting setup action (repository: ${repository}, temp: ${config.temp}, location: ${config.location})`,
  );

  const path = await ensureCliInstalled(repository, log, config);

  // relative, as the absolute path inside the container is not valid on the host
  core.setOutput("path", relative(env("GITHUB_WORKSPACE"), path));

  try {
    core.setOutput("sha256", (await readFile(`${path}.sha256`, "utf8")).trim());
  } catch {
    log.warning(`No sha256 file found for ${path}, sha256 output is not set`);
  }
})().catch((err) => {
  core.setFailed(err instanceof Error ? err.message : String(err));
});
