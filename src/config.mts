import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { Ajv } from "ajv";
import picomatch from "picomatch";
import { parseYaml } from "./parse.mjs";

// ============================================================
// Types — copied from cicd-core/src/types.ts
// ============================================================

export type Logger = {
  fatal(message: string): void;
  error(message: string): void;
  warning(message: string): void;
  info(message: string): void;
  debug(message: string): void;
};

export type Reference = {
  branch?: string;
  tag?: string;
  pr?: { id: string; target: string };
};

export enum SharingType {
  ReadOnly,
  ReadWrite,
}

export type AuditTag = {
  tagName: string;
  categoryName: string;
};

export type SeverityEnum = "critical" | "high" | "medium" | "low" | "info";

export type Score = {
  data?: number;
  security?: number;
  overall?: number;
};

export type SeverityPerCategory = {
  data?: SeverityEnum;
  security?: SeverityEnum;
};

export type FailureConditions = {
  invalid_contract: boolean;
  issue_id: string[];
  severity?: SeverityPerCategory | SeverityEnum;
  score?: Score;
};

export type Discovery = {
  name?: string;
  search: string[];
};

export type FileApiIdMap = {
  [filename: string]: string;
};

export type TeamPermissions = {
  read: boolean;
  write: boolean;
  delete: boolean;
};

export type Team = {
  permissions: TeamPermissions;
};

export type Collection = {
  dir: string;
  apiTags?: string[];
  ignore_failures: boolean;
  search: string[];
  collection_name?: string;
  teams: Record<string, Team> | undefined;
  overwrite_teams?: boolean;
};

export type ClassicAuditConfig = {
  discovery?: Discovery;
  mappedFiles: FileApiIdMap;
  api_tags?: string[];
  ignore_failures: boolean;
  failureConditions: FailureConditions;
};

export type CollectionsAuditConfig = {
  api_tags?: string[];
  ignore_failures: boolean;
  collections: Record<string, Collection>;
  failureConditions: FailureConditions;
};

export type AuditConfig = ClassicAuditConfig | CollectionsAuditConfig;

export type ScanTaskConfig = {
  env: Record<string, string>;
};

export type AuditOptions = {
  referer: string;
  userAgent: string;
  apiToken: string;
  onboardingUrl: string;
  platformUrl: string;
  logger: Logger;
  reference: Reference;
  repoName: string;
  cicdName: string;
  rootDir: string;
  shareEveryone?: SharingType;
  apiTags: AuditTag[];
  assessmentMaxWaitTime: number;
  lineNumbers: boolean;
  defaultCollectionName: string;
  writeJsonReportTo?: string;
  skipLocalChecks?: boolean;
};

export type ConfigInputs = {
  rootDir: string;
  platformUrl: string;
  apiToken: string;
  repoName: string;
  reference: Reference;
  logger: Logger;
  cicdName?: string;
  referer?: string;
  userAgent?: string;
  onboardingUrl?: string;
  minScore?: string;
  api_tags?: string;
  lineNumbers?: boolean;
  defaultCollectionName?: string;
  assessmentMaxWaitTime?: number;
  shareEveryone?: SharingType;
  writeJsonReportTo?: string;
  skipLocalChecks?: boolean;
};

// ============================================================
// Constants — from cicd-core/src/constants.ts
// ============================================================

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ASSESSMENT_MAX_WAIT = 600000;

const DEFAULT_SEARCH = [
  "**/*.json",
  "**/*.yaml",
  "**/*.yml",
  "!node_modules/",
  "!tsconfig.json",
];

// ============================================================
// Config file reading — copied from cicd-core/src/config.ts
// ============================================================

function readSchema(): object {
  const schemaPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "schema.json",
  );
  return JSON.parse(fs.readFileSync(schemaPath, "utf-8"));
}

function readRawConfig(rootDir: string, logger: Logger): any {
  const configFilePath = path.join(rootDir, "42c-conf.yaml");
  const configFilePathAlternate = path.join(rootDir, "42c-conf.yml");

  let confFile: string;
  if (fs.existsSync(configFilePath)) {
    confFile = "42c-conf.yaml";
  } else if (fs.existsSync(configFilePathAlternate)) {
    confFile = "42c-conf.yml";
  } else {
    return null;
  }

  logger.debug(`Reading config file foo '${confFile}' in '${rootDir}'`);
  let config: any;
  try {
    config = parseYaml(rootDir, confFile);
  } catch (ex) {
    throw new Error(
      `Failed to parse configuration file, please check YAML syntax: ${ex}`,
    );
  }

  const schema = readSchema();
  const ajv = new Ajv();
  const validate = ajv.compile(schema);
  if (!validate(config)) {
    throw new Error(
      `Invalid configuration file, schema check failed: ${JSON.stringify(
        validate.errors,
        null,
        2,
      )}`,
    );
  }

  return config;
}

