# GitHub Action: 42Crunch API Scan

The API Scan action runs 42Crunch [API Scan](https://docs.42crunch.com/latest/content/concepts/api_contract_conformance_scan.htm) against the APIs in your repository. API Scan is a dynamic security test: it sends requests to a live instance of your API and checks that its responses conform to the API contract (OpenAPI, or GraphQL schema when enabled). The scan reports are uploaded to 42Crunch Platform and checked against the [security quality gates](https://docs.42crunch.com/latest/content/concepts/security_quality_gates.htm) (SQGs) defined there.

The repository contains two actions:

- `42Crunch/api-scan-action/setup` (optional) downloads the `42c-ast` binary that runs the scan, or updates it if a newer version is available.
- `42Crunch/api-scan-action/scan` finds the APIs in your repository and scans each of them.

## How it works

The scan action is designed to run **after** the [42Crunch API Security Audit action](https://github.com/42Crunch/api-security-audit-action), in the same workflow and on the same branch, tag or pull request. The two actions split the work as follows:

1. **Audit** discovers the API definitions in the repository, uploads them to an API collection in 42Crunch Platform, keeps that collection in sync with the repository, and audits the APIs.
2. **Scan** discovers the same API definitions locally, using the same rules and the same `42c-conf.yaml` configuration file as the audit. It does **not** upload or update APIs and it never creates collections. Instead, it checks that every API it found locally already exists on the platform, in the collection created by the audit.
3. **Scan** then runs API Scan for every API it found on the platform:
   - If the API has a reference scan configuration on the platform, that configuration is used.
   - Otherwise a default scan configuration is generated with `42c-ast` (taking the API's tags into account) and saved to the platform for future runs.
   - The scan runs locally with `42c-ast`, and the report is uploaded to the platform and checked against the SQGs.

Because the scan relies on the audit to upload the APIs, **the audit action must always run before the scan action.** APIs that the scan finds locally but cannot find on the platform (for example, because the audit didn't run, or ran with different settings) are reported as `not found on the platform`, are not scanned, and fail the step.

To make sure both actions find the same APIs, give them the same `root-directory` and `enable-graphql` values and use one `42c-conf.yaml` file. If you use `42c-conf.yaml` to map files to existing API IDs, or to define collections, the scan reads those settings too.

## The 42c-ast binary

The scan runs the `42c-ast` binary, which must be present in `install-dir` (by default `.42crunch/bin`, relative to the workspace) before the scan step runs. If the binary is missing, the scan step fails with:

```
42c-ast binary not found in <workspace>/.42crunch/bin, add 42Crunch/api-scan-action/setup step before the scan
```

You can get the binary there in one of two ways:

- **Use the `setup` action.** It reads the 42c-ast manifest from `repository`, then downloads the binary for the runner's platform unless the binary already in `install-dir` is the latest one. The download is checked against the SHA256 in the manifest. The hash of the installed binary is then stored next to the binary in `42c-ast.sha256` and returned as the `sha256` output. You can combine `setup` with `actions/cache` so that the binary is downloaded only when a new version is released (see [examples](#examples)).
- **Install it some other way.** For example, you can restore it from a cache, copy it from an internal artifact store, or bake it into a self-hosted runner's workspace. In that case, you don't need the `setup` step. Put the binary at `<install-dir>/42c-ast` and make it executable.

Both actions run in a Linux Docker container, which mounts the workspace at a different path than on the runner. For this reason, `install-dir` must be relative to the workspace (absolute paths such as `${{ github.workspace }}/bin` are rejected), and it must be the same in the `setup` and `scan` steps.

## Getting started

This action uses 42Crunch Platform. Before using the action, you will need to have an account on the 42Crunch platform.

Then, follow the steps described in the [documentation](https://docs.42crunch.com/latest/content/tasks/integrate_github_actions.htm) to create an API token for the actions to authenticate to 42Crunch Platform. Save the token as a [repository secret](https://docs.github.com/en/actions/security-guides/using-secrets-in-github-actions) named `API_TOKEN`. The same token can be used by both the audit and the scan actions.

API Scan sends real requests to your API, so the API must be running and reachable from the GitHub runner, for example a service started earlier in the job or a test environment.

## Passing environment variables to the scan

The scan step passes its environment to `42c-ast`. Use the step's `env` block to set the values that the scan configuration reads from the environment, such as the address of the API under test, the credentials for its security schemes, or any variables used in the scan configuration:

```yaml
      - uses: 42Crunch/api-scan-action/scan@v1
        with:
          api-token: ${{ secrets.API_TOKEN }}
        env:
          # address of the API under test
          SCAN_HOST: http://localhost:2020
          # credentials for the security scheme named "basic"
          SCAN42C_SECURITY_BASIC: ${{ secrets.SCAN_BASIC_CREDENTIALS }}
          # any other variable used in the scan configuration
          FOO: bar
```

Credentials for a security scheme are passed in `SCAN42C_SECURITY_<SCHEME NAME>` variables. Store them as GitHub secrets rather than in the workflow file. Unless `disable-log-redaction` is set, the values of `SCAN42C_SECURITY_*` variables, and of variables whose names suggest a credential (`*TOKEN*`, `*SECRET*`, `*PASSWORD*`, `*API_KEY*` and similar), are redacted in the logs.

## Setup action parameters

### `install-dir`

Directory to install the `42c-ast` binary into, relative to the workspace. Must match the `install-dir` of the scan step. Default is `.42crunch/bin`.

### `repository`

URL of the repository with the 42c-ast manifest (`42c-ast-manifest.json`) and binaries. Default is `https://repo.42crunch.com/downloads`.

### `log-level`

Level of details in the logs, one of: `FATAL`, `ERROR`, `WARN`, `INFO`, `DEBUG`. Default is `INFO`.

### Outputs

- `path`: path to the `42c-ast` binary, relative to the workspace.
- `sha256`: SHA256 of the installed `42c-ast` binary. Use it in a cache key.

## Scan action parameters

### `api-token`

**Required** The API token that the action uses to authenticate to 42Crunch Platform. Don't put your API token directly in the workflow file! Instead, store it as a GitHub secret and refer to it as shown in the examples below.

### `platform-url`

The URL where you access 42Crunch Platform. Default is `https://us.42crunch.cloud`.

If you are an enterprise customer, enter the URL you use to access your production platform. It must be the same platform the audit action uploads to.

### `install-dir`

Directory that contains the `42c-ast` binary, relative to the workspace. Must match the `install-dir` of the setup step. Default is `.42crunch/bin`.

### `root-directory`

The root directory that contains the `42c-conf.yaml` configuration file. If not specified, the current working directory is used, which normally corresponds to the root of the checked out repository. Must match the `root-directory` of the audit action.

### `enable-graphql`

If set to `true`, GraphQL APIs are scanned in addition to REST APIs. Default is `false`. Must match the `enable-graphql` of the audit action.

### `ignore-failures`

If set to `true`, the step completes successfully even if some APIs are not found on the platform, fail to scan or don't pass the SQGs. The results are still shown in the logs and uploaded to the platform. Default is `false`.

This parameter can be useful if you want to detect SQG failures without enforcing them (for example, to give development teams a grace period before you start breaking builds).

### `ignore-network-errors`

If set to `true`, the step completes successfully even if a network error occurs (such as a failure to connect to 42Crunch Platform). Default is `false`.

### `log-level`

Level of details in the logs, one of: `FATAL`, `ERROR`, `WARN`, `INFO`, `DEBUG`. Default is `INFO`.

### `disable-log-redaction`

If set to `true`, secrets such as tokens and credentials are not redacted in the logs. Use for troubleshooting only. Default is `false`.

## Failure conditions

The scan step fails if any API it found locally:

- is not found on the platform (the audit has not uploaded it),
- fails to scan (for example, `42c-ast` exits with an error, or the API definition can't be bundled), or
- doesn't pass the SQGs defined on the platform.

Collections in `42c-conf.yaml` that set `ignore_failures` are excluded from these checks. Use the `ignore-failures` parameter to disable them for the whole step.

At the end of the run, the action prints a summary for each API. The summary shows whether the API was scanned, its SQG status, and a link to the detailed scan report in 42Crunch Platform.

## Examples

### Simple workflow

The audit uploads the APIs, the setup step downloads `42c-ast`, and the scan step scans every API that the audit uploaded:

```yaml
name: "42Crunch API Dynamic Security Testing"

on:
  push:
    branches: [ "main" ]
  pull_request:
    branches: [ "main" ]

env:
  PLATFORM_URL: https://us.42crunch.cloud

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6

      # 1. Audit: discovers the APIs and uploads them to 42Crunch Platform
      - uses: 42Crunch/api-security-audit-action@v5
        with:
          api-token: ${{ secrets.API_TOKEN }}
          platform-url: ${{ env.PLATFORM_URL }}

      # 2. Setup: makes sure an up-to-date 42c-ast binary is in .42crunch/bin
      - uses: 42Crunch/api-scan-action/setup@v1

      # 3. Scan: scans every API that the audit uploaded
      - uses: 42Crunch/api-scan-action/scan@v1
        with:
          api-token: ${{ secrets.API_TOKEN }}
          platform-url: ${{ env.PLATFORM_URL }}
        env:
          SCAN_HOST: http://localhost:2020
          SCAN42C_SECURITY_BASIC: ${{ secrets.SCAN_BASIC_CREDENTIALS }}
```

### Caching the binary, with GraphQL APIs in a subdirectory

The setup step checks the manifest on every run, but downloads the binary only when the installed one is missing or out of date. Restore `install-dir` from the cache before setup, and save it with a key based on the `sha256` output, to download the binary only once per release.

This example also scans GraphQL APIs from the `graphql` directory. Note that `root-directory` and `enable-graphql` are the same for the audit and the scan steps, so that both find the same APIs:

```yaml
name: "42Crunch API Dynamic Security Testing"

on:
  push:
    branches: [ "main" ]
  pull_request:
    branches: [ "main" ]

env:
  PLATFORM_URL: https://us.42crunch.cloud

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6

      - uses: 42Crunch/api-security-audit-action@v4
        with:
          api-token: ${{ secrets.API_TOKEN }}
          platform-url: ${{ env.PLATFORM_URL }}
          root-directory: graphql
          enable-graphql: true

      - uses: actions/cache/restore@v5
        with:
          path: .42crunch/bin
          key: 42c-ast-
          restore-keys: 42c-ast-

      - id: setup
        uses: 42Crunch/api-scan-action/setup@v1

      - uses: actions/cache/save@v5
        with:
          path: .42crunch/bin
          key: 42c-ast-${{ steps.setup.outputs.sha256 }}

      - uses: 42Crunch/api-scan-action/scan@v1
        with:
          api-token: ${{ secrets.API_TOKEN }}
          platform-url: ${{ env.PLATFORM_URL }}
          root-directory: graphql
          enable-graphql: true
        env:
          SCAN_HOST: http://localhost:2020
          SCAN42C_SECURITY_BASIC: ${{ secrets.SCAN_BASIC_CREDENTIALS }}
```

`actions/cache/restore` finds the most recently saved binary by the `42c-ast-` prefix. If a cache entry for the current binary already exists, `actions/cache/save` logs a warning and doesn't fail the step.

### Binary installed without the setup action

If `42c-ast` is already available in `install-dir`, skip the setup step:

```yaml
      - uses: 42Crunch/api-security-audit-action@v4
        with:
          api-token: ${{ secrets.API_TOKEN }}

      # no setup step: the 42c-ast binary is already available
      # at tools/42c/42c-ast, relative to the workspace
      - uses: 42Crunch/api-scan-action/scan@v1
        with:
          api-token: ${{ secrets.API_TOKEN }}
          install-dir: tools/42c
        env:
          SCAN_HOST: http://localhost:2020
```

## Support

The action is maintained by the 42Crunch Ecosystems team. If you run into an issue, or have a question not answered here, you can create a support ticket at [support.42crunch.com](https://support.42crunch.com/).

When reporting an issue, include:
- The version of the GitHub action
- Relevant logs and error messages
- Steps to reproduce the issue
