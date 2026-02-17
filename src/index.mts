/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { extname, resolve } from "path";
import * as core from "@actions/core";
import { audit } from "@xliic/cicd-core-node";
import type { Logger, Reference, SharingType } from "@xliic/cicd-core-node";
import { existsSync, writeFileSync } from "fs";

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

function getReference(): Reference | undefined {
  const BRANCH_PREFIX = "refs/heads/";
  const TAG_PREFIX = "refs/tags/";
  const PR_PREFIX = "refs/pull/";
  const ref = env("GITHUB_REF");

  if (ref.startsWith(BRANCH_PREFIX)) {
    const branch = ref.substring(BRANCH_PREFIX.length);
    return { branch };
  }

  if (ref.startsWith(TAG_PREFIX)) {
    const tag = ref.substring(TAG_PREFIX.length);
    return { tag };
  }

  if (ref.startsWith(PR_PREFIX)) {
    const pr = ref.substring(PR_PREFIX.length, ref.length - "/merge".length);
    const targetBranch = env("GITHUB_BASE_REF");
    return { pr: { id: pr, target: targetBranch } };
  }
}

(async () => {
  const apiToken = core.getInput("api-token", { required: false });
  const userAgent = `GithubAction-CICD/2.0`;
  const platformUrl = core.getInput("platform-url", { required: true });
  const logLevel = core.getInput("log-level", { required: true });
  const rootDirectory = core.getInput("root-directory", { required: false });
  const defaultCollectionName = core.getInput("default-collection-name", {
    required: false,
  });

  const reference = getReference();
  if (!reference) {
    core.setFailed("Unable to get the branch/tag/PR name");
    return;
  }

  const rootDir = resolve(process.cwd(), rootDirectory || ".");

  console.log(`Reference: ${JSON.stringify(reference)}`);
})();
