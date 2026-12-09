using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using SimpleMcpClient.Core;
using SimpleMcpClient.SampleServer;
using SimpleMcpClient.Web;
using System.Net;
using System.Text.Json.Nodes;

var checks = new List<(string Name, Func<Task> Run)>
{
    ("HTTP tools and tool execution", VerifyHttpToolsAsync),
    ("HTTP resources and prompts", VerifyHttpResourcesAndPromptsAsync),
    ("HTTP supported version and negotiated headers", VerifyHttpVersionNegotiationAsync),
    ("stdio tools and prompts", VerifyStdioAsync),
    ("endpoint validation", VerifyEndpointValidationAsync),
    ("web API sign-in required by default", VerifyRequiredSignInAsync),
    ("web API anonymous access opt-in", VerifyAnonymousAccessAsync)
};

var failures = 0;
foreach (var (name, run) in checks)
{
    try
    {
        await run();
        Console.WriteLine($"PASS {name}");
    }
    catch (Exception exception)
    {
        failures++;
        Console.Error.WriteLine($"FAIL {name}: {exception.Message}");
    }
}

Console.WriteLine($"{checks.Count - failures}/{checks.Count} smoke checks passed.");
return failures == 0 ? 0 : 1;

static async Task VerifyHttpToolsAsync()
{
    await using var server = await StartServerAsync();
    await using var client = await McpClientSession.ConnectHttpAsync(server.Endpoint, allowPrivateNetwork: true);

    var tools = await client.ListToolsAsync();
    Check(tools.Count == 2, "Expected echo and add tools.");
    Check(tools[0]?["name"]?.GetValue<string>() == "echo", "Expected echo to be the first tool.");

    var echo = await client.CallToolAsync("echo", new JsonObject { ["text"] = "hello MCP" });
    Check(echo["content"]?[0]?["text"]?.GetValue<string>() == "hello MCP", "Echo tool returned the wrong content.");
    Check(echo["isError"]?.GetValue<bool>() == false, "Echo tool should succeed.");

    var sum = await client.CallToolAsync("add", new JsonObject { ["left"] = 19, ["right"] = 23 });
    Check(sum["content"]?[0]?["text"]?.GetValue<string>() == "42", "Add tool returned the wrong sum.");
}

static async Task VerifyHttpResourcesAndPromptsAsync()
{
    await using var server = await StartServerAsync();
    await using var client = await McpClientSession.ConnectHttpAsync(server.Endpoint, allowPrivateNetwork: true);

    var resources = await client.ListResourcesAsync();
    Check(resources.Count == 1, "Expected one sample resource.");
    var resource = await client.ReadResourceAsync(resources[0]?["uri"]?.GetValue<string>() ?? "");
    Check(
        resource["contents"]?[0]?["text"]?.GetValue<string>() == "Hello from an in-memory MCP resource.",
        "Resource contents did not match.");

    var prompts = await client.ListPromptsAsync();
    Check(prompts.Count == 1, "Expected one sample prompt.");
    var prompt = await client.GetPromptAsync("greeting", new JsonObject { ["name"] = "Ada" });
    Check(
        prompt["messages"]?[0]?["content"]?["text"]?.GetValue<string>() == "Say hello to Ada.",
        "Prompt was not rendered with the supplied argument.");
}

static async Task VerifyStdioAsync()
{
    var serverPath = Path.Combine(AppContext.BaseDirectory, "SimpleMcpClient.SampleServer.dll");
    Check(File.Exists(serverPath), "The sample server assembly was not copied beside the smoke-test runner.");
    await using var client = await McpClientSession.ConnectStdioAsync("dotnet", [serverPath, "--stdio"]);
    Check((await client.ListToolsAsync()).Count == 2, "stdio transport did not list tools.");
    var prompt = await client.GetPromptAsync("greeting", new JsonObject { ["name"] = "CLI" });
    Check(
        prompt["messages"]?[0]?["content"]?["text"]?.GetValue<string>() == "Say hello to CLI.",
        "stdio transport did not retrieve the prompt.");
}

static async Task VerifyHttpVersionNegotiationAsync()
{
    var builder = WebApplication.CreateBuilder();
    builder.WebHost.UseUrls("http://127.0.0.1:0");
    builder.Logging.ClearProviders();
    await using var app = builder.Build();
    app.MapPost("/mcp", async (HttpContext context) =>
    {
        var request = await JsonNode.ParseAsync(context.Request.Body) as JsonObject
            ?? throw new InvalidOperationException("Expected a JSON-RPC request.");
        if (request["method"]?.GetValue<string>() == "initialize")
        {
            var version = request["params"]?["protocolVersion"]?.GetValue<string>();
            if (version is not ("2024-11-05" or "2025-03-26" or "2025-06-18" or "2025-11-25"))
            {
                return Results.Json(new
                {
                    jsonrpc = "2.0",
                    id = request["id"]?.GetValue<int>(),
                    error = new { code = -32022, message = "Unsupported initialization protocol version." }
                });
            }

            var response = SampleMcpProtocol.Handle(request)!;
            response["result"]!["protocolVersion"] = "2025-03-26";
            return Results.Json(response);
        }

        Check(context.Request.Headers["MCP-Protocol-Version"] == "2025-03-26",
            "Subsequent HTTP requests must use the server-negotiated protocol version.");
        var result = SampleMcpProtocol.Handle(request);
        return result is null ? Results.Accepted() : Results.Json(result);
    });
    await app.StartAsync();
    using var http = CreateWebClient(app);
    await using var client = await McpClientSession.ConnectHttpAsync(new Uri(http.BaseAddress!, "mcp"), allowPrivateNetwork: true);
    Check((await client.ListToolsAsync()).Count == 2, "Tool discovery failed after version negotiation.");
    await app.StopAsync();
}

