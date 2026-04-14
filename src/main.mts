/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { execFile } from "child_process";
import { promisify } from "util";
import type { Logger } from "@xliic/cicd-core-node";

const asyncExecFile = promisify(execFile);

export type CliAst = {
  location: string;
};

export async function runCli(cli: CliAst, logger: Logger): Promise<void> {
  logger.info(`Running: ${cli.location} --version`);
  const { stdout, stderr } = await asyncExecFile(cli.location, ["--version"]);
  if (stdout) {
    logger.info(stdout.trim());
  }
  if (stderr) {
    logger.debug(stderr.trim());
  }
}
