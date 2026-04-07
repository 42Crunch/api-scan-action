import got, { Method, OptionsOfJSONResponseBody } from "got";

import { AuditOptions, Logger } from "@xliic/cicd-core-node";
import type {
  ApiResponse,
  ScanConfigurationsResponse,
  ScanConfigurationWithFiles,
  Tag,
} from "./api-types.mjs";

export async function listScanConfigs(
  apiId: string,
  options: AuditOptions,
  logger: Logger,
): Promise<ScanConfigurationsResponse> {
  const { body } = await got(`api/v2/apis/${apiId}/scanConfigurations`, {
    ...gotOptions("GET", options, logger),
  });
  return body as ScanConfigurationsResponse;
}

export async function readScanConfig(
  configId: string,
  options: AuditOptions,
  logger: Logger,
): Promise<ScanConfigurationWithFiles> {
  const { body } = await got(`api/v2/scanConfigurations/${configId}`, {
    ...gotOptions("GET", options, logger),
  });
  return body as ScanConfigurationWithFiles;
}

export async function createScanConfig(
  apiId: string,
  name: string,
  config: unknown,
  options: AuditOptions,
  logger: Logger,
): Promise<string> {
  const scanConfiguration = Buffer.from(JSON.stringify(config)).toString(
    "base64",
  );
  const { body } = await got(`api/v2/apis/${apiId}/scanConfigurations`, {
    ...gotOptions("POST", options, logger),
    json: {
      name,
      file: scanConfiguration,
    },
  });

  return (body as any).id;
}

export async function readApi(
  apiId: string,
  options: AuditOptions,
  logger: Logger,
): Promise<ApiResponse> {
  const { body } = await got(
    `api/v1/apis/${apiId}`,
    gotOptions("GET", options, logger),
  );
  return body as ApiResponse;
}

export async function getTags(
  options: AuditOptions,
  logger: Logger,
): Promise<Tag[]> {
  const { body } = await got(`api/v2/tags`, gotOptions("GET", options, logger));
  return (body as any).list as Tag[];
}

export function stringifyTags(tags: Tag[]): string[] {
  return tags.map((t) => t.categoryName + ":" + t.tagName);
}

function gotOptions(
  method: Method,
  options: AuditOptions,
  logger: Logger,
): OptionsOfJSONResponseBody {
  const logRequest = (response: any, retryWithMergedOptions: Function) => {
    logger.debug(`${method} ${response.url} ${response.statusCode}`);
    return response;
  };

  return {
    method,
    prefixUrl: options.platformUrl,
    responseType: "json",
    headers: {
      Accept: "application/json",
      "X-API-KEY": options.apiToken,
      "X-42C-IDE": "true",
    },
    hooks: {
      afterResponse: [logRequest],
    },
    retry: {
      errorCodes: [
        "ENOMEM",
        "ETIMEDOUT",
        "ECONNRESET",
        "EADDRINUSE",
        "ECONNREFUSED",
        "EPIPE",
        "ENOTFOUND",
        "ENETUNREACH",
        "EAI_AGAIN",
      ],
    },
  };
}
