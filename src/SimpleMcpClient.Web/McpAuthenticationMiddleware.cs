using Microsoft.Extensions.Hosting;

namespace SimpleMcpClient.Web;

public sealed class McpAuthenticationMiddleware(
    RequestDelegate next,
    IHostEnvironment environment,
    IConfiguration configuration,
    ILogger<McpAuthenticationMiddleware> logger)
{
    private readonly bool _requireAuthentication =
        !environment.IsDevelopment() && configuration.GetValue("MCP_REQUIRE_AUTHENTICATION", true);

    public async Task InvokeAsync(HttpContext context)
    {
        if (_requireAuthentication
            && context.Request.Path.StartsWithSegments("/api")
            && string.IsNullOrWhiteSpace(context.Request.Headers["X-MS-CLIENT-PRINCIPAL-ID"]))
        {
            var correlationId = context.TraceIdentifier;
            logger.LogWarning("API sign-in required for request with correlation id {CorrelationId}", correlationId);
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await context.Response.WriteAsJsonAsync(new
            {
                error = "Sign in with your Microsoft Entra account to use the API.",
                correlationId
            });
            return;
        }

        await next(context);
    }
}
