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
        if (args.Any(a => a.Equals("--exit", StringComparison.OrdinalIgnoreCase)))
        {
            await WakeRegistration.ExitExistingAsync(CancellationToken.None);
            return;
        }
        if (args.Any(a => a.Equals("--wake", StringComparison.OrdinalIgnoreCase)))
        {
            // A registered focuslab-helper:// URI first wakes an already running process. If there is
            // no process yet, continue into the server below so the URI still starts the helper.
            if (await WakeRegistration.WakeExistingAsync(CancellationToken.None)) return;
        }

        WakeRegistration.Register();
        var builder = WebApplication.CreateBuilder(args);
        builder.WebHost.UseKestrel(options =>
        {
            options.Listen(IPAddress.Parse(Protocol.Host), Protocol.Port);
            options.Limits.MaxRequestBodySize = Protocol.LiveMaxBytes + (4 * 1024 * 1024);
        });
        builder.Services.AddSingleton<TokenStore>();
        builder.Services.AddSingleton<DisplayService>();
        builder.Services.AddSingleton<WallpaperService>();
        builder.Services.Configure<FormOptions>(options => options.MultipartBodyLengthLimit = Protocol.LiveMaxBytes);
        var app = builder.Build();

        app.Use(async (context, next) =>
        {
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
                    "Authorization, Content-Type, Idempotency-Key, X-FocusLab-Protocol, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id";
                context.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                context.Response.Headers["Vary"] = "Origin, Access-Control-Request-Private-Network";
                if (context.Request.Headers["Access-Control-Request-Private-Network"] == "true")
                    context.Response.Headers["Access-Control-Allow-Private-Network"] = "true";
            }
            if (HttpMethods.IsOptions(context.Request.Method))
            {
                context.Response.StatusCode = StatusCodes.Status204NoContent;
                return;
            }
            await next();
        });

        app.MapGet("/health", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            await WriteEnvelope(context, new HealthData(true, Protocol.Version, Protocol.HelperVersion, "win32", tokens.IsPaired));
        });

        app.MapGet("/wake", async (HttpContext context, TokenStore tokens) =>
        {
            // Wake is intentionally side-effect free over HTTP; opening the URI brings the process
            // to life and this response only confirms that it is listening.
            if (!await EnsureProtocol(context)) return;
            await WriteEnvelope(context, new HealthData(true, Protocol.Version, Protocol.HelperVersion, "win32", tokens.IsPaired));
        });

        app.MapGet("/exit", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            await WriteEnvelope(context, new { exiting = true });
            _ = Task.Run(async () =>
            {
                await Task.Delay(50);
                app.Lifetime.StopApplication();
            });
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
            var challenge = tokens.CreatePairing();
            Console.WriteLine($"FocusLab pairing request {challenge.PairingId}: confirm locally and enter code {challenge.Code} before it expires.");
            // The six-digit code is shown only by a local confirmation surface; never return it over HTTP.
            await WriteEnvelope(context, new PairRequestData(challenge.PairingId, challenge.ExpiresAt));
        });

        app.MapPost("/pair/complete", async (HttpContext context, TokenStore tokens) =>
        {
            if (!await EnsureProtocol(context)) return;
            PairCompleteBody? body;
            try { body = await ReadJsonOrEmpty<PairCompleteBody>(context); }
            catch (JsonException)
            {
                await WriteError(context, "helper_error", "Request body is not valid JSON", 400, false);
                return;
            }
            if (string.IsNullOrWhiteSpace(body?.PairingId) || string.IsNullOrWhiteSpace(body.Code))
            {
                await WriteError(context, "helper_error", "pairingId and code are required", 400, false);
                return;
            }
            if (!tokens.CompletePairing(body.PairingId, body.Code, out var token, out var expiresAt))
            {
                await WriteError(context, "unauthorized", "Pairing code is invalid or expired", 401, false);
                return;
            }
            await WriteEnvelope(context, new PairCompleteData(token, expiresAt));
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
            var operation = wallpaper.Control(body?.Action, body?.OperationId ??
                context.Request.Headers["X-FocusLab-Operation-Id"].FirstOrDefault());
            if (operation.State == "failed")
            {
                await WriteError(context, "invalid_state", operation.Error ?? "Control action failed", 409, false,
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
            var operation = wallpaper.Cancel(id);
            await WriteEnvelope(context, operation, operation.Id);
        });

        try
        {
            await app.RunAsync();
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
                await WriteError(context, wallpaper.ErrorCode(previous.Id) ?? "helper_error",
                    previous.Error ?? "Wallpaper operation failed", 400, false, previous.Id, previous.Id);
                return;
            }
            await WriteEnvelope(context, previous, previous.Id);
            return;
        }
        if (!await EnsureTopology(context, wallpaper)) return;
        OperationData operation;
        try { operation = wallpaper.CreateOperation(kind == "fallback" ? "fallback-frame" : kind); }
        catch (WallpaperService.OperationException ex)
        {
            await WriteError(context, ex.Code, ex.Message, ex.Code == "busy" ? 409 : 400, ex.Code == "busy");
            return;
        }
        wallpaper.RememberIdempotency(idempotency, operation.Id);
        var cancellation = context.RequestAborted;
        operation = kind switch
        {
            "static" => await wallpaper.ApplyStaticAsync(operation, body, context.Request, cancellation),
            "live" => await wallpaper.ApplyLiveAsync(operation, body, context.Request, cancellation),
            _ => await wallpaper.ApplyFallbackFrameAsync(operation, body, context.Request, cancellation)
        };
        if (operation.State == "failed")
        {
            var code = wallpaper.ErrorCode(operation.Id) ?? "helper_error";
            await WriteError(context, code, operation.Error ?? "Wallpaper operation failed", 400, false, operation.Id, operation.Id);
            return;
        }
        await WriteEnvelope(context, operation, operation.Id);
    }

    private static async Task<bool> Authorize(HttpContext context, TokenStore tokens)
    {
        if (!await EnsureProtocol(context)) return false;
        var expected = tokens.ReadToken();
        var supplied = Protocol.BearerToken(context.Request);
        if (expected is null || supplied is null ||
            !CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(expected),
                System.Text.Encoding.UTF8.GetBytes(supplied)))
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
