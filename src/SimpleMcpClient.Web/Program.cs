using SimpleMcpClient.Core;
using SimpleMcpClient.Web;
using System.Text.Json.Nodes;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://0.0.0.0:8080");
builder.Logging.ClearProviders();
builder.Logging.AddJsonConsole();
if (!string.IsNullOrWhiteSpace(builder.Configuration["APPLICATIONINSIGHTS_CONNECTION_STRING"]))
{
    builder.Services.AddApplicationInsightsTelemetry();
}
var app = builder.Build();

app.Use(async (context, next) =>
{
    context.Response.Headers["Content-Security-Policy"] =
        "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";

    try
    {
        await next();
    }
    catch (Exception exception)
    {
        var correlationId = context.TraceIdentifier;
        app.Logger.LogError(
            "Request failed with error type {ErrorType} and correlation id {CorrelationId}",
            exception.GetType().Name,
            correlationId);
        if (!context.Response.HasStarted)
        {
            context.Response.Clear();
            context.Response.StatusCode = exception is ArgumentException
                ? StatusCodes.Status400BadRequest
                : StatusCodes.Status502BadGateway;
            await context.Response.WriteAsJsonAsync(new
            {
                error = exception switch
                {
                    ArgumentException => exception.Message,
                    McpProtocolException => $"The MCP server reported: {Truncate(exception.Message, 300)}",
                    HttpRequestException => "Could not reach the MCP server. Check the endpoint URL and that the server is running.",
                    _ => "The MCP request failed."
                },
                correlationId
            });
        }
    }
});

app.UseMiddleware<McpAuthenticationMiddleware>();
app.UseDefaultFiles();
// Revalidate with the ETag on every load so deployments are picked up immediately.
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context => context.Context.Response.Headers.CacheControl = "no-cache"
});
app.MapGet("/health/live", () => Results.Ok(new { status = "live" }));
app.MapGet("/health/ready", () => Results.Ok(new { status = "ready" }));

app.MapPost("/api/tools", async (McpRequest request, HttpContext context) =>
{
    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.ListToolsAsync(context.RequestAborted));
});

app.MapPost("/api/resources", async (McpRequest request, HttpContext context) =>
{
    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.ListResourcesAsync(context.RequestAborted));
});

app.MapPost("/api/prompts", async (McpRequest request, HttpContext context) =>
{
    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.ListPromptsAsync(context.RequestAborted));
});

app.MapPost("/api/tools/call", async (McpRequest request, HttpContext context) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "A tool name is required." });
    }

    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.CallToolAsync(request.Name, request.Arguments, context.RequestAborted));
});

app.MapPost("/api/resources/read", async (McpRequest request, HttpContext context) =>
{
    if (string.IsNullOrWhiteSpace(request.Uri))
    {
        return Results.BadRequest(new { error = "A resource URI is required." });
    }

    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.ReadResourceAsync(request.Uri, context.RequestAborted));
});

app.MapPost("/api/prompts/get", async (McpRequest request, HttpContext context) =>
{
    if (string.IsNullOrWhiteSpace(request.Name))
    {
        return Results.BadRequest(new { error = "A prompt name is required." });
    }

    await using var client = await ConnectAsync(request, context.RequestAborted);
    return Results.Ok(await client.GetPromptAsync(request.Name, request.Arguments, context.RequestAborted));
});

app.Run();

async Task<McpClientSession> ConnectAsync(McpRequest request, CancellationToken cancellationToken)
{
    if (!Uri.TryCreate(request.Endpoint, UriKind.Absolute, out var endpoint))
    {
        throw new ArgumentException("Enter a valid MCP endpoint URL.");
    }

    return await McpClientSession.ConnectHttpAsync(
        endpoint,
        request.BearerToken,
        allowPrivateNetwork: app.Environment.IsDevelopment(),
        allowedHosts: builder.Configuration["MCP_ALLOWED_HOSTS"],
        cancellationToken);
}

static string Truncate(string value, int maxLength) =>
    value.Length <= maxLength ? value : string.Concat(value.AsSpan(0, maxLength), "…");

public sealed record McpRequest(
    string Endpoint,
    string? BearerToken,
    string? Name,
    JsonObject? Arguments,
    string? Uri);
