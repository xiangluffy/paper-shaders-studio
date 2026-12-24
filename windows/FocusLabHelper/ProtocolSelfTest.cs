using Microsoft.AspNetCore.Http;
using System.Text.Json;

namespace FocusLabHelper;

internal static class ProtocolSelfTest
{
    public static int Run()
    {
        var request = new DefaultHttpContext().Request;
        request.Host = new HostString("127.0.0.1", Protocol.Port);
        if (!Protocol.IsValidHost(request)) return 1;
        request.Headers["X-FocusLab-Protocol"] = "1.7";
        if (!Protocol.IsValidProtocol(request)) return 2;
        request.Headers["X-FocusLab-Protocol"] = "2.0";
        if (Protocol.IsValidProtocol(request)) return 3;
        request.Headers.Remove("X-FocusLab-Protocol");
        if (!Protocol.IsValidProtocol(request)) return 4;
        if (!Protocol.IsAllowedOrigin("https://focuslab.cv")) return 5;
        if (!Protocol.IsAllowedOrigin("http://localhost:5173")) return 6;
        if (Protocol.IsAllowedOrigin("http://localhost")) return 7;
        if (Protocol.IsAllowedOrigin("https://localhost:5173")) return 8;
        request.Host = new HostString("localhost", Protocol.Port);
        if (Protocol.IsValidHost(request)) return 9;
        var status = new StatusData(Protocol.Version, Protocol.HelperVersion, "win32", false, "idle", 0,
            "topology", DateTimeOffset.UtcNow, Array.Empty<DisplayInfo>(), null);
        if (!JsonSerializer.Serialize(status, JsonDefaults.Options).Contains("\"activeOperation\":null", StringComparison.Ordinal)) return 10;
        if (!WakeRegistration.IsPureWake("focuslab-helper://wake") || WakeRegistration.IsPureWake("focuslab-helper://wake?cmd=stop") ||
            WakeRegistration.IsPureWake("focuslab-helper://wake/extra") || WakeRegistration.IsPureWake("focuslab-helper://wake#token")) return 11;
        var directory = Path.Combine(Path.GetTempPath(), "focuslab-selftest-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var tokenStore = new TokenStore(Path.Combine(directory, "pairing"));
            var pair = tokenStore.CreatePairing("http://localhost:4173");
            if (!tokenStore.CompletePairing(pair.PairingId, pair.Code, "http://localhost:4173", out var token, out _)) return 12;
            if (!tokenStore.Authenticate(token, "http://localhost:4173") || tokenStore.Authenticate(token, "http://localhost:4174")) return 13;
            if (!new TokenStore(Path.Combine(directory, "pairing")).Authenticate(token, null)) return 14;
            tokenStore.Revoke();
            if (new TokenStore(Path.Combine(directory, "pairing")).Authenticate(token, null)) return 15;
            using var input = new MemoryStream(new byte[17]); using var output = new MemoryStream();
            try { WallpaperService.CopyWithLimitAsync(input, output, 16, CancellationToken.None).GetAwaiter().GetResult(); return 16; }
            catch (WallpaperService.OperationException ex) when (ex.Code == "payload_too_large") { }
            var png = Path.Combine(directory, "valid.png");
            using (var bitmap = new System.Drawing.Bitmap(1920, 1080)) bitmap.Save(png, System.Drawing.Imaging.ImageFormat.Png);
            WallpaperService.ValidateMediaFile(png, "static", "1080p");
            try { WallpaperService.ValidateMediaFile(png, "live", "1080p"); return 17; }
            catch (WallpaperService.OperationException ex) when (ex.Code == "invalid_media") { }
            var monitor = new DisplayService.DisplayMonitor(new DisplayInfo("fixture-a", "Fixture", 1920, 1080, 1, true), 0, 0, 1920, 1080);
            IReadOnlyList<DisplayService.DisplayMonitor> topology = new[] { monitor };
            var displays = new DisplayService(() => topology);
            using var wallpaper = new WallpaperService(displays, Path.Combine(directory, "media"));
            var operation = wallpaper.CreateOperation("static", "fixture-a");
            if (wallpaper.Cancel(operation.Id).State != "cancelled") return 18;
            try { wallpaper.CreateOperation("live"); return 19; }
            catch (WallpaperService.OperationException ex) when (ex.Code == "busy") { }
            var context = new DefaultHttpContext(); context.Request.ContentType = "image/png";
            context.Request.Body = new MemoryStream(File.ReadAllBytes(png));
            var result = wallpaper.ApplyStaticAsync(operation, new(Target: "fixture-a", Resolution: "1080p"), context.Request,
                wallpaper.TokenFor(operation.Id)).GetAwaiter().GetResult();
            if (result.State != "cancelled" || Directory.GetFiles(Path.Combine(directory, "media")).Length != 0) return 20;
            operation = wallpaper.CreateOperation("static", "fixture-a");
            topology = new[] { monitor with { Info = monitor.Info with { Scale = 1.5 } } };
            context.Request.Body = new MemoryStream(File.ReadAllBytes(png));
            result = wallpaper.ApplyStaticAsync(operation, new(Target: "fixture-a", Resolution: "1080p"), context.Request,
                wallpaper.TokenFor(operation.Id)).GetAwaiter().GetResult();
            if (result.State != "failed" || result.Error?.Code != "display_topology_changed") return 21;
            var stop = wallpaper.Control("stop", null, "fixture-a", "stop-once");
            if (stop.State != "completed" || wallpaper.Control("stop", null, "fixture-a", "stop-once").Id != stop.Id) return 22;
            if (wallpaper.Control("pause", null, "fixture-a", "pause-idle").Error?.Code != "invalid_state") return 23;
            if (wallpaper.Cancel(stop.Id).State != "completed") return 24;
        }
        finally { Directory.Delete(directory, true); }
        Console.WriteLine("FocusLab self-test passed: protocol, wake, DPAPI origin/restart/revoke, raw media, stream limit, cancel/busy, topology, control idempotency.");
        return 0;
    }
}
