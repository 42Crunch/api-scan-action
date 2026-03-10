/*
 Copyright (c) 42Crunch Ltd. All rights reserved.
 Licensed under the GNU Affero General Public License version 3. See LICENSE.txt in the project root for license information.
*/

import * as fs from "fs";
import { relative, resolve, dirname } from "path";
// @ts-ignore

import parser from "@xliic/json-schema-ref-parser";
// @ts-ignore
import url from "@xliic/json-schema-ref-parser/lib/util/url.js";
// @ts-ignore
import Pointer from "@xliic/json-schema-ref-parser/lib/pointer.js";
// @ts-ignore
import $Ref from "@xliic/json-schema-ref-parser/lib/ref.js";
// @ts-ignore
import { ResolverError } from "@xliic/json-schema-ref-parser/lib/util/errors.js";
import {
  parse,
  parseJsonPointer,
  joinJsonPointer,
} from "@xliic/preserving-json-yaml-parser";

export type Result<R, E> = [R, undefined] | [undefined, E];

export interface JsonMapping {
  file: string;
  hash: string;
}

export interface MappingTreeNode {
  value: JsonMapping | null;
  children: {
    [key: string]: MappingTreeNode;
  };
}

const destinationMap = {
  v2: {
    parameters: ["parameters"],
    schema: ["definitions"],
    responses: ["responses"],
  },

  v3: {
    parameters: ["components", "parameters"],
    schema: ["components", "schemas"],
    responses: ["components", "responses"],
    examples: ["components", "examples"],
    requestBody: ["components", "requestBodies"],
    callbacks: ["components", "callbacks"],
    headers: ["components", "headers"],
    links: ["components", "links"],
  },
  v31: {
    parameters: ["components", "parameters"],
    schema: ["components", "schemas"],
    responses: ["components", "responses"],
    examples: ["components", "examples"],
    requestBody: ["components", "requestBodies"],
    callbacks: ["components", "callbacks"],
    headers: ["components", "headers"],
    links: ["components", "links"],
  },
};

function parseDocument(rootDir: string, filename: string) {
  try {
    if (filename.toLowerCase().endsWith(".json")) {
      return parseJson(rootDir, filename);
    }
    return parseYaml(rootDir, filename);
  } catch (e: any) {
    throw new Error(
      `Failed to parse the file ${filename} This is not a valid JSON file and could not be loaded to detect if it is an OpenAPI definition. Use a JSON validator to locate and resolve the issues in the file syntax, then try again. Details: ${e}`,
    );
  }
}

function resolver(rootDir: string) {
  return {
    order: 10,
    canRead: (file: any) => {
      return true;
    },
    read: async (file: any) => {
      const filename = resolve(rootDir, url.toFileSystemPath(file.url));
      try {
        return fs.readFileSync(filename, {
          encoding: "utf-8",
        });
      } catch (err: any) {
        throw new ResolverError(
          { message: `Error reading file "${filename}: ${err.message}"` },
          filename,
        );
      }
    },
  };
}

export function getOpenApiVersion(parsed: any): "v2" | "v3" | "v31" {
  const swaggerVersionValue = parsed["swagger"];
  const openApiVersionValue = parsed["openapi"];

  if (swaggerVersionValue === "2.0") {
    return "v2";
  } else if (
    openApiVersionValue &&
    typeof openApiVersionValue === "string" &&
    openApiVersionValue.match(/^3\.0\.\d$/)
  ) {
    return "v3";
  } else if (
    openApiVersionValue &&
    typeof openApiVersionValue === "string" &&
    openApiVersionValue.match(/^3\.1\.\d$/)
  ) {
    return "v31";
  }
  throw new Error("Unsupported OpenAPI version");
}