function matchTaskConfig(
  reference: Reference,
  config: any,
  logger: Logger,
): any {
  if (reference.branch) {
    return findTaskConfig(
      reference.branch,
      config?.branches,
      config?.default,
      "branch",
      logger,
    );
  } else if (reference.tag) {
    return findTaskConfig(
      reference.tag,
      config?.tags,
      config?.default,
      "tag",
      logger,
    );
  } else if (reference.pr) {
    return findTaskConfig(
      reference.pr.target,
      config?.prs,
      config?.default,
      "prs",
      logger,
    );
  }
  throw new Error("No branch, tag or PR is known");
}

function findTaskConfig(
  name: string,
  container: any,
  defaultEntry: any,
  containerName: string,
  logger: Logger,
): any {
  if (container) {
    const patterns = Object.keys(container).sort((a, b) => b.length - a.length);
    for (const pattern of patterns) {
      const isMatch = picomatch(pattern);
      if (isMatch(name)) {
        logger.debug(
          `Matched ${containerName} name '${name}' to pattern '${pattern}'`,
        );
        return container[pattern];
      }
      logger.debug(
        `No match for ${containerName} name '${name}' and pattern '${pattern}'`,
      );
    }
  }
  logger.debug(
    `No configuration found for ${containerName} name '${name}', using default`,
  );
  return defaultEntry ?? {};
}

function readFailureConditions(
  minScore: number | undefined,
  conditions: any,
): FailureConditions {
  const defaultConditions: FailureConditions = {
    invalid_contract: true,
    issue_id: [],
    score: typeof minScore === "number" ? { overall: minScore } : undefined,
  };

  if (!conditions) return defaultConditions;

  let score: Score | undefined;
  if (typeof conditions.score !== "undefined") {
    score =
      typeof conditions.score === "number"
        ? { overall: conditions.score }
        : conditions.score;
  }

  return { ...defaultConditions, ...conditions, score };
}

function readDiscovery(discovery: any): Discovery | undefined {
  const defaultDiscovery: Discovery = { search: DEFAULT_SEARCH };
  if (typeof discovery === "undefined") return defaultDiscovery;
  if (typeof discovery === "boolean")
    return discovery ? defaultDiscovery : undefined;
  return {
    search: discovery.search ?? defaultDiscovery.search,
    name: discovery.collection_name ?? defaultDiscovery.name,
  };
}

function readMapped(
  rootDir: string,
  mappedFiles: Record<string, string> | undefined,
): FileApiIdMap {
  const fileMap: FileApiIdMap = {};
  if (!mappedFiles) return fileMap;

  const uniqueIds: Record<string, string> = {};
  for (const [filename, id] of Object.entries(mappedFiles)) {
    if (!fs.existsSync(path.join(rootDir, filename))) {
      throw new Error(
        `File "${filename}" in the 'mapping' section does not exist.`,
      );
    }
    if (!UUID_REGEX.test(id)) {
      throw new Error(
        `API ID for "${filename}" in the 'mapping' section is not a valid UUID.`,
      );
    }
    if (uniqueIds[id]) {
      throw new Error(
        `Duplicate API ID in mappings: "${uniqueIds[id]}" and "${filename}" both map to ${id}`,
      );
    }
    uniqueIds[id] = filename;
    fileMap[filename] = id;
  }
  return fileMap;
}

function readTeams(
  teams: Record<string, any> | undefined,
): Record<string, Team> | undefined {
  if (!teams) return undefined;
  const result: Record<string, Team> = {};
  for (const [name, yamlTeam] of Object.entries(teams)) {
    result[name] = {
      permissions: {
        read: yamlTeam.permissions.includes("read"),
        write: yamlTeam.permissions.includes("write"),
        delete: yamlTeam.permissions.includes("delete"),
      },
    };
  }
  return result;
}

function readCollections(
  collections: Record<string, any>,
): Record<string, Collection> {
  const result: Record<string, Collection> = {};
  for (const [name, col] of Object.entries(collections)) {
    result[name] = {
      dir: col.dir,
      collection_name: col.collection_name,
      overwrite_teams: col.overwrite_teams ?? false,
      search: col.search ?? DEFAULT_SEARCH,
      ignore_failures: col.ignore_failures ?? false,
      apiTags: col.api_tags,
      teams: readTeams(col.teams),
    };
  }
  return result;
}

