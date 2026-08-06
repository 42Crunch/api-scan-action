/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join } from "path";
import * as core from "@actions/core";

import { ensureCliInstalled } from "@xliic/cicd-core-node";

import { logger } from "./logger.mjs";

function env(name: string): string {
  if (typeof process.env[name] === "undefined") {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return process.env[name]!;
}

function cliInstallConfig() {
  return {
    location: join(env("GITHUB_WORKSPACE"), ".42crunch", "versions"),
    temp: env("RUNNER_TEMP"),
  };
}

(async () => {
  const logLevel = core.getInput("log-level", { required: true });
  const log = logger(logLevel);
  const config = cliInstallConfig();

  log.info(
    `Starting install action (temp: ${config.temp}, location: ${config.location})`,
  );

  await ensureCliInstalled(
    "https://repo.42crunch.com/downloads",
    "0.0.0",
    log,
    config,
  );
})().catch((err) => {
  core.setFailed(err instanceof Error ? err.message : String(err));
});
