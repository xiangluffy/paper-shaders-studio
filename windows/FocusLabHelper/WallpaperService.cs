using System.Collections.Concurrent;
using System.Runtime.InteropServices;

namespace FocusLabHelper;

internal sealed class WallpaperService
{
    private readonly object _gate = new();
    private readonly DisplayService _displays;
    private readonly ConcurrentDictionary<string, OperationData> _operations = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _operationErrorCodes = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _idempotency = new(StringComparer.Ordinal);
    private readonly DynamicDesktopHost _desktopHost = new();
    private readonly string _mediaDirectory;
    private string _state = "idle";
    private long _stateRevision;
    private string? _activeOperation;
    private string? _displayId;
    private string? _mode;
    private string? _resolution;
    private string? _presetTitle;
    private string? _lastError;
    private DateTimeOffset _updatedAt = DateTimeOffset.UtcNow;

    private const uint SpiSetDeskWallpaper = 20;
    private const uint SpifUpdateIniFile = 0x01;
    private const uint SpifSendChange = 0x02;

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SystemParametersInfo(uint action, uint parameter, string? value, uint winIni);

    public WallpaperService(DisplayService displays)
    {
        _displays = displays;
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        _mediaDirectory = Path.Combine(localAppData, "FocusLabHelper", "media");
        Directory.CreateDirectory(_mediaDirectory);
    }

    public IReadOnlyCollection<OperationData> Operations => _operations.Values.ToArray();
    public string DisplayTopologyRevision => _displays.TopologyRevision();

    public StatusData Status(TokenStore tokens)
    {
        lock (_gate)
        {
            var displays = _displays.Enumerate().Select(d => d with
            {
                State = _state,
                Mode = _mode,
                Resolution = _resolution,
                PresetTitle = _presetTitle,
                LastError = _lastError
            }).ToArray();
            return new StatusData(Protocol.Version, Protocol.HelperVersion, "win32", tokens.IsPaired,
                _state, _stateRevision, _displays.TopologyRevision(), _updatedAt, displays, _activeOperation);
        }
    }

    public OperationData? GetOperation(string id) => _operations.TryGetValue(id, out var operation) ? operation : null;

    public OperationData? GetByIdempotency(string? key) =>
        !string.IsNullOrWhiteSpace(key) && _idempotency.TryGetValue(key, out var id) ? GetOperation(id) : null;

    public void RememberIdempotency(string? key, string operationId)
    {
        if (!string.IsNullOrWhiteSpace(key)) _idempotency[key] = operationId;
    }

    public string? ErrorCode(string operationId) =>
        _operationErrorCodes.TryGetValue(operationId, out var code) ? code : null;

    public OperationData CreateOperation(string kind)
    {
        lock (_gate)
        {
            if (_activeOperation is not null)
                throw new OperationException("busy", "Another wallpaper operation is in progress");
            var id = Protocol.NewOperationId();
            var now = DateTimeOffset.UtcNow;
            var operation = new OperationData(id, kind, "queued", now, now,
                DisplayTopologyRevision: _displays.TopologyRevision());
            _operations[id] = operation;
            _activeOperation = id;
            SetStateLocked("uploading");
            return operation;
        }
    }

    public async Task<OperationData> ApplyStaticAsync(OperationData operation, WallpaperBody body,
        HttpRequest request, CancellationToken cancellationToken)
    {
        try
        {
            ValidateTarget(body);
            var path = await SaveMediaAsync(body, request, "static", cancellationToken);
            UpdateOperation(operation.Id, "applying");
            if (!TrySetDesktopWallpaper(path))
                throw new InvalidOperationException("Windows rejected the wallpaper image");
            lock (_gate)
            {
                _displayId = body.DisplayId ?? body.Target;
                _mode = "static";
                _resolution = NormalizeResolution(body.Resolution);
                _presetTitle = body.PresetTitle;
                _lastError = null;
                SetStateLocked("idle");
            }
            return UpdateOperation(operation.Id, "completed");
        }
        catch (OperationException ex)
        {
            _operationErrorCodes[operation.Id] = ex.Code;
            lock (_gate) { _lastError = ex.Message; SetStateLocked("error"); }
            return UpdateOperation(operation.Id, "failed", ex.Message);
        }
        catch (Exception ex)
        {
            _operationErrorCodes[operation.Id] = "helper_error";
            lock (_gate) { _lastError = ex.Message; SetStateLocked("error"); }
            return UpdateOperation(operation.Id, "failed", ex.Message);
        }
        finally
        {
            lock (_gate) { if (_activeOperation == operation.Id) _activeOperation = null; }
        }
    }

