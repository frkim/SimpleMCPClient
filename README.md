# Simple MCP Client

Simple MCP Client is a lightweight .NET 10 application for exploring and exercising Model Context Protocol servers. It includes a single-process web app, a command-line client, and an in-memory sample server and smoke-test runner. No application data or credentials are written to a database.

![Simple MCP Client web interface](docs/images/simple-mcp-client.png)

## Features

- Connect to MCP servers over Streamable HTTP or stdio.
- Discover and browse tools, resources, and prompts.
- Call tools, read resources, and render prompts with JSON arguments.
- Search, sort, and paginate capability lists in the web UI.
- View responses as a table (with per-row field details), syntax-highlighted pretty JSON, or the raw payload.
- Send an optional bearer token; credentials are held only in the current page/session and are never persisted.
- Inspect JWTs from the entry point next to the bearer token or detected response tokens, using read-only **Decoded** fields, **Pretty JSON**, and **Raw** tabs. Decoding happens only in the browser, without signature verification or persistence.
- Require Microsoft Entra sign-in by default, with opt-in anonymous access to allowlisted MCP servers.
- Light/dark theme follows the operating-system preference and remembers the theme choice.
- Run locally, in a container, or on Azure Container Apps (ACA).
- Azure infrastructure is defined in Bicep; all workload state remains in memory.

The web UI and its request handlers run together in one ASP.NET Core process; there is no separate API service. In production, the web proxy accepts only HTTPS MCP endpoints whose exact host names appear in `MCP_ALLOWED_HOSTS`. Local development allows HTTP and loopback MCP servers. CLI stdio commands execute locally under the current user.

The client initializes with MCP protocol version `2025-11-25` and uses the server-negotiated version on subsequent HTTP requests.

## Architecture

```mermaid
flowchart LR
    browser["Browser: HTML / CSS / JavaScript"]

    subgraph azure["Azure Container Apps environment"]
        subgraph web["Web app: single ASP.NET Core process"]
            handlers["Static files + /api request handlers"]
            webCore["SimpleMcpClient.Core"]
            handlers --> webCore
        end
    end

    cli[".NET CLI + SimpleMcpClient.Core"]
    remote["HTTP MCP servers"]
    sample["Local in-memory sample MCP server"]
    stdio["Local stdio MCP server process"]
    registry["Azure Container Registry"]
    insights["Application Insights"]
    logs["Log Analytics"]

    browser <-->|HTTPS: UI and API| handlers
    webCore <-->|Streamable HTTP: HTTPS + exact host allowlist| remote
    webCore <-->|Streamable HTTP: local development only| sample
    cli <-->|Streamable HTTP| remote
    cli <-->|Streamable HTTP| sample
    cli <-->|stdio: child process| stdio
    registry -.->|Image pull: managed identity with AcrPull| web
    handlers -.->|Telemetry| insights
    azure -.->|Container logs| logs
    insights -.->|Workspace-backed telemetry| logs
```

The web app can also run locally or in Docker; the Azure boundary shows its production hosting. The hosted web API requires Microsoft Entra sign-in by default and uses HTTP MCP connections only. The CLI runs independently and supports both HTTP and stdio; the sample server can also run as its stdio child process. Application state and MCP credentials stay in memory, with no application database or persistent credential store.

## Run locally

Prerequisite: [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0).

```bash
dotnet restore SimpleMcpClient.slnx
dotnet build SimpleMcpClient.slnx
```

In one terminal, start the in-memory sample MCP server:

```bash
dotnet run --project samples/SimpleMcpClient.SampleServer
```

In another terminal, start the web app:

```bash
ASPNETCORE_ENVIRONMENT=Development dotnet run --project src/SimpleMcpClient.Web
```