static async Task VerifyEndpointValidationAsync()
{
    await ExpectAsync<ArgumentException>(() =>
        McpEndpointValidator.ValidateAsync(
            new Uri("https://blocked.example.test/mcp"),
            allowPrivateNetwork: false,
            allowedHosts: "mcp.example.test"));
    await ExpectAsync<ArgumentException>(() =>
        McpEndpointValidator.ValidateAsync(new Uri("file:///etc/passwd"), allowPrivateNetwork: true, allowedHosts: null));
    await ExpectAsync<ArgumentException>(() =>
        McpEndpointValidator.ValidateAsync(new Uri("http://127.0.0.1:5005/mcp"), allowPrivateNetwork: false, allowedHosts: null));
    await ExpectAsync<ArgumentException>(() =>
        McpEndpointValidator.ValidateAsync(
            new Uri("http://mcp.example.test/mcp"),
            allowPrivateNetwork: false,
            allowedHosts: "mcp.example.test"));
    await McpEndpointValidator.ValidateAsync(
        new Uri("https://mcp.example.test/mcp"),
        allowPrivateNetwork: false,
        allowedHosts: "mcp.example.test");
    await ExpectAsync<ArgumentException>(() =>
        McpClientSession.ConnectHttpAsync(
            new Uri("http://127.0.0.1:5005/mcp"),
            bearerToken: "token\r\nX-Injected: value",
            allowPrivateNetwork: true));
}

static async Task VerifyRequiredSignInAsync()
{
    await using var app = CreateAccessTestApp(Environments.Production);
    await app.StartAsync();
    using var client = CreateWebClient(app);
    using var denied = await client.PostAsync("/api/tools", null);
    Check(denied.StatusCode == HttpStatusCode.Unauthorized, "Production must require sign-in by default.");
    var error = JsonNode.Parse(await denied.Content.ReadAsStringAsync());
    Check(!string.IsNullOrWhiteSpace(error?["correlationId"]?.GetValue<string>()), "Sign-in errors need a correlation ID.");

    client.DefaultRequestHeaders.Add("X-MS-CLIENT-PRINCIPAL-ID", "platform-injected-test-principal");
    using var allowed = await client.PostAsync("/api/tools", null);
    Check(allowed.IsSuccessStatusCode, "The platform-authenticated principal must retain access.");
    client.DefaultRequestHeaders.Remove("X-MS-CLIENT-PRINCIPAL-ID");
    using var health = await client.GetAsync("/health/live");
    Check(health.IsSuccessStatusCode, "The application sign-in guard must not block health probes.");
    await app.StopAsync();
}

static async Task VerifyAnonymousAccessAsync()
{
    foreach (var (environment, setting) in new[]
    {
        (Environments.Production, "false"),
        (Environments.Development, (string?)null)
    })
    {
        await using var app = CreateAccessTestApp(environment, setting);
        await app.StartAsync();
        using var client = CreateWebClient(app);
        using var response = await client.PostAsync("/api/tools", null);
        Check(response.IsSuccessStatusCode, $"Anonymous API access was blocked in {environment}.");
        await app.StopAsync();
    }
}

static WebApplication CreateAccessTestApp(string environment, string? requireAuthentication = null)
{
    var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
    builder.Configuration.Sources.Clear();
    builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["MCP_REQUIRE_AUTHENTICATION"] = requireAuthentication
    });
    builder.WebHost.UseUrls("http://127.0.0.1:0");
    builder.Logging.ClearProviders();
    var app = builder.Build();
    app.UseMiddleware<McpAuthenticationMiddleware>();
    app.MapPost("/api/tools", () => Results.Ok());
    app.MapGet("/health/live", () => Results.Ok());
    return app;
}

static HttpClient CreateWebClient(WebApplication app)
{
    var address = app.Services.GetRequiredService<IServer>()
        .Features.Get<IServerAddressesFeature>()?.Addresses.Single()
        ?? throw new InvalidOperationException("The web test host did not start.");
    return new HttpClient { BaseAddress = new Uri(address) };
}

static async Task<RunningSampleServer> StartServerAsync()
{
    var app = SampleMcpServerHost.Create([], "http://127.0.0.1:0");
    await app.StartAsync();
    var addresses = app.Services.GetRequiredService<IServer>()
        .Features.Get<IServerAddressesFeature>()?.Addresses;
    var address = addresses?.SingleOrDefault()
        ?? throw new InvalidOperationException("The sample server did not start on an ephemeral port.");
    return new RunningSampleServer(app, new Uri($"{address}/mcp"));
}

static void Check(bool condition, string message)
{
    if (!condition)
    {
        throw new InvalidOperationException(message);
    }
}

static async Task ExpectAsync<TException>(Func<Task> action) where TException : Exception
{
    try
    {
        await action();
    }
    catch (TException)
    {
        return;
    }

    throw new InvalidOperationException($"Expected {typeof(TException).Name}.");
}

sealed class RunningSampleServer(WebApplication app, Uri endpoint) : IAsyncDisposable
{
    public Uri Endpoint { get; } = endpoint;

    public async ValueTask DisposeAsync()
    {
        await app.StopAsync();
        await app.DisposeAsync();
    }
}
