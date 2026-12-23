/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import * as core from "@actions/core";
import { bootstrap } from "global-agent";

// global-agent patches node's http/https modules, which covers requests made
// with 'got' (42c-ast download, 42Crunch platform API). The 42c-ast binary
// receives HTTP_PROXY/HTTPS_PROXY as part of the environment passed to it.
export function setupProxy(): void {
  const httpProxy = process.env["HTTP_PROXY"] || undefined;
  const httpsProxy = process.env["HTTPS_PROXY"] || undefined;

  if (!httpProxy && !httpsProxy) {
    return;
  }

  bootstrap();

  if (httpProxy) {
    core.info(`Using HTTP proxy ${httpProxy}`);
    (global as any).GLOBAL_AGENT.HTTP_PROXY = httpProxy;
  }

  if (httpsProxy) {
    core.info(`Using HTTPS proxy ${httpsProxy}`);
    (global as any).GLOBAL_AGENT.HTTPS_PROXY = httpsProxy;
  }
}