Open [http://localhost:8080](http://localhost:8080). The sample server endpoint is `http://localhost:5005/mcp`.

The repository's `NuGet.config` uses only the [Microsoft-protected NuGet feed](https://packagefeedproxy.microsoft.io/nuget/v3/index.json) for all builds, including local, Docker, GitHub Actions, and Azure Container Registry builds. Each build environment must be able to access the feed. If a package is unavailable, follow the approved CFS exception process instead of switching sources. See the [package-feed standard](https://github.com/frkim/ai-coding-standards/blob/main/standards/development/package-feeds.md).

## CLI

Run commands from the repository root:

```bash
# List tools, resources, and prompts
dotnet run --project src/SimpleMcpClient.Cli -- tools http://localhost:5005/mcp
dotnet run --project src/SimpleMcpClient.Cli -- resources http://localhost:5005/mcp
dotnet run --project src/SimpleMcpClient.Cli -- prompts http://localhost:5005/mcp

# Call a tool with JSON arguments
dotnet run --project src/SimpleMcpClient.Cli -- call http://localhost:5005/mcp echo '{"text":"hello MCP"}'

# Read a resource or render a prompt
dotnet run --project src/SimpleMcpClient.Cli -- read http://localhost:5005/mcp memory://welcome
dotnet run --project src/SimpleMcpClient.Cli -- prompt http://localhost:5005/mcp greeting '{"name":"Ada"}'

# Connect to a local stdio server (the separator divides server args from client args)
dotnet run --project src/SimpleMcpClient.Cli -- \
  --stdio dotnet samples/SimpleMcpClient.SampleServer/bin/Debug/net10.0/SimpleMcpClient.SampleServer.dll --stdio -- tools
```

Set `MCP_AUTH_TOKEN` in the CLI environment to send an `Authorization: Bearer` header to an HTTP server. Do not put tokens in command-line arguments, shell history, or source control.

## Build, lint, and test

```bash
dotnet format SimpleMcpClient.slnx --verify-no-changes --no-restore
dotnet build SimpleMcpClient.slnx --configuration Release -warnaserror
dotnet run --project tests/SimpleMcpClient.SmokeTests --configuration Release
node --test tests/jwt.test.cjs
```

The smoke-test application starts the in-memory sample server and verifies HTTP and stdio initialization, tool discovery and invocation, resource listing and reading, prompt listing and rendering, and endpoint validation.

The JWT helper tests use Node.js 18 or later and its built-in test runner; no npm packages are required.

## Container

```bash
docker build -t simplemcpclient .
docker run --rm -p 8080:8080 \
  -e ASPNETCORE_ENVIRONMENT=Development \
  -e MCP_ALLOWED_HOSTS=mcp.example.com \
  simplemcpclient
```

The container runs as the non-root .NET `app` user. This example uses Development mode for local testing. Set `MCP_ALLOWED_HOSTS` to a comma-separated list of exact MCP host names; omit schemes and paths. The production web proxy rejects all destinations that are not in this allowlist.

## Deploy to Azure Container Apps

The `deploy` job provisions a Consumption ACA environment, a Basic Azure Container Registry, a user-assigned managed identity, Log Analytics, and Application Insights. The identity is granted `AcrPull`; the app scales from zero to two replicas and exposes liveness/readiness probes. The CI workflow lints and compiles Bicep on every pull request. Deployments run from `main` or by manual dispatch and use the `production` GitHub environment. To deploy a non-main ref, select it when manually running the workflow and explicitly enable `deploy_from_ref`.

By default, Azure Container Apps authentication signs users in with Microsoft Entra ID before they reach the app. The API also requires the Entra principal header injected by the platform. No shared app access token is required. Development mode retains its local authentication bypass.

To opt in to anonymous use, set the `production` GitHub environment variable `MCP_REQUIRE_AUTHENTICATION` to `false` and redeploy. The Bicep parameter `requireEntraAuthentication` defaults to `true` and controls both the application's `MCP_REQUIRE_AUTHENTICATION` setting and the platform's unauthenticated-client action (`RedirectToLoginPage` or `AllowAnonymous`). The authentication platform, Entra provider, and client secret remain configured; optional sign-in is still available at `/.auth/login/aad`.

Anonymous mode makes the app a public proxy to **only the exact hosts in `MCP_ALLOWED_HOSTS`**, not to arbitrary MCP servers. HTTPS, host allowlisting, and private-network protections remain mandatory in production. Review the allowlist and upstream permissions before enabling it. App sign-in is independent of upstream MCP authentication: an anonymous upstream such as NovaLab needs no bearer token, while a protected upstream still requires its own bearer token whether or not the visitor signs in to this app. Tokens and MCP session state remain in memory only, with no persistent credential or application-data storage.

The authentication configuration references the Container App secret named `entra-client-secret`, not an environment-variable name. The secret is used by the platform and is not exposed to the application process. If the UI loads but the API asks you to sign in and `/.auth/login/aad` returns 404, check the application deployment for `AuthConfigSecretRefNotFound`; the app can be updated even when deployment of its authentication configuration fails.

Create a Microsoft Entra app registration for **accounts in this organizational directory only**. Configure it for web sign-in, and add this redirect URI after the first deployment reports the Container App URL:

```text
https://<container-app-fqdn>/.auth/login/aad/callback
```

In the app registration's Authentication settings, enable ID tokens. Set the following GitHub Actions variables and secret on the `production` environment:

| Setting | Type | Purpose |
| --- | --- | --- |
| `AZURE_CREDENTIALS` | Secret | Azure service-principal JSON containing `clientId`, `clientSecret`, `subscriptionId`, and `tenantId` |
| `ENTRA_CLIENT_SECRET` | Secret | Client secret for the single-tenant Entra app registration |
| `ENTRA_CLIENT_ID` | Variable | Application (client) ID of the Entra app registration |
| `ENTRA_TENANT_ID` | Variable | Directory (tenant) ID of the Entra tenant |
| `AZURE_RESOURCE_GROUP` | Variable | Resource group for the app, for example `rg-simplemcpclient-prod-eastus` |
| `AZURE_LOCATION` | Variable | Azure region, for example `eastus` |
| `AZURE_SUBSCRIPTION_ID` | Variable | Optional expected subscription ID; configure together with `AZURE_TENANT_ID` |
| `AZURE_TENANT_ID` | Variable | Optional expected tenant ID; configure together with `AZURE_SUBSCRIPTION_ID` |
| `AZURE_OWNER` | Variable | Workload owner tag |
| `AZURE_COST_CENTER` | Variable | Cost-center tag |
| `MCP_ALLOWED_HOSTS` | Variable | Comma-separated MCP host allowlist; configure before enabling user connections. For the NovaLab read-only ITSM endpoint, include `novalabmcp-prod-web.redmoss-257fdb6e.swedencentral.azurecontainerapps.io` |
| `MCP_REQUIRE_AUTHENTICATION` | Variable | Defaults to `true`; set to `false` to explicitly allow anonymous visitors to use allowlisted MCP servers |

When sign-in is used, the issuer is restricted to the configured Entra tenant. By default, any user in that tenant who can sign in to the app registration can use the app; use Entra enterprise-application assignment controls if access must be narrower. These assignment controls do not restrict anonymous visitors when anonymous mode is enabled.

When the expected subscription and tenant are configured, the workflow checks them against the deployment credentials before provisioning. Grant the deployment service principal permissions to create the resource group, deploy its resources, assign the `AcrPull` role, and perform the ACR build. Configure required reviewers and branch restrictions on the `production` GitHub environment. Never commit the service-principal JSON or client secret, or put either in a repository variable.

The Bicep template is in `infra/main.bicep`. Its parameter file, `infra/main.bicepparam`, reads `ENTRA_CLIENT_ID`, `ENTRA_TENANT_ID`, and `ENTRA_CLIENT_SECRET` from the environment, plus `MCP_REQUIRE_AUTHENTICATION` as a boolean (default `true`). Every workflow validation, preview, and deployment uses this parameter file and the same deployment environment. Manual deployments must supply the Entra values even in anonymous mode and a non-empty `mcpAllowedHosts` value. Do not write compiled parameter files containing the client secret to disk. The deployment workflow first creates shared infrastructure, builds the image in ACR, validates and previews the app, then deploys it.

## Repository standards

This repository targets .NET 10 LTS, uses lock files, and runs build, formatting, smoke tests, Docker validation, Bicep lint/build, and CodeQL in GitHub Actions. Package-feed instructions are linked above. Security and Azure practices follow the [ai-coding-standards](https://github.com/frkim/ai-coding-standards) guidance:

- [Development and package feeds](https://github.com/frkim/ai-coding-standards/blob/main/standards/development/development.md)
- [Azure and Bicep](https://github.com/frkim/ai-coding-standards/blob/main/standards/azure/azure.md)
- [GitHub Actions](https://github.com/frkim/ai-coding-standards/blob/main/standards/github/github.md)
- [Security](https://github.com/frkim/ai-coding-standards/blob/main/standards/security/security.md)

See [AGENTS.md](AGENTS.md) for the contributor and coding-agent contract.
