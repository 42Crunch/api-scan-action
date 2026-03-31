/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import { credentials, type ServiceError } from "@grpc/grpc-js";
import type { Logger } from "@xliic/cicd-core-node";
import {
  ScanClient,
  type Credentials,
  type ScanReport,
  type ScanReportMetadata,
  type Session,
} from "./gen/overlordd.js";

type Callback<T> = (error: ServiceError | null, response: T) => void;
type RpcMethod<Req, Res> = (request: Req, callback: Callback<Res>) => void;

function rpc<Req, Res>(method: RpcMethod<Req, Res>, request: Req): Promise<Res> {
  return new Promise((resolve, reject) => {
    method(request, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

function extractMetadata(report: Record<string, unknown>): ScanReportMetadata {
  const s = (report.summary ?? {}) as Record<string, number>;
  return {
    issueCounterTotal:     s.totalIssueCount    ?? s.issueCounterTotal    ?? 0,
    issueCounterLow:       s.lowIssueCount      ?? s.issueCounterLow      ?? 0,
    issueCounterInfo:      s.infoIssueCount     ?? s.issueCounterInfo     ?? 0,
    issueCounterMedium:    s.mediumIssueCount   ?? s.issueCounterMedium   ?? 0,
    issueCounterHigh:      s.highIssueCount     ?? s.issueCounterHigh     ?? 0,
    issueCounterCritical:  s.criticalIssueCount ?? s.issueCounterCritical ?? 0,
    testsEstimated:        s.testsEstimated     ?? 0,
    testsExecuted:         s.testsRun           ?? s.testsExecuted        ?? 0,
    operationsExecuted:    s.operationsExecuted ?? 0,
    operationsFailed:      s.operationsFailed   ?? 0,
    conformancePercentage: Math.round(s.conformanceIndex ?? s.conformancePercentage ?? 0),
    complete:              true,
    state:                 "Finished",
    owaspIssues:           0,
    happyPathsExecuted:    0,
    happyPathsFailed:      0,
    exitCode:              0,
    owaspIssuesByVersion:  {},
  };
}

export async function uploadReport(
  platformService: string,
  scanToken: string,
  reportBuffer: Buffer,
  logger: Logger,
): Promise<void> {
  const report = JSON.parse(reportBuffer.toString()) as Record<string, unknown>;

  const name = (
    report.name ??
    report.reportName ??
    (report.info as Record<string, unknown> | undefined)?.title ??
    "Uploaded Report"
  ) as string;

  const nowSec = Math.floor(Date.now() / 1000);
  const startDate = Number(report.startDate ?? report.start_date ?? nowSec - 60);
  const endDate   = Number(report.endDate   ?? report.end_date   ?? nowSec);
  const engineVersion = (report.scanVersion ?? report.version ?? "unknown") as string;
  const schemaVersion = (report.scanReportVersion ?? report.schemaVersion ?? "unknown") as string;

  logger.debug(`Connecting to ${platformService}`);
  const client = new ScanClient(platformService, credentials.createSsl());

  logger.debug("Logging in...");
  const session = await rpc<Credentials, Session>(
    client.loginV2.bind(client),
    { token: scanToken, sessionId: "" },
  );
  const { sessionId } = session;
  logger.debug(`Session: ${sessionId}`);

  try {
    logger.info(`Uploading report: "${name}"`);
    await rpc<ScanReport, unknown>(
      client.reportV2.bind(client) as RpcMethod<ScanReport, unknown>,
      {
        sessionId,
        report: reportBuffer,
        logs: Buffer.alloc(0),
        reportAttributes: {},
        scanSummary: {},
        startDate,
        endDate,
        scanLog: undefined,
        taskId: "",
        name,
        engineVersion,
        schemaVersion,
        metadata: extractMetadata(report),
      },
    );
    logger.info("Report uploaded successfully");
  } finally {
    await rpc<Session, unknown>(
      client.logoutV2.bind(client) as RpcMethod<Session, unknown>,
      { sessionId },
    );
    logger.debug("Logged out");
  }
}
