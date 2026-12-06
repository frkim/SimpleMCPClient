# Security Policy

## Reporting a vulnerability

Please report vulnerabilities through GitHub's private vulnerability reporting for this repository. Do not open a public issue containing exploit details or credentials.

The hosted app uses Azure Container Apps authentication with a single-tenant Microsoft Entra app registration. The app also rejects API requests without the `X-MS-CLIENT-PRINCIPAL-ID` header injected by the Container Apps authentication layer; never expose the app directly outside that layer. The proxy permits only HTTPS MCP destinations explicitly listed in `MCP_ALLOWED_HOSTS`. Treat the Entra app-registration client secret and MCP server bearer tokens as sensitive: they must not be added to logs or source control.

## Supported versions

Only the latest version on the default branch is supported.
