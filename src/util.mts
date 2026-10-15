/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { isAbsolute, resolve } from "path";
import * as core from "@actions/core";

export function env(name: string): string {
  if (typeof process.env[name] === "undefined") {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return process.env[name]!;
}

// install-dir is relative to the workspace: inside the docker container the
// workspace is mounted at a different path than on the host, so absolute
// host paths (such as ${{ github.workspace }}/...) would not resolve here
export function cliInstallConfig() {
  const installDir = core.getInput("install-dir", { required: true });
  if (isAbsolute(installDir)) {
    throw new Error(
      `install-dir must be relative to the workspace, got: ${installDir}`,
    );
  }
  return {
    location: resolve(env("GITHUB_WORKSPACE"), installDir),
    temp: env("RUNNER_TEMP"),
  };
}
