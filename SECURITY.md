# Security Policy

## Reporting a vulnerability

Please report vulnerabilities through GitHub's private vulnerability reporting for this repository. Do not open a public issue containing exploit details or credentials.

The hosted app uses Azure Container Apps authentication with a single-tenant Microsoft Entra app registration. By default (`MCP_REQUIRE_AUTHENTICATION=true`), the app also rejects API requests without the `X-MS-CLIENT-PRINCIPAL-ID` header injected by that layer; never expose the app directly outside that layer. Development retains its local authentication bypass.

Setting the `production` GitHub environment variable `MCP_REQUIRE_AUTHENTICATION` to `false` and redeploying explicitly enables anonymous public proxy use. Bicep keeps the authentication platform and Entra provider enabled for optional sign-in, but allows anonymous requests at both the platform and application layers. Entra configuration and its client secret remain required. Tenant and app-assignment restrictions on sign-in do not restrict anonymous visitors.

In either mode, the production proxy permits only HTTPS MCP destinations whose exact host names are listed in `MCP_ALLOWED_HOSTS`; private-network protections remain enforced. Anonymous access does not permit arbitrary destinations. Review allowlisted servers and their upstream permissions before enabling public use. App sign-in does not authenticate to an upstream MCP server: protected upstreams still need their own bearer token; anonymous upstreams do not.

Application state and MCP credentials remain in memory only, with no application database or persistent credential storage. Treat the Entra app-registration client secret and MCP server bearer tokens as sensitive: they must not be added to logs or source control. Do not log MCP payloads.

## Supported versions

Only the latest version on the default branch is supported.
