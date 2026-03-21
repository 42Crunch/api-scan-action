/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { join } from "path";
import * as core from "@actions/core";
import {
  getCliUpdate,
  downloadAndCacheCli,
  findInstalledCli,
  CliInstallConfig,
} from "./cli-ast-install.mjs";
import { runCli } from "./main.mjs";
import type { Logger } from "@xliic/cicd-core-node";

function logger(levelName: string): Logger {
  const levels = {
    FATAL: 5,
    ERROR: 4,
    WARN: 3,
    INFO: 2,
    DEBUG: 1,
  };

  const level = levels[levelName.toUpperCase()] ?? levels.INFO;

  return {
    debug: (message: string) => {
      if (levels.DEBUG >= level) {
        console.log(message);
      }
    },
    info: (message: string) => {
      if (levels.INFO >= level) {
        console.log(message);
      }
    },
    warning: (message: string) => {
      if (levels.WARN >= level) {
        console.log(message);
      }
    },
    error: (message: string) => {
      if (levels.ERROR >= level) {
        console.log(message);
      }
    },
    fatal: (message: string) => {
      if (levels.FATAL >= level) {
        console.log(message);
      }
    },
  };
}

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
  const userAgent = `GithubAction-CICD/2.0`;
  const logLevel = core.getInput("log-level", { required: true });

  const log = logger(logLevel);
  const config = cliInstallConfig();

  console.log(`In install action ${config.temp} ${config.location}`);

  const installed = await findInstalledCli(config);
  const currentVersion = installed?.version ?? "0.0.0";

  const update = await getCliUpdate(
    "https://repo.42crunch.com/downloads",
    currentVersion,
  );

  if (update) {
    const cliPath = await downloadAndCacheCli(update, log, config);
    await runCli({ location: cliPath }, log);
  } else if (installed) {
    log.info(`Using cached 42c-ast ${installed.version}`);
    await runCli({ location: installed.location }, log);
  } else {
    throw new Error("No 42c-ast binary available and no update found");
  }
})();
