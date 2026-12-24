using System.Security.Cryptography;
using System.Text.Json.Serialization;

namespace FocusLabHelper;

internal static class Protocol
{
    public const string Name = "FocusLab Helper Protocol";
    public const string Version = "1.0";
    public const string HelperVersion = "1.0.0";
    public const string Host = "127.0.0.1";
    public const int Port = 47321;
    public const long LiveMaxBytes = 262_144_000;
    public const int PairCodeDigits = 6;
    public static readonly TimeSpan PairCodeTtl = TimeSpan.FromSeconds(120);
    public static readonly string[] AllowedOrigins =
    ["https://focuslab.cv", "https://www.focuslab.cv"];
    public static readonly HashSet<string> States =
        ["idle", "uploading", "applying", "running", "paused", "stopping", "error"];
    public static readonly HashSet<string> OperationStates =
        ["queued", "uploading", "applying", "completed", "failed", "cancelled"];

    public static string NewRequestId() => Guid.NewGuid().ToString("N");
    public static string NewOperationId() => "op_" + Guid.NewGuid().ToString("N");

    public static bool IsAllowedOrigin(string? origin)
    {
        if (string.IsNullOrWhiteSpace(origin)) return true;
        if (AllowedOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase)) return true;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri)) return false;
        var authority = origin[(origin.IndexOf("://", StringComparison.Ordinal) + 3)..];
        if (authority.Contains('/')) authority = authority[..authority.IndexOf('/')];
        var explicitPort = authority.LastIndexOf(':') > authority.LastIndexOf(']');
        if (uri.Scheme != "http" || !explicitPort || uri.Port is < 1 or > 65535 ||
            !string.IsNullOrEmpty(uri.UserInfo) || uri.AbsolutePath != "/" ||
            !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment)) return false;
        if (origin.EndsWith('/') || origin.Contains('@')) return false;
        return uri.Host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
            uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase);
    }

    public static bool IsValidProtocol(HttpRequest request)
    {
        var value = request.Headers["X-FocusLab-Protocol"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(value)) return true;
        var majorText = value.Split('.', 2)[0];
        return int.TryParse(majorText, out var major) && major == 1;
    }

    public static bool IsValidHost(HttpRequest request)
    {
        var host = request.Host.Host;
        if (string.IsNullOrWhiteSpace(host)) return false;
        return host.Equals(Host, StringComparison.OrdinalIgnoreCase) && request.Host.Port == Port;
    }

    public static string? BearerToken(HttpRequest request)
    {
        var value = request.Headers["Authorization"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(value) || !value.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return null;
        var token = value["Bearer ".Length..].Trim();
        return token.Length == 0 ? null : token;
    }
}

internal sealed record HelperError(string Code, string Message, bool Retryable, string? RequestId = null);

internal sealed record HelperEnvelope<T>(
    bool Ok,
    string RequestId,
    T? Data = default,
    string? OperationId = null,
    HelperError? Error = null);

internal sealed record DisplayInfo(
    string Id,
    string Name,
    int Width,
    int Height,
    double Scale,
    bool IsMain,
    string? State = null,
    string? Mode = null,
    string? Resolution = null,
    string? PresetTitle = null,
    string? LastError = null);

internal sealed record HealthData(bool Ok, string Protocol, string Version, string Platform, bool Paired);

internal sealed record StatusData(
    string Protocol,
    string Version,
    string Platform,
    bool Paired,
    string State,
    long StateRevision,
    string DisplayTopologyRevision,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<DisplayInfo> Displays,
    string? ActiveOperation);

internal sealed record PairRequestData(string PairingId, DateTimeOffset ExpiresAt);
internal sealed record PairCompleteData(string Token, DateTimeOffset ExpiresAt);
internal sealed record OperationData(
    string Id,
    string Kind,
    string State,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    HelperError? Error = null,
    string? DisplayTopologyRevision = null);

internal sealed record PairRequestBody(string? ClientName = null);
internal sealed record PairCompleteBody(string? PairingId = null, string? Code = null);
internal sealed record WallpaperBody(
    string? DisplayId = null,
    string? Target = null,
    string? Resolution = null,
    string? PresetTitle = null,
    string? ImageBase64 = null,
    string? VideoBase64 = null,
    string? MediaBase64 = null,
    string? ImagePath = null,
    string? VideoPath = null,
    string? FallbackFrameBase64 = null,
    string? IdempotencyKey = null);

internal sealed record ControlBody(string? Action = null, string? OperationId = null, string? Target = null);

internal static class JsonDefaults
{
    public static readonly System.Text.Json.JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase,
        DictionaryKeyPolicy = System.Text.Json.JsonNamingPolicy.CamelCase,
        // Contract requires activeOperation to be present as an explicit null when idle.
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        WriteIndented = false
    };
}
