using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

namespace FocusLabHelper;

internal static class Program
{
    public static async Task Main(string[] args)
    {
        if (args.Any(a => a.Equals("--self-test", StringComparison.OrdinalIgnoreCase)))
        {
            Environment.ExitCode = ProtocolSelfTest.Run();
            Console.Error.WriteLine($"FocusLab self-test exit code: {Environment.ExitCode}");
            return;
        }
        if (args.Any(a => a.Equals("--status-fixture", StringComparison.OrdinalIgnoreCase)))
        {
            var status = new StatusData(Protocol.Version, Protocol.HelperVersion, "win32", false, "idle", 0,
                "fixture", DateTimeOffset.UtcNow, Array.Empty<DisplayInfo>(), null);
            var envelope = new HelperEnvelope<StatusData>(true, Protocol.NewRequestId(), status);
            Console.WriteLine(JsonSerializer.Serialize(envelope, JsonDefaults.Options));
            return;
        }
        if (args.Any(a => a.Equals("--register-wake", StringComparison.OrdinalIgnoreCase)))
        {
            WakeRegistration.Register();
            return;
        }
        if (args.Any(a => a.Equals("--unregister-wake", StringComparison.OrdinalIgnoreCase)))
        {
            WakeRegistration.Unregister();
            return;
        }
        if (args.Any(a => a.Equals("--revoke", StringComparison.OrdinalIgnoreCase)))
        {
            new TokenStore().Revoke();
            WakeRegistration.Unregister();
            return;
        }
        if (args.Any(a => a.Equals("--wake", StringComparison.OrdinalIgnoreCase)))
        {
            var uri = args.FirstOrDefault(a => a.StartsWith("focuslab-helper:", StringComparison.OrdinalIgnoreCase));
            if (uri is null || !WakeRegistration.IsPureWake(uri)) return;
            // A registered focuslab-helper:// URI first wakes an already running process. If there is
            // no process yet, continue into the server below so the URI still starts the helper.
            if (await WakeRegistration.WakeExistingAsync(CancellationToken.None)) return;
        }

        var serviceTest = args.Contains("--service-self-test");
        var serviceDirectory = serviceTest ? Path.Combine(Path.GetTempPath(), "focuslab-http-test-" + Guid.NewGuid().ToString("N")) : null;
        if (!serviceTest) { WakeRegistration.Register(); DisplayService.ConfigureDpiAwareness(); }
        var builder = WebApplication.CreateBuilder(args.Where(a => a != "--service-self-test").ToArray());
        builder.WebHost.UseKestrel(options =>
        {
            options.Listen(IPAddress.Parse(Protocol.Host), Protocol.Port);
            options.Limits.MaxRequestBodySize = Protocol.LiveMaxBytes + (4 * 1024 * 1024);
        });
        builder.Services.AddSingleton<TokenStore>();
        builder.Services.AddSingleton<DisplayService>();
        builder.Services.AddSingleton<WallpaperService>();
        if (serviceDirectory is not null)
        {
            var displays = new DisplayService(() => new[] { new DisplayService.DisplayMonitor(new DisplayInfo("fixture", "Test display", 1920, 1080, 1, true), 0, 0, 1920, 1080) });
            builder.Services.AddSingleton(new TokenStore(Path.Combine(serviceDirectory, "pairing")));
            builder.Services.AddSingleton(displays);
            builder.Services.AddSingleton(new WallpaperService(displays, Path.Combine(serviceDirectory, "media")));
        }
        builder.Services.Configure<FormOptions>(options => options.MultipartBodyLengthLimit = Protocol.LiveMaxBytes);
        var app = builder.Build();
        using var tray = serviceTest ? null : new HelperTray(app.Services.GetRequiredService<WallpaperService>(),
            app.Services.GetRequiredService<TokenStore>(), app.Lifetime.StopApplication);
        app.Lifetime.ApplicationStopping.Register(() => app.Services.GetRequiredService<WallpaperService>().Dispose());

        app.Use(async (context, next) =>
        {
            context.Response.Headers["X-FocusLab-Protocol"] = Protocol.Version;
            var origin = context.Request.Headers["Origin"].FirstOrDefault();
            if (!Protocol.IsValidHost(context.Request))
            {
                await WriteError(context, "invalid_host", "Only 127.0.0.1:47321 is accepted", 400, false);
                return;
            }
            if (!Protocol.IsAllowedOrigin(origin))
            {
                await WriteError(context, "origin_forbidden", "Origin is not allowed", 403, false);
                return;
            }
            if (!string.IsNullOrWhiteSpace(origin))
            {
                context.Response.Headers["Access-Control-Allow-Origin"] = origin;
                context.Response.Headers["Access-Control-Allow-Headers"] =
                    "Origin, Accept, Authorization, Content-Type, Idempotency-Key, X-FocusLab-Protocol, X-FocusLab-Target, X-FocusLab-Resolution, X-FocusLab-Title, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id, Access-Control-Request-Private-Network";
                context.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                context.Response.Headers["Access-Control-Max-Age"] = "600";
                context.Response.Headers["Access-Control-Expose-Headers"] =
                    "X-FocusLab-Protocol, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id";
                context.Response.Headers["Vary"] = "Origin, Access-Control-Request-Headers, Access-Control-Request-Method, Access-Control-Request-Private-Network";
                if (context.Request.Headers["Access-Control-Request-Private-Network"] == "true")
                    context.Response.Headers["Access-Control-Allow-Private-Network"] = "true";
            }
            if (HttpMethods.IsOptions(context.Request.Method))
            {
                context.Response.StatusCode = StatusCodes.Status204NoContent;
                return;
            }
            if (context.Request.ContentType?.Contains("json", StringComparison.OrdinalIgnoreCase) == true &&
                (context.Request.ContentLength is null || context.Request.ContentLength > 8192))
            { await WriteError(context, "payload_too_large", "JSON requests require a Content-Length of at most 8192 bytes", 413, false); return; }
            await next();
        });

        app.MapGet("/health", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            await WriteEnvelope(context, new HealthData(true, Protocol.Version, Protocol.HelperVersion, "win32", tokens.IsPaired));
        });

