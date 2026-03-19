import got, { Method, OptionsOfJSONResponseBody } from "got";

import { AuditOptions, Logger } from "@xliic/cicd-core-node";

export async function listScanConfigs(
  apiId: string,
  options: AuditOptions,
  logger: Logger,
): Promise<any> {
  const { body } = await got(`api/v2/apis/${apiId}/scanConfigurations`, {
    ...gotOptions("GET", options, logger),
  });
  return (body as any).list;
}

export async function readScanConfig(
  configId: string,
  options: AuditOptions,
  logger: Logger,
): Promise<any> {
  const { body } = await got(`api/v2/scanConfigurations/${configId}`, {
    ...gotOptions("GET", options, logger),
  });
  return body;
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