    public async Task<OperationData> ApplyLiveAsync(OperationData operation, WallpaperBody body,
        HttpRequest request, CancellationToken cancellationToken)
    {
        try
        {
            ValidateTarget(body);
            var path = await SaveMediaAsync(body, request, "live", cancellationToken);
            UpdateOperation(operation.Id, "applying");
            if (!path.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase) &&
                !path.EndsWith(".m4v", StringComparison.OrdinalIgnoreCase))
                throw new OperationException("invalid_media", "Live wallpaper requires an MP4 video");

            // Attach the rebuildable WorkerW/Progman host seam before committing running state.
            // A future native media surface can be rebuilt after Explorer/TaskbarCreated without
            // changing the protocol state machine.
            _desktopHost.Attach(path);

            // Windows has no first-party video wallpaper API. We persist the media and maintain the
            // protocol state; a supplied fallback frame is applied as the desktop image.
            if (!string.IsNullOrWhiteSpace(body.FallbackFrameBase64))
            {
                var fallback = Path.Combine(_mediaDirectory, $"fallback-{Guid.NewGuid():N}.png");
                var fallbackValue = body.FallbackFrameBase64!;
                var fallbackMime = StripDataUri(ref fallbackValue) ?? "image/png";
                await WriteBase64Async(fallbackValue, fallback, 16 * 1024 * 1024, cancellationToken);
                ValidateMediaFile(fallback, "fallback", fallbackMime);
                TrySetDesktopWallpaper(fallback);
            }
            lock (_gate)
            {
                _displayId = body.DisplayId ?? body.Target;
                _mode = "live";
                _resolution = NormalizeResolution(body.Resolution);
                _presetTitle = body.PresetTitle;
                _lastError = null;
                SetStateLocked("running");
            }
            return UpdateOperation(operation.Id, "completed");
        }
        catch (OperationException ex)
        {
            _operationErrorCodes[operation.Id] = ex.Code;
            lock (_gate) { _lastError = ex.Message; SetStateLocked("error"); }
            return UpdateOperation(operation.Id, "failed", ex.Message);
        }
        catch (Exception ex)
        {
            _operationErrorCodes[operation.Id] = "helper_error";
            lock (_gate) { _lastError = ex.Message; SetStateLocked("error"); }
            return UpdateOperation(operation.Id, "failed", ex.Message);
        }
        finally
        {
            lock (_gate) { if (_activeOperation == operation.Id) _activeOperation = null; }
        }
    }

    public async Task<OperationData> ApplyFallbackFrameAsync(OperationData operation, WallpaperBody body,
        HttpRequest request, CancellationToken cancellationToken)
    {
        try
        {
            var path = await SaveMediaAsync(body with { ImageBase64 = body.FallbackFrameBase64 ?? body.ImageBase64 },
                request, "fallback", cancellationToken);
            UpdateOperation(operation.Id, "applying");
            if (!TrySetDesktopWallpaper(path)) throw new InvalidOperationException("Windows rejected the fallback frame");
            return UpdateOperation(operation.Id, "completed");
        }
        catch (Exception ex)
        {
            _operationErrorCodes[operation.Id] = ex is OperationException operationException ? operationException.Code : "helper_error";
            lock (_gate) { _lastError = ex.Message; SetStateLocked("error"); }
            return UpdateOperation(operation.Id, "failed", ex.Message);
        }
        finally
        {
            lock (_gate) { if (_activeOperation == operation.Id) _activeOperation = null; }
        }
    }

    public OperationData Control(string? action, string? operationId)
    {
        var id = operationId ?? Protocol.NewOperationId();
        var now = DateTimeOffset.UtcNow;
        try
        {
            var normalized = action?.Trim().ToLowerInvariant();
            lock (_gate)
            {
                switch (normalized)
                {
                    case "pause":
                        if (_state != "running") throw new OperationException("invalid_state", "Only a running wallpaper can be paused");
                        SetStateLocked("paused");
                        break;
                    case "resume":
                        if (_state != "paused") throw new OperationException("invalid_state", "Only a paused wallpaper can resume");
                        SetStateLocked("running");
                        break;
                    case "stop":
                        if (_state is not ("running" or "paused")) throw new OperationException("invalid_state", "No live wallpaper is running");
                        SetStateLocked("stopping");
                        SetStateLocked("idle");
                        _mode = null;
                        _desktopHost.Dispose();
                        break;
                    default: throw new OperationException("helper_error", "Control action must be pause, resume, or stop");
                }
            }
            var result = new OperationData(id, "control", "completed", now, DateTimeOffset.UtcNow,
                DisplayTopologyRevision: _displays.TopologyRevision());
            _operations[id] = result;
            return result;
        }
        catch (OperationException ex)
        {
            var result = new OperationData(id, "control", "failed", now, DateTimeOffset.UtcNow, ex.Message,
                _displays.TopologyRevision());
            _operations[id] = result;
            return result;
        }
    }

    public OperationData Cancel(string id)
    {
        var old = GetOperation(id);
        var result = old is null
            ? new OperationData(id, "unknown", "failed", DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, "Operation not found")
            : old with { State = old.State is "completed" or "failed" ? old.State : "cancelled", UpdatedAt = DateTimeOffset.UtcNow };
        _operations[id] = result;
        lock (_gate) { if (_activeOperation == id) { _activeOperation = null; SetStateLocked("idle"); } }
        return result;
    }

    private void ValidateTarget(WallpaperBody body)
    {
        var target = body.DisplayId ?? body.Target;
        if (!_displays.Exists(target)) throw new OperationException("display_not_found", "Display was not found");
        if (body.Resolution is not (null or "1080p" or "4k"))
            throw new OperationException("invalid_media", "Resolution must be 1080p or 4k");
    }

    private async Task<string> SaveMediaAsync(WallpaperBody body, HttpRequest request, string kind,
        CancellationToken cancellationToken)
    {
        var maxBytes = kind == "live" ? Protocol.LiveMaxBytes : 64 * 1024 * 1024;
        var extension = kind == "live" ? ".mp4" : ".png";
        var destination = Path.Combine(_mediaDirectory, $"{kind}-{DateTime.UtcNow:yyyyMMddHHmmssfff}-{Guid.NewGuid():N}{extension}");

        if (request.HasFormContentType)
        {
            var form = await request.ReadFormAsync(cancellationToken);
            var file = form.Files.FirstOrDefault();
            if (file is not null)
            {
                if (file.Length > maxBytes) throw new OperationException("payload_too_large", "Media exceeds the size limit");
                await using var stream = File.Create(destination);
                await file.CopyToAsync(stream, cancellationToken);
                ValidateMediaFile(destination, kind, file.ContentType);
                return EnsureMediaExtension(destination, kind);
            }
        }

        var base64 = kind == "live"
            ? (body.VideoBase64 ?? body.MediaBase64)
            : (body.ImageBase64 ?? body.MediaBase64 ?? body.FallbackFrameBase64);
        if (!string.IsNullOrWhiteSpace(base64))
        {
            var declaredMime = StripDataUri(ref base64);
            await WriteBase64Async(base64, destination, maxBytes, cancellationToken);
            ValidateMediaFile(destination, kind, declaredMime);
            return destination;
        }

        var source = kind == "live" ? body.VideoPath : body.ImagePath;
        if (!string.IsNullOrWhiteSpace(source))
        {
            if (!Path.IsPathFullyQualified(source) || !File.Exists(source))
                throw new OperationException("invalid_media", "Media path is not readable");
            await using var input = File.OpenRead(source);
            if (input.Length > maxBytes) throw new OperationException("payload_too_large", "Media exceeds the size limit");
            await using var output = File.Create(destination);
            await input.CopyToAsync(output, cancellationToken);
            ValidateMediaFile(destination, kind, MimeFromExtension(Path.GetExtension(source)));
            return EnsureMediaExtension(destination, kind, Path.GetExtension(source));
        }

        // For raw image/video uploads, use content length and copy without buffering the entire body.
        if (request.ContentLength is null or > 0)
        {
            if (request.ContentType?.Contains("json", StringComparison.OrdinalIgnoreCase) == true)
                throw new OperationException("invalid_media", "A media file or base64 payload is required");
            if (request.ContentLength is { } contentLength && contentLength > maxBytes)
                throw new OperationException("payload_too_large", "Media exceeds the size limit");
            var rawMime = request.ContentType?.Split(';', 2)[0].Trim().ToLowerInvariant();
            ValidateMime(kind, rawMime);
            await using var output = File.Create(destination);
            await request.Body.CopyToAsync(output, cancellationToken);
            if (new FileInfo(destination).Length > maxBytes)
                throw new OperationException("payload_too_large", "Media exceeds the size limit");
            ValidateMediaFile(destination, kind, rawMime);
            return destination;
        }
        throw new OperationException("invalid_media", "A media file or base64 payload is required");
    }

    private static async Task WriteBase64Async(string value, string destination, long maxBytes,
        CancellationToken cancellationToken)
    {
        byte[] bytes;
        try { bytes = Convert.FromBase64String(value); }
        catch (FormatException) { throw new OperationException("invalid_media", "Media is not valid base64"); }
        if (bytes.LongLength > maxBytes) throw new OperationException("payload_too_large", "Media exceeds the size limit");
        await File.WriteAllBytesAsync(destination, bytes, cancellationToken);
    }

    private static string? StripDataUri(ref string value)
    {
        var comma = value.IndexOf(',');
        if (comma < 0) return null;
        var prefix = value[..comma];
        value = value[(comma + 1)..];
        return prefix.StartsWith("data:", StringComparison.OrdinalIgnoreCase)
            ? prefix[5..].Split(';', 2)[0].Trim().ToLowerInvariant()
            : null;
    }

    private static string? MimeFromExtension(string extension) => extension.ToLowerInvariant() switch
    {
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".bmp" => "image/bmp",
        ".mp4" or ".m4v" => "video/mp4",
        _ => null
    };

    private static void ValidateMime(string kind, string? mime)
    {
        if (kind == "live")
        {
            if (mime is not ("video/mp4" or "video/x-m4v"))
                throw new OperationException("invalid_media", "Live uploads must use video/mp4 MIME");
            return;
        }
        if (mime is not ("image/png" or "image/jpeg" or "image/bmp"))
            throw new OperationException("invalid_media", "Image uploads must use image/png, image/jpeg, or image/bmp MIME");
    }

    private static void ValidateMediaFile(string path, string kind, string? mime)
    {
        ValidateMime(kind, mime);
        var header = new byte[16];
        using (var input = File.OpenRead(path))
        {
            var read = input.Read(header, 0, header.Length);
            if (kind == "live")
            {
                if (read < 8 || header[4] != (byte)'f' || header[5] != (byte)'t' ||
                    header[6] != (byte)'y' || header[7] != (byte)'p')
                    throw new OperationException("invalid_media", "Live upload is not an MP4 file");
            }
            else
            {
                var png = read >= 8 && header[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a });
                var jpg = read >= 3 && header[0] == 0xff && header[1] == 0xd8 && header[2] == 0xff;
                var bmp = read >= 2 && header[0] == (byte)'B' && header[1] == (byte)'M';
                if (!png && !jpg && !bmp) throw new OperationException("invalid_media", "Image upload has an invalid file signature");
            }
        }
    }

    private static string EnsureMediaExtension(string path, string kind, string? originalExtension = null)
    {
        var extension = originalExtension?.ToLowerInvariant();
        if (kind == "live" && extension is not (null or ".mp4" or ".m4v"))
            throw new OperationException("invalid_media", "Live wallpaper requires an MP4 video");
        if (kind is "static" or "fallback" && extension is not (null or ".png" or ".jpg" or ".jpeg" or ".bmp"))
            throw new OperationException("invalid_media", "Wallpaper image must be PNG, JPEG, or BMP");
        return path;
    }

    private static string NormalizeResolution(string? resolution) => resolution?.ToLowerInvariant() switch
    {
        "1080p" => "1080p",
        "4k" => "4k",
        _ => "4k"
    };

    private static bool TrySetDesktopWallpaper(string path)
    {
        if (!OperatingSystem.IsWindows()) return false;
        var fullPath = Path.GetFullPath(path);
        if (!File.Exists(fullPath)) return false;
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey("Control Panel\\Desktop", writable: true);
            key?.SetValue("WallpaperStyle", "10");
            key?.SetValue("TileWallpaper", "0");
            return SystemParametersInfo(SpiSetDeskWallpaper, 0, fullPath, SpifUpdateIniFile | SpifSendChange);
        }
        catch { return false; }
    }

    private OperationData UpdateOperation(string id, string state, string? error = null)
    {
        var current = _operations.TryGetValue(id, out var existing) ? existing :
            new OperationData(id, "wallpaper", "queued", DateTimeOffset.UtcNow, DateTimeOffset.UtcNow);
        var updated = current with { State = state, Error = error, UpdatedAt = DateTimeOffset.UtcNow };
        _operations[id] = updated;
        return updated;
    }

    private void SetStateLocked(string state)
    {
        _state = state;
        _stateRevision++;
        _updatedAt = DateTimeOffset.UtcNow;
    }

    internal sealed class OperationException(string code, string message) : Exception(message)
    {
        public string Code { get; } = code;
    }
}
