import { join } from "path";
import { access } from "node:fs/promises";
import { globby } from "globby";
import { isOpenAPI } from "./parse.mjs";
import {
  readTechnicalCollection,
  listCollectionApis,
  readApiStatus,
} from "./api.mjs";
import type { ApiStatus } from "./api-types.mjs";

// Copied from cicd-core/src/types.ts
type Reference = {
  branch?: string;
  tag?: string;
  pr?: { id: string; target: string };
};

type Logger = {
  debug(msg: string): void;
  info(msg: string): void;
  warning(msg: string): void;
  error(msg: string): void;
  fatal(msg: string): void;
};

export type DiscoveryOptions = {
  platformUrl: string;
  apiToken: string;
  rootDir: string;
  repoName: string;
  reference: Reference;
};

type FileApiIdMap = { [filename: string]: string };

export type DiscoveredApi = {
  filename: string;
  apiId: string;
  status: ApiStatus;
};

export type DiscoveryResult = {
  collectionId: string | null;
  matched: DiscoveredApi[];
  unmatched: string[];
};

export type MappedApi = {
  filename: string;
  apiId: string;
};

export type MappedApisResult = {
  matched: MappedApi[];
  missing: string[];
};

// Copied from cicd-core/src/util.ts makeTechnicalCollectionName
function makeTechnicalCollectionName(repoName: string, reference: Reference): string {
  if (reference.branch) return `${repoName}@@${reference.branch}`;
  if (reference.tag) return `${repoName}@@Tag:${reference.tag}`;
  return `${repoName}@@PR:${reference.pr!.id}`;
}

export async function findMappedApis(
  rootDir: string,
  mappedFiles: FileApiIdMap,
  logger: Logger,
): Promise<MappedApisResult> {
  const matched: MappedApi[] = [];
  const missing: string[] = [];
  for (const [filename, apiId] of Object.entries(mappedFiles)) {
    try {
      await access(join(rootDir, filename));
      matched.push({ filename, apiId });
    } catch {
      logger.warning(`Mapped file not found: ${filename}`);
      missing.push(filename);
    }
  }
  return { matched, missing };
}

export async function findDiscoveredApis(
  options: DiscoveryOptions,
  search: string[],
  excludedFiles: Set<string>,
  logger: Logger,
): Promise<DiscoveryResult> {
  const candidates = await globby(search, { cwd: options.rootDir });

  const filtered = candidates.filter((filename) => {
    if (excludedFiles.has(filename)) {
      logger.debug(`Skipping mapped file: ${filename}`);
      return false;
    }
    return true;
  });

  const discovered: string[] = [];
  for (const filename of filtered) {
    try {
      if (isOpenAPI(options.rootDir, filename)) {
        discovered.push(filename);
      }
    } catch (ex: any) {
      logger.debug(`Skipping ${filename}: ${ex.message}`);
    }
  }

  logger.debug(`Discovered OpenAPI files: ${discovered}`);

  const technicalName = makeTechnicalCollectionName(options.repoName, options.reference);
  logger.debug(`Looking for collection with technical name: ${technicalName}`);

  const auditOptions = { ...options, logger } as any;
  const collectionId = await readTechnicalCollection(technicalName, auditOptions, logger);

  if (collectionId === null) {
    logger.debug(`Collection not found: ${technicalName}`);
    return { collectionId: null, matched: [], unmatched: discovered };
  }

  logger.debug(`Found collection ${collectionId}, listing APIs`);
  const { list } = await listCollectionApis(collectionId, auditOptions, logger);

  const remoteMap = new Map<string, string>();
  for (const api of list) {
    remoteMap.set(api.desc.technicalName, api.desc.id);
  }

  const matched: DiscoveredApi[] = [];
  const unmatched: string[] = [];

  for (const filename of discovered) {
    const apiId = remoteMap.get(filename);
    if (apiId !== undefined) {
      const status = await readApiStatus(apiId, auditOptions, logger);
      matched.push({ filename, apiId, status });
    } else {
      unmatched.push(filename);
    }
  }

  return { collectionId, matched, unmatched };
}
