/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

// Mirror of cicd-core/src/types.ts (ScanResult section) + cicd-core/src/scan.ts.
// Replace with @xliic/cicd-core-node imports once a new version is published.

import { Logger } from "@xliic/cicd-core-node";

export type ScanApiNotFound = {
  found: false;
};

export type ScanApiFound = {
  apiId: string;
  found: true;
  scanned: boolean;
  reportUploaded: boolean;
  sqgPass?: boolean;
  configId?: string;
  reportId?: string;
};

export type FileScanEntry = ScanApiNotFound | ScanApiFound;
export type FileScanMap = Map<string, FileScanEntry>;

export type ScanResult = {
  files: FileScanMap;
  failures: number;
};

export function getScanFailures(files: FileScanMap): number {
  let failures = 0;
  for (const entry of files.values()) {
    if (entry.found && entry.scanned && entry.sqgPass === false) {
      failures++;
    }
  }
  return failures;
}

export function displayScanReport(
  files: FileScanMap,
  logger: Logger,
  platformUrl: string
) {
  for (const [filename, entry] of files) {
    if (!entry.found) {
      logger.error(`${filename}: not found on the platform`);
    } else if (!entry.scanned) {
      logger.error(`${filename} (API ${entry.apiId}): scan was not run`);
    } else {
      const sqgStatus =
        entry.sqgPass === true
          ? "SQG passed"
          : entry.sqgPass === false
          ? "SQG FAILED"
          : "SQG not checked";
      logger.error(`Scanned ${filename} (API ${entry.apiId}): ${sqgStatus}`);
      if (entry.reportId && entry.configId) {
        logger.error(
          `    Details: ${platformUrl}/apis/${entry.apiId}/scan/report?configId=${entry.configId}`
        );
      }
    }
    logger.error("");
  }
}
