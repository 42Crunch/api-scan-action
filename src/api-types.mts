type UUID = string;
type Semver = string;
type Email = string;

type ScanConfigurationUser = {
  email?: Email;
  firstname?: string;
  lastname?: string;
};

type ScanConfigurationMetadata = {
  operationCoverage?: number; // 0–100
  testsEstimated?: number; // 0–10000
};

type ScanConfiguration = {
  id: UUID;
  taskId: UUID;
  name: string;
  valid: boolean;
  lastUpdate: number; // int64, unix timestamp
  schemaVersion: Semver;
  apiVersionId: UUID;
  metadata: ScanConfigurationMetadata;
  reference: boolean;
  description?: string;
  commitId?: string; // 40-char hex SHA
  gitDescribe?: string;
  lastUpdateUser?: ScanConfigurationUser;
  token?: string; // "scan_<uuid>" or bare uuid
};

type ScanReportMetadata = {
  conformancePercentage?: number; // 0–100
  happyPathsExecuted?: number;
  happyPathsFailed?: number;
  operationsExecuted?: number;
  operationsFailed?: number;
  owaspIssues?: number;
  testsEstimated?: number;
  testsExecuted?: number;
};

/** 0 = Unknown, 1 = Platform, 2 = OnPrem */
type ExecutionMode = 0 | 1 | 2;

type ScanReport = {
  taskId: UUID;
  name: string;
  start: number; // int64
  end: number; // int64
  executionMode: ExecutionMode;
  engineVersion: Semver;
  schemaVersion: Semver;
  metadata?: ScanReportMetadata;
  sqgPass?: boolean;
};

type ScanConfigurationWithScanReport = {
  configuration?: ScanConfiguration;
  report?: ScanReport;
};

export type ScanConfigurationsResponse = {
  list?: ScanConfigurationWithScanReport[]; // max 9999 items
  num?: number; // uint32 count
};

export type ScanConfigurationWithFiles = ScanConfiguration & {
  file?: string; // base64-encoded scan configuration
  reportFile?: string; // base64-encoded report file
};
