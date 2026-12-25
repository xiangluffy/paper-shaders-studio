using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace FocusLabHelper;

// Runs the actual Kestrel/auth/route/serialization paths with isolated DPAPI storage;
// deliberately rejects media before native desktop APIs, so CI never claims Explorer coverage.
internal static class HttpSelfTest
{
    internal static async Task Run(TokenStore tokens)
    {
        const string origin = "http://127.0.0.1:4173";
        using var client = new HttpClient { BaseAddress = new Uri("http://127.0.0.1:47321"), Timeout = TimeSpan.FromSeconds(10) };
        async Task<HttpResponseMessage> Send(string path, HttpMethod? method = null, string? bearer = null, string? requestOrigin = origin,
            string? host = null, string? version = "1.0", byte[]? bytes = null, string? mime = null, bool pna = false)
        {
            var request = new HttpRequestMessage(method ?? HttpMethod.Get, path);
            if (requestOrigin is not null) request.Headers.Add("Origin", requestOrigin);
            if (version is not null) request.Headers.Add("X-FocusLab-Protocol", version);
            if (host is not null) request.Headers.Host = host;
            if (bearer is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
            if (pna) { request.Headers.Add("Access-Control-Request-Private-Network", "true"); request.Headers.Add("Access-Control-Request-Method", "POST"); }
            if (bytes is not null) { request.Content = new ByteArrayContent(bytes); request.Content.Headers.ContentType = new MediaTypeHeaderValue(mime!); }
            return await client.SendAsync(request);
        }
        static void Check(bool value, string test) { if (!value) throw new InvalidOperationException("HTTP self-test failed: " + test); }
        Check((await Send("/health", version: null)).StatusCode == HttpStatusCode.OK, "optional protocol");
        Check((await Send("/health", version: "2.0")).StatusCode == HttpStatusCode.UpgradeRequired, "version 426");
        Check((await Send("/health", requestOrigin: "null")).StatusCode == HttpStatusCode.Forbidden, "null origin");
        Check((await Send("/health", host: "localhost:47321")).StatusCode == HttpStatusCode.BadRequest, "exact host");
        Check((await Send("/status")).StatusCode == HttpStatusCode.Unauthorized, "missing token");
        Check((await Send("/status", bearer: "invalid")).StatusCode == HttpStatusCode.Unauthorized, "wrong token");
        Check((await Send("/exit")).StatusCode == HttpStatusCode.NotFound, "no unauthenticated exit");
        Check((await Send("/health")).IsSuccessStatusCode, "exit had no side effect");
        using var preflight = await Send("/wallpaper/live", HttpMethod.Options, pna: true);
        Check(preflight.StatusCode == HttpStatusCode.NoContent && preflight.Headers.GetValues("Access-Control-Allow-Private-Network").Single() == "true" &&
            preflight.Headers.GetValues("Access-Control-Allow-Headers").Single().Contains("X-FocusLab-Target"), "CORS/PNA");
        var challenge = tokens.CreatePairing(origin);
        Check((await Send($"/pair/status/{challenge.PairingId}")).IsSuccessStatusCode, "pair pending route");
        Check(tokens.ApprovePairing(challenge.PairingId, origin, true), "one-click approval");
        var pairStatus = await Send($"/pair/status/{challenge.PairingId}");
        var pairJson = JsonDocument.Parse(await pairStatus.Content.ReadAsStringAsync()).RootElement.GetProperty("data");
        Check(pairStatus.IsSuccessStatusCode && pairJson.GetProperty("status").GetString() == "approved", "pair approved route");
        Check(pairJson.TryGetProperty("token", out var tokenJson), "pair token present once");
        var token = tokenJson.GetString()!;
        var repeatedPair = await Send($"/pair/status/{challenge.PairingId}");
        var repeatedData = JsonDocument.Parse(await repeatedPair.Content.ReadAsStringAsync()).RootElement.GetProperty("data");
        Check(!repeatedData.TryGetProperty("token", out var repeatedToken) || repeatedToken.ValueKind is JsonValueKind.Null, "pair token one-time");
        using var status = await Send("/status", bearer: token);
        var data = JsonDocument.Parse(await status.Content.ReadAsStringAsync()).RootElement.GetProperty("data");
        Check(status.IsSuccessStatusCode && data.GetProperty("activeOperation").ValueKind == JsonValueKind.Null, "actual status JSON");
        Check((await Send("/status", bearer: token, requestOrigin: "http://127.0.0.1:4174")).StatusCode == HttpStatusCode.Unauthorized, "origin-bound token");
        Check((await Send("/wallpaper/static?target=fixture", HttpMethod.Post, token, bytes: new byte[] { 1, 2, 3 }, mime: "image/png")).StatusCode == HttpStatusCode.BadRequest, "invalid raw PNG");
        Check((await Send("/wallpaper/live?target=fixture", HttpMethod.Post, token, bytes: new byte[] { 1, 2, 3 }, mime: "video/mp4")).StatusCode == HttpStatusCode.BadRequest, "invalid raw MP4");
        tokens.Revoke();
        Check((await Send("/status", bearer: token)).StatusCode == HttpStatusCode.Unauthorized, "revocation");
        Console.WriteLine("Actual HTTP service tests passed: host/origin, protocol, one-click pairing, one-time token, authentication, no exit, PNA, JSON, raw files, revocation.");
    }
}
