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
            if (tokenStore.GetPairingStatus(pair.PairingId, "http://localhost:4173", out _, out _).Status != "pending") return 12;
            if (!tokenStore.ApprovePairing(pair.PairingId, "http://localhost:4173", true)) return 13;
            if (tokenStore.GetPairingStatus(pair.PairingId, "http://localhost:4173", out var token, out _).Status != "approved" || string.IsNullOrWhiteSpace(token)) return 14;
            if (tokenStore.GetPairingStatus(pair.PairingId, "http://localhost:4173", out var repeated, out _).Status != "approved" || repeated is not null) return 15;
            if (!tokenStore.Authenticate(token, "http://localhost:4173") || tokenStore.Authenticate(token, "http://localhost:4174")) return 16;
            if (!new TokenStore(Path.Combine(directory, "pairing")).Authenticate(token, null)) return 16;
            tokenStore.Revoke();
            if (new TokenStore(Path.Combine(directory, "pairing")).Authenticate(token, null)) return 17;
            var denied = tokenStore.CreatePairing("http://localhost:4173");
            if (!tokenStore.ApprovePairing(denied.PairingId, "http://localhost:4173", false) ||
                tokenStore.GetPairingStatus(denied.PairingId, "http://localhost:4173", out _, out _).Status != "denied") return 18;
            var cancelled = tokenStore.CreatePairing("http://localhost:4173");
            if (!tokenStore.CancelPairing(cancelled.PairingId, "http://localhost:4173") ||
                tokenStore.GetPairingStatus(cancelled.PairingId, "http://localhost:4173", out _, out _).Status != "denied") return 19;
            using var input = new MemoryStream(new byte[17]); using var output = new MemoryStream();
            try { WallpaperService.CopyWithLimitAsync(input, output, 16, CancellationToken.None).GetAwaiter().GetResult(); return 18; }
            catch (WallpaperService.OperationException ex) when (ex.Code == "payload_too_large") { }
            var png = Path.Combine(directory, "valid.png");
            using (var bitmap = new System.Drawing.Bitmap(1920, 1080)) bitmap.Save(png, System.Drawing.Imaging.ImageFormat.Png);
            WallpaperService.ValidateMediaFile(png, "static", "1080p");
            try { WallpaperService.ValidateMediaFile(png, "live", "1080p"); return 19; }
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
            var retentionDirectory = Path.Combine(directory, "retention");
            Directory.CreateDirectory(retentionDirectory);
            var activeA = CreateMediaFixture(retentionDirectory, 1, "png");
            var activeB = CreateMediaFixture(retentionDirectory, 2, "mp4");
            var staticFallback = CreateMediaFixture(retentionDirectory, 3, "png");
            var staged = CreateMediaFixture(retentionDirectory, 4, "mp4");
            var systemReferenced = CreateMediaFixture(retentionDirectory, 5, "png");
            var inactive = Enumerable.Range(6, 6).Select(index => CreateMediaFixture(retentionDirectory, index, index % 2 == 0 ? "png" : "mp4")).ToArray();
            var newestInactive = inactive.OrderByDescending(File.GetLastWriteTimeUtc).Take(2).ToArray();
            var foreign = Path.Combine(retentionDirectory, "other-app-media.png"); File.WriteAllBytes(foreign, new byte[] { 1 });
            var symlink = Path.Combine(retentionDirectory, Guid.NewGuid().ToString("N") + ".png");
            try { File.CreateSymbolicLink(symlink, foreign); } catch { Console.WriteLine("Symlink creation unavailable: reparse guard remains covered by source review."); symlink = string.Empty; }
            var retention = new MediaRetention(retentionDirectory);
            var removed = retention.Prune(new[] { activeA, activeB, staticFallback, staged },
                () => new DesktopReferenceSnapshot(new[] { systemReferenced }, false));
            if (removed != 4 || !File.Exists(activeA) || !File.Exists(activeB) || !File.Exists(staticFallback) ||
                !File.Exists(staged) || !File.Exists(systemReferenced) || !File.Exists(foreign) ||
                (symlink.Length > 0 && !File.Exists(symlink))) return 25;
            if (newestInactive.Any(path => !File.Exists(path))) return 26;
            var uncertain = retention.Prune(Array.Empty<string>(), () => new DesktopReferenceSnapshot(Array.Empty<string>(), true));
            if (uncertain != 0 || inactive.Any(path => File.Exists(path) && !newestInactive.Contains(path))) return 27;
            var switched = retention.Prune(new[] { activeB, staticFallback },
                () => new DesktopReferenceSnapshot(new[] { activeB }, false));
            if (switched != 3 || !File.Exists(activeB) || !File.Exists(staticFallback) ||
                !File.Exists(activeA) || !File.Exists(staged) || File.Exists(systemReferenced) || newestInactive.Any(File.Exists)) return 28;
            var replacement = CreateMediaFixture(retentionDirectory, 0, "png");
            var replacement2 = CreateMediaFixture(retentionDirectory, -1, "mp4");
            retention.Prune(new[] { activeB, staticFallback }, () => new DesktopReferenceSnapshot(new[] { staticFallback }, false));
            if (File.Exists(activeA) || File.Exists(staged) || !File.Exists(replacement) || !File.Exists(replacement2) ||
                !File.Exists(activeB) || !File.Exists(staticFallback)) return 29;
        }
        finally { Directory.Delete(directory, true); }
        Console.WriteLine("FocusLab self-test passed: protocol, wake, one-click pairing, one-time token, origin/restart/revoke, raw media, stream limit, cancel/busy, topology, control idempotency, media retention.");
        return 0;
    }

    private static string CreateMediaFixture(string directory, int order, string extension)
    {
        var path = Path.Combine(directory, Guid.NewGuid().ToString("N") + "." + extension);
        File.WriteAllBytes(path, new byte[] { 1, 2, 3 });
        File.SetLastWriteTimeUtc(path, DateTime.UtcNow.AddMinutes(-order));
        return path;
    }
}