function buildAuditConfig(
  rootDir: string,
  reference: Reference,
  minScore: number | undefined,
  logger: Logger,
): AuditConfig {
  const raw = readRawConfig(rootDir, logger);

  if (!raw || !raw.audit) {
    logger.debug("No audit configuration found, using default config");
    return {
      discovery: readDiscovery(undefined),
      mappedFiles: {},
      failureConditions: readFailureConditions(minScore, undefined),
      ignore_failures: false,
    };
  }

  const audit = matchTaskConfig(reference, raw.audit, logger);

  if ("collections" in audit && audit.collections !== undefined) {
    return {
      collections: readCollections(audit.collections),
      ignore_failures: !!audit.ignore_failures,
      failureConditions: readFailureConditions(minScore, audit.fail_on),
      api_tags: audit.api_tags,
    };
  }

  return {
    discovery: readDiscovery(audit.discovery),
    mappedFiles: readMapped(rootDir, audit.mapping),
    failureConditions: readFailureConditions(minScore, audit.fail_on),
    api_tags: audit.api_tags,
    ignore_failures: !!audit.ignore_failures,
  };
}

function buildScanConfig(
  rootDir: string,
  reference: Reference,
  logger: Logger,
): ScanTaskConfig {
  const raw = readRawConfig(rootDir, logger);
  if (!raw?.scan) {
    return { env: {} };
  }
  const task = matchTaskConfig(reference, raw.scan, logger);
  return { env: task?.env ?? {} };
}

// ============================================================
// Tag parsing — from cicd-core/src/tags.ts
// ============================================================

function parseTags(tags: string[] | undefined): AuditTag[] {
  if (!tags?.length) return [];
  return tags.map((tagString) => {
    const parts = tagString.trim().split(":");
    if (parts.length === 2) {
      return { categoryName: parts[0], tagName: parts[1] };
    }
    throw new Error(
      `Cannot parse tag: "${tagString}" — expected "category:name" format`,
    );
  });
}

// ============================================================
// Main export
// ============================================================

export function readConfig(
  inputs: ConfigInputs,
): [AuditOptions, AuditConfig, ScanTaskConfig] {
  if (!inputs.rootDir) {
    throw new Error("The root directory must be specified");
  }
  if (!inputs.repoName) {
    throw new Error("The repository name must be specified");
  }
  if (
    !inputs.reference.branch &&
    !inputs.reference.tag &&
    !inputs.reference.pr
  ) {
    throw new Error("A branch, tag or pull request must be specified");
  }
  if (!inputs.platformUrl) {
    throw new Error("The Platform URL must be set");
  }

  const url = new URL(inputs.platformUrl);
  if (url.protocol !== "https:") {
    throw new Error("Only https: URLs are allowed for platformUrl");
  }

  let minScore: number | undefined;
  if (inputs.minScore !== undefined && inputs.minScore !== "") {
    minScore = parseInt(inputs.minScore, 10);
    if (isNaN(minScore) || minScore < 0 || minScore > 100) {
      throw new Error(
        'Invalid value for "minScore", must be between 0 and 100',
      );
    }
  }

  const config = buildAuditConfig(
    inputs.rootDir,
    inputs.reference,
    minScore,
    inputs.logger,
  );

  const scanConfig = buildScanConfig(
    inputs.rootDir,
    inputs.reference,
    inputs.logger,
  );

  const inputTagStrings =
    inputs.api_tags?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (
    inputTagStrings.length &&
    new Set(inputTagStrings).size !== inputTagStrings.length
  ) {
    const dupes = inputTagStrings.filter(
      (t, i) => inputTagStrings.indexOf(t) !== i,
    );
    throw new Error(
      `Specified tags must be unique. Duplicates: ${dupes.join(", ")}`,
    );
  }

  const tagsFromConfig = parseTags((config as any).api_tags);
  const apiTags =
    tagsFromConfig.length > 0 ? tagsFromConfig : parseTags(inputTagStrings);

  const options: AuditOptions = {
    rootDir: inputs.rootDir,
    platformUrl: url.origin,
    apiToken: inputs.apiToken.trim(),
    repoName: inputs.repoName,
    reference: inputs.reference,
    logger: inputs.logger,
    cicdName: inputs.cicdName ?? "",
    referer: inputs.referer ?? "",
    userAgent: inputs.userAgent ?? "",
    onboardingUrl: inputs.onboardingUrl ?? "",
    apiTags,
    assessmentMaxWaitTime: inputs.assessmentMaxWaitTime ?? ASSESSMENT_MAX_WAIT,
    lineNumbers: inputs.lineNumbers ?? false,
    defaultCollectionName:
      inputs.defaultCollectionName ??
      "${repo_short_path} ${branch_info}${tag_info}${pr_info}",
    shareEveryone: inputs.shareEveryone,
    writeJsonReportTo: inputs.writeJsonReportTo,
    skipLocalChecks: inputs.skipLocalChecks,
  };

  return [options, config, scanConfig];
}