function mangle(value: string) {
  return value.replace(/~/g, "-").replace(/\//g, "-").replace(/\#/g, "");
}

function set(target: any, path: string[], value: any) {
  const head = path.slice(0, -1);
  const last = path[path.length - 1];
  let current = target;
  for (const key of head) {
    if (!current[key]) {
      current[key] = {};
    }
    current = current[key];
  }

  // check if the destination already exist
  if (current[last]) {
    throw new Error(
      `Unable to merge, object already exists at path: #/${path.join(
        "/",
      )}/${last}`,
    );
  }
  current[last] = value;
}

function insertMapping(
  root: MappingTreeNode,
  path: string[],
  value: JsonMapping,
) {
  let current = root;
  for (const segment of path) {
    if (!current.children[segment]) {
      current.children[segment] = { value: null, children: {} };
    }
    current = current.children[segment];
  }
  // TODO check that current.value is empty
  current.value = value;
}

export function findMapping(
  root: MappingTreeNode,
  pointer: string,
): JsonMapping | null {
  const path = parseJsonPointer(pointer);
  let current = root;
  let i = 0;
  for (; i < path.length && current.children[path[i]]; i++) {
    current = current.children[path[i]];
  }

  if (!current?.value) {
    return null;
  }

  const { file, hash } = current.value;

  if (i < path.length) {
    const remaining = path.slice(i, path.length);
    return { file, hash: hash + joinJsonPointer(remaining) };
  }

  return { file, hash };
}

export async function bundle(
  rootDir: string,
  filename: string,
): Promise<Result<[any, MappingTreeNode], Error>> {
  const parsed = parseDocument(rootDir, filename);
  const cwd = dirname(resolve(rootDir, filename)) + "/";
  const state: {
    version?: "v2" | "v3" | "v31";
    parsed: any;
    mapping: MappingTreeNode;
  } = {
    parsed: null,
    mapping: { value: null, children: {} },
  };

  const options = {
    cwd,
    continueOnError: true,
    resolve: { http: false, file: resolver(rootDir) },
    hooks: {
      onParse: (parsed: any) => {
        state.parsed = parsed;
        state.version = getOpenApiVersion(parsed);
      },
      onRemap: (entry: any) => {
        const filename = url.toFileSystemPath(entry.file);

        // FIXME implement remap for openapi v2 and $ref location based remap
        const hashPath = Pointer.parse(entry.hash);

        if (hashPath[0] == "components" && hashPath.length >= 3) {
          // TODO check that hashPath == 'schemas' or 'parameters', etc.
          const targetFileName = relative(cwd, filename);
          let path = [
            "components",
            hashPath[1],
            mangle(targetFileName) + "-" + hashPath[2],
          ];
          if (hashPath.length > 3) {
            path = path.concat(hashPath.slice(3));
          }
          set(state.parsed, path, entry.value);
          insertMapping(state.mapping, path, {
            file: filename,
            hash: entry.hash,
          });
          return Pointer.join("#", path);
        } else if (
          (hashPath[0] === "parameters" ||
            hashPath[0] === "definitions" ||
            hashPath[0] === "responses") &&
          hashPath.length >= 2
        ) {
          let path = [hashPath[0], mangle(entry.file) + "-" + hashPath[1]];
          if (hashPath.length > 2) {
            path = path.concat(hashPath.slice(2));
          }
          set(state.parsed, path, entry.value);
          insertMapping(state.mapping, path, {
            file: filename,
            hash: entry.hash,
          });
          return Pointer.join("#", path);
        }

        const path = Pointer.parse(entry.pathFromRoot);
        if (state.version) {
          const parentKey = path[path.length - 1];
          const grandparentKey = path[path.length - 2];
          const destinations = destinationMap[state.version];

          // @ts-ignore
          const destination = destinations[parentKey]
            ? // @ts-ignore
              destinations[parentKey]
            : // @ts-ignore
              destinations[grandparentKey]
              ? // @ts-ignore
                destinations[grandparentKey]
              : null;
          if (destination) {
            const ref = entry.$ref.$ref;
            const mangled = mangle(ref);
            const path = destination.concat([mangled]);
            set(state.parsed, path, entry.value);
            insertMapping(state.mapping, path, {
              file: filename,
              hash: entry.hash,
            });
            return Pointer.join("#", path);
          }
        }

        insertMapping(state.mapping, path, {
          file: filename,
          hash: entry.hash,
        });

        entry.$ref = entry.parent[entry.key] = $Ref.dereference(
          entry.$ref,
          entry.value,
        );
      },
    },
  };

  try {
    const bundled = await parser.bundle(parsed, options);
    return [[bundled, state.mapping], undefined];
  } catch (errors: any) {
    const uniqueErrors: any = [];
    const exists = (error: any) =>
      uniqueErrors.some(
        (element: any) =>
          element?.message === error?.message &&
          element?.source === error?.source &&
          element?.code === error?.code &&
          element?.path.join() === error?.path.join(),
      );

    for (const error of errors.errors) {
      if (!exists(error)) {
        uniqueErrors.push(error);
      }
    }

    const messages = uniqueErrors
      .map((error: any) => {
        const source =
          error.source == "" ? resolve(rootDir, filename) : error.source;
        return `    Failed to resolve reference: in ${source} at ${joinJsonPointer(
          error.path,
        )}: ${error.message}`;
      })
      .join("\n");

    return [undefined, new Error(`Error bundling OpenAPI file:\n${messages}`)];
  }
}

export function isOpenAPI(rootDir: string, filename: string): boolean {
  const parsed: any =
    filename.toLowerCase().endsWith("yaml") ||
    filename.toLowerCase().endsWith("yml")
      ? parseYaml(rootDir, filename)
      : parseJson(rootDir, filename);
  if (parsed && parsed.swagger && parsed.swagger == "2.0") {
    return true;
  } else if (
    parsed &&
    parsed.openapi &&
    typeof parsed.openapi === "string" &&
    parsed.openapi.match(/^3\.\d\.\d$/)
  ) {
    return true;
  }
  return false;
}

export function parseYaml(rootDir: string, filename: string) {
  const text = fs.readFileSync(resolve(rootDir, filename), {
    encoding: "utf-8",
  });

  const [parsed, errors] = parse(text, "yaml", {});

  if (errors.length > 0) {
    const message = errors
      .map((error) => `${error.message} at ${error.offset}`)
      .join(", ");
    throw new Error(message);
  }
  return parsed;
}

export function parseJson(rootDir: string, filename: string) {
  const text = fs.readFileSync(resolve(rootDir, filename), {
    encoding: "utf-8",
  });

  const [parsed, errors] = parse(text, "json", {});
  if (errors.length > 0) {
    const message = errors
      .map((error) => `${error.message} at ${error.offset}`)
      .join(", ");
    throw new Error(message);
  }
  return parsed;
}