        app.MapPost("/pair/request", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            try { _ = await ReadJsonOrEmpty<PairRequestBody>(context); }
            catch (JsonException)
            {
                await WriteError(context, "helper_error", "Request body is not valid JSON", 400, false);
                return;
            }
            var origin = context.Request.Headers["Origin"].FirstOrDefault() ?? "native-local";
            var challenge = tokens.CreatePairing(origin);
            tray?.ShowPairing(origin, allowed => tokens.ApprovePairing(challenge.PairingId, origin, allowed));
            await WriteEnvelope(context, new PairRequestData(challenge.PairingId, challenge.ExpiresAt));
        });

        app.MapGet("/pair/status/{pairingId}", async (HttpContext context, string pairingId, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            if (string.IsNullOrWhiteSpace(pairingId) || pairingId.Length > 96)
            { await WriteError(context, "invalid_state", "Invalid pairing request", 400, false); return; }
            var origin = context.Request.Headers["Origin"].FirstOrDefault() ?? "native-local";
            try
            {
                var result = tokens.GetPairingStatus(pairingId, origin, out var token, out var expiresAt);
                await WriteEnvelope(context, new PairStatusData(result.Status, token, expiresAt));
            }
            catch (Exception ex) when (ex is IOException or CryptographicException or UnauthorizedAccessException)
            { await WriteError(context, "helper_error", "Pairing storage could not be read or written.", 500, true); }
        });

        app.MapPost("/pair/cancel/{pairingId}", async (HttpContext context, string pairingId, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            var origin = context.Request.Headers["Origin"].FirstOrDefault() ?? "native-local";
            tokens.CancelPairing(pairingId, origin);
            await WriteEnvelope(context, new PairStatusData("denied"));
        });

        app.MapPost("/pair/revoke-all", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await Authorize(context, tokens)) return;
            tokens.Revoke();
            await WriteEnvelope(context, new { revoked = true });
        });
        app.MapPost("/pair/revoke", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await Authorize(context, tokens)) return;
            tokens.Revoke();
            await WriteEnvelope(context, new { revoked = true });
        });

        app.MapGet("/status", async (HttpContext context, TokenStore tokens, WallpaperService wallpaper) =>
        {
            if (!await Authorize(context, tokens)) return;
            await WriteEnvelope(context, wallpaper.Status(tokens));
        });

        app.MapPost("/wallpaper/static", async (HttpContext context, TokenStore tokens, WallpaperService wallpaper) =>
            await ApplyWallpaper(context, tokens, wallpaper, "static"));
        app.MapPost("/wallpaper/live", async (HttpContext context, TokenStore tokens, WallpaperService wallpaper) =>
            await ApplyWallpaper(context, tokens, wallpaper, "live"));
        app.MapPost("/wallpaper/fallback-frame", async (HttpContext context, TokenStore tokens, WallpaperService wallpaper) =>
            await ApplyWallpaper(context, tokens, wallpaper, "fallback"));

        app.MapPost("/wallpaper/control", async (HttpContext context, TokenStore tokens, WallpaperService wallpaper) =>
        {
            if (!await Authorize(context, tokens)) return;
            if (!await EnsureTopology(context, wallpaper)) return;
            ControlBody? body;
            try { body = await ReadJsonOrEmpty<ControlBody>(context); }
            catch (JsonException)
            {
                await WriteError(context, "helper_error", "Request body is not valid JSON", 400, false);
                return;
            }
            var operationId = body?.OperationId ?? context.Request.Headers["X-FocusLab-Operation-Id"].FirstOrDefault();
            var target = body?.Target ?? context.Request.Query["target"].FirstOrDefault();
            var operation = wallpaper.Control(body?.Action, operationId, target,
                context.Request.Headers["Idempotency-Key"].FirstOrDefault());
            if (operation.State == "failed")
            {
                await WriteError(context, operation.Error?.Code ?? "invalid_state", operation.Error?.Message ?? "Control action failed", 409, operation.Error?.Retryable == true,
                    operation.Id, operation.Id);
                return;
            }
            await WriteEnvelope(context, operation, operation.Id);
        });

        app.MapGet("/operations/{id}", async (HttpContext context, string id, TokenStore tokens, WallpaperService wallpaper) =>
        {
            if (!await Authorize(context, tokens)) return;
            var operation = wallpaper.GetOperation(id);
            if (operation is null)
            {
                await WriteError(context, "helper_error", "Operation not found", 404, false);
                return;
            }
            await WriteEnvelope(context, operation, operation.Id);
        });

        app.MapPost("/operations/{id}/cancel", async (HttpContext context, string id, TokenStore tokens, WallpaperService wallpaper) =>
        {
            if (!await Authorize(context, tokens)) return;
            if (wallpaper.GetOperation(id) is null) { await WriteError(context, "invalid_state", "Operation not found", 404, false); return; }
            var operation = wallpaper.Cancel(id);
            await WriteEnvelope(context, operation, operation.Id);
        });

        try
        {
            if (serviceTest)
            {
                await app.StartAsync();
                try { await HttpSelfTest.Run(app.Services.GetRequiredService<TokenStore>()); }
                finally { await app.StopAsync(); if (serviceDirectory is not null) Directory.Delete(serviceDirectory, true); }
            }
            else await app.RunAsync();
        }
        catch (IOException ex) when (ex.Message.Contains("address", StringComparison.OrdinalIgnoreCase) ||
                                    ex.Message.Contains("in use", StringComparison.OrdinalIgnoreCase))
        {
            Console.Error.WriteLine("FocusLab Helper could not bind 127.0.0.1:47321: port_in_use");
            Environment.ExitCode = 2;
        }
    }

    private static async Task ApplyWallpaper(HttpContext context, TokenStore tokens, WallpaperService wallpaper,
        string kind)
    {
        if (!await Authorize(context, tokens)) return;
        var mime = context.Request.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
        if (mime != (kind == "live" ? "video/mp4" : "image/png"))
        { await WriteError(context, "invalid_media", "Raw PNG or MP4 with its exact MIME is required", 415, false); return; }
        WallpaperBody? body;
        try { body = await ReadWallpaperBody(context); }
        catch (JsonException)
        {
            await WriteError(context, "helper_error", "Request body is not valid JSON", 400, false);
            return;
        }
        catch (InvalidDataException ex)
        {
            await WriteError(context, "payload_too_large", ex.Message, 413, false);
            return;
        }
        body ??= new WallpaperBody();
        var idempotency = context.Request.Headers["Idempotency-Key"].FirstOrDefault() ?? body.IdempotencyKey;
        var previous = wallpaper.GetByIdempotency(idempotency);
        if (previous is not null)
        {
            if (previous.State == "failed")
            {
                var previousCode = wallpaper.ErrorCode(previous.Id) ?? "helper_error";
                await WriteError(context, previousCode, previous.Error?.Message ?? "Wallpaper operation failed",
                    previousCode == "display_topology_changed" ? 409 : 400,
                    previousCode == "display_topology_changed", previous.Id, previous.Id);
                return;
            }
            await WriteEnvelope(context, previous, previous.Id);
            return;
        }
        if (!await EnsureTopology(context, wallpaper)) return;
        if (kind == "fallback")
        {
            try
            {
                wallpaper.ValidateFallbackParent(context.Request.Headers["X-FocusLab-Operation-Id"].FirstOrDefault(), body.DisplayId ?? body.Target);
            }
            catch (WallpaperService.OperationException ex)
            {
                await WriteError(context, ex.Code, ex.Message, 409, false);
                return;
            }
        }
        OperationData operation;
        try { operation = wallpaper.CreateOperation(kind == "fallback" ? "fallback-frame" : kind, body.DisplayId ?? body.Target); }
        catch (WallpaperService.OperationException ex)
        {
            await WriteError(context, ex.Code, ex.Message, ex.Code == "busy" ? 409 : 400, ex.Code == "busy");
            return;
        }
        wallpaper.RememberIdempotency(idempotency, operation.Id);
        using var linkedCancellation = CancellationTokenSource.CreateLinkedTokenSource(
            context.RequestAborted, wallpaper.TokenFor(operation.Id));
        linkedCancellation.CancelAfter(TimeSpan.FromMinutes(2));
        var cancellation = linkedCancellation.Token;
        operation = await wallpaper.UploadAndQueueAsync(operation, body, context.Request, kind, cancellation);
        if (operation.State == "failed")
        {
            var code = wallpaper.ErrorCode(operation.Id) ?? "helper_error";
            var status = code switch { "display_topology_changed" => 409, "payload_too_large" => 413, _ => 400 };
            await WriteError(context, code, operation.Error?.Message ?? "Wallpaper operation failed", status,
                code == "display_topology_changed", operation.Id, operation.Id);
            return;
        }
        context.Response.StatusCode = StatusCodes.Status202Accepted;
        await WriteEnvelope(context, operation, operation.Id);
    }

    private static async Task<bool> Authorize(HttpContext context, TokenStore tokens)
    {
        if (!await EnsureProtocol(context)) return false;
        var supplied = Protocol.BearerToken(context.Request);
        if (!tokens.Authenticate(supplied, context.Request.Headers["Origin"].FirstOrDefault()))
        {
            await WriteError(context, "unauthorized", "Pairing token is missing or invalid", 401, false);
            return false;
        }
        return true;
    }

    private static Task<bool> EnsureProtocol(HttpContext context)
    {
        if (Protocol.IsValidProtocol(context.Request)) return Task.FromResult(true);
        return RejectProtocol(context);
    }

    private static async Task<bool> RejectProtocol(HttpContext context)
    {
        await WriteError(context, "protocol_version_unsupported", "Unsupported X-FocusLab-Protocol major version", 426, false);
        return false;
    }

    private static async Task<T?> ReadJsonOrEmpty<T>(HttpContext context)
    {
        if (context.Request.ContentLength == 0 || context.Request.HasFormContentType) return default;
        if (context.Request.ContentType?.Contains("json", StringComparison.OrdinalIgnoreCase) != true) return default;
        return await JsonSerializer.DeserializeAsync<T>(context.Request.Body, JsonDefaults.Options, context.RequestAborted);
    }

    private static async Task<WallpaperBody> ReadWallpaperBody(HttpContext context)
    {
        var query = context.Request.Query;
        var defaults = new WallpaperBody(query["displayId"].FirstOrDefault(), query["target"].FirstOrDefault(),
            query["resolution"].FirstOrDefault(), query["presetTitle"].FirstOrDefault());
        if (context.Request.HasFormContentType)
        {
            var form = await context.Request.ReadFormAsync(context.RequestAborted);
            return new WallpaperBody(
                form["displayId"].FirstOrDefault() ?? defaults.DisplayId, form["target"].FirstOrDefault() ?? defaults.Target,
                form["resolution"].FirstOrDefault() ?? defaults.Resolution,
                form["presetTitle"].FirstOrDefault() ?? defaults.PresetTitle,
                form["imageBase64"].FirstOrDefault(), form["videoBase64"].FirstOrDefault(),
                form["mediaBase64"].FirstOrDefault(), form["imagePath"].FirstOrDefault(), form["videoPath"].FirstOrDefault(),
                form["fallbackFrameBase64"].FirstOrDefault(), form["idempotencyKey"].FirstOrDefault());
        }
        if (context.Request.ContentType?.Contains("json", StringComparison.OrdinalIgnoreCase) == true &&
            (context.Request.ContentLength is null || context.Request.ContentLength > 0))
            return await JsonSerializer.DeserializeAsync<WallpaperBody>(context.Request.Body, JsonDefaults.Options, context.RequestAborted)
                ?? defaults;
        return defaults;
    }

    private static async Task<bool> EnsureTopology(HttpContext context, WallpaperService wallpaper)
    {
        var expected = context.Request.Headers["X-FocusLab-Topology-Revision"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(expected) || expected == wallpaper.DisplayTopologyRevision)
            return true;
        await WriteError(context, "display_topology_changed", "Display topology changed; refresh status and retry", 409, true);
        return false;
    }

    private static async Task WriteEnvelope<T>(HttpContext context, T data, string? operationId = null)
    {
        var requestId = Protocol.NewRequestId();
        context.Response.ContentType = "application/json; charset=utf-8";
        await context.Response.WriteAsJsonAsync(new HelperEnvelope<T>(true, requestId, data, operationId), JsonDefaults.Options);
    }

    private static async Task WriteError(HttpContext context, string code, string message, int status,
        bool retryable, string? operationId = null, string? requestId = null)
    {
        context.Response.StatusCode = status;
        context.Response.ContentType = "application/json; charset=utf-8";
        var id = requestId ?? Protocol.NewRequestId();
        await context.Response.WriteAsJsonAsync(new HelperEnvelope<object>(false, id, null, operationId,
            new HelperError(code, message, retryable, id)), JsonDefaults.Options);
    }
}
