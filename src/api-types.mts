// Copied from cicd-core/src/types.ts
export type ApiStatus = {
  isAssessmentProcessed: boolean;
  lastAssessment: Date;
  isScanProcessed: boolean;
  lastScan: Date;
  tags: Array<{ tagName: string; categoryName: string }>;
};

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

export type ScanReport = {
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

export type ScanReportWithFiles = ScanReport & {
  file?: string; // base64-encoded report file
  logFile?: string; // base64-encoded log file
};

export type AssessSummary = {
  auditVersion?: string;
  error?: boolean;
  errors?: Record<string, boolean>;
  grade?: number;
  isProcessed: boolean;
  isValid: boolean;
  last?: string; // RFC3339
  numCriticals?: number;
  numErrors?: number;
  numHighs?: number;
  numMediums?: number;
  numLows?: number;
  numInfos?: number;
  oasVersion?: string;
  releasable?: boolean;
  sqgPass?: boolean;
} | null;

export type ScanSummary = {
  exitCode?: number;
  isProcessed: boolean;
  isComplete?: boolean;
  last?: string;
  mode?: 0 | 1 | 2; // 0=Unknown, 1=Platform, 2=OnPrem
  numCriticals?: number;
  numHighs?: number;
  numMediums?: number;
  numLows?: number;
  numInfos?: number;
  requestDone?: number;
  scanId?: string;
  scanVersion?: string;
  sqgPass?: boolean | null;
  state?: string;
  totalIssues?: number;
} | null;

export type ApiDescriptor = {
  cid?: string;
  id: string;
  lock?: boolean;
  lockReason?: string;
  name?: string;
  revisionOasCounter?: number;
  specfile?: string; // base64
  technicalName?: string;
  yaml?: boolean;
};

export type ApiResponse = {
  assessment?: AssessSummary;
  desc: ApiDescriptor;
  scan?: ScanSummary;
  tags?: Tag[];
};

export type Tag = {
  categoryDescription?: string | null;
  categoryId: string;
  categoryName: string;
  color?: string;
  isExclusive?: boolean;
  isFreeForm?: boolean;
  isProtected?: boolean;
  tagDescription?: string | null;
  tagId: string;
  tagName: string;
};
