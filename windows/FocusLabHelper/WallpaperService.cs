using System.Collections.Concurrent;

namespace FocusLabHelper;

internal sealed class WallpaperService : IDisposable
{
    private readonly object _gate = new();
    private readonly DisplayService _displays;
    private readonly ConcurrentDictionary<string, OperationData> _operations = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _operationErrorCodes = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, CancellationTokenSource> _operationCancellation = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _idempotency = new(StringComparer.Ordinal);
    private readonly Dictionary<string, DisplayService.DisplayMonitor[]> _targets = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Assignment> _assignments = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, string> _stagedPaths = new(StringComparer.Ordinal);
    private readonly MediaRetention _retention;
    private readonly string _mediaDirectory;
    private string? _activeOperation;
    private long _stateRevision;
    private DateTimeOffset _updatedAt = DateTimeOffset.UtcNow;
    private sealed record Assignment(string State, string Mode, string Resolution, string? Title,
        string Path, string? LiveOperation = null, string? StaticPath = null, DynamicDesktopHost? Host = null,
        string? Error = null);

    public WallpaperService(DisplayService displays) : this(displays, null) { }
    internal WallpaperService(DisplayService displays, string? directory)
    {
        _displays = displays;
        _mediaDirectory = directory ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FocusLabHelper", "media");
        Directory.CreateDirectory(_mediaDirectory);
        _retention = new MediaRetention(_mediaDirectory);
        foreach (var stale in Directory.EnumerateFiles(_mediaDirectory, "*.part")) TryDelete(stale);
    }

    public string DisplayTopologyRevision => _displays.TopologyRevision();
    public OperationData? GetOperation(string id) => _operations.TryGetValue(id, out var value) ? value : null;
    public OperationData? GetByIdempotency(string? key) => !string.IsNullOrWhiteSpace(key) && _idempotency.TryGetValue(key, out var id) ? GetOperation(id) : null;
    public void RememberIdempotency(string? key, string id) { if (!string.IsNullOrWhiteSpace(key)) _idempotency[key] = id; }
    public string? ErrorCode(string id) => _operationErrorCodes.TryGetValue(id, out var code) ? code : null;
    public CancellationToken TokenFor(string id) => _operationCancellation.TryGetValue(id, out var source) ? source.Token : CancellationToken.None;

    private string AggregateState() => _activeOperation is not null ? (GetOperation(_activeOperation)?.State is { } phase && phase is "uploading" or "queued" ? "uploading" : GetOperation(_activeOperation)?.State == "cancelled" ? "stopping" : "applying") :
        _assignments.Values.Any(a => a.State == "running") ? "running" : _assignments.Values.Any(a => a.State == "paused") ? "paused" : "idle";
    private void Changed() { _stateRevision++; _updatedAt = DateTimeOffset.UtcNow; }

    public StatusData Status(TokenStore tokens)
    {
        lock (_gate)
        {
            var current = _displays.Enumerate();
            var removedDisplay = false;
            foreach (var id in _assignments.Keys.Except(current.Select(d => d.Id), StringComparer.OrdinalIgnoreCase).ToArray())
            {
                _assignments[id].Host?.Dispose(); _assignments.Remove(id); Changed(); removedDisplay = true;
            }
            if (removedDisplay) PruneMediaLocked();
            var displays = current.Select(d => _assignments.TryGetValue(d.Id, out var a)
                ? d with { State = a.State, Mode = a.Mode, Resolution = a.Resolution, PresetTitle = a.Title, LastError = a.Error }
                : d with { State = "idle" }).ToArray();
            return new(Protocol.Version, Protocol.HelperVersion, "win32", tokens.IsPaired, AggregateState(), _stateRevision,
                DisplayTopologyRevision, _updatedAt, displays, _activeOperation);
        }
    }

    private DisplayService.DisplayMonitor[] ResolveTargets(string? target)
    {
        var displays = _displays.EnumerateMonitors();
        var selected = displays.Where(d => string.IsNullOrEmpty(target) || target == "all" ||
            (target == "main" ? d.Info.IsMain : d.Info.Id.Equals(target, StringComparison.OrdinalIgnoreCase))).ToArray();
        if (selected.Length == 0) throw new OperationException("display_not_found", "The selected display is no longer present");
        return selected;
    }

    public OperationData CreateOperation(string kind, string? target = null)
    {
        lock (_gate)
        {
            if (_activeOperation is not null) throw new OperationException("busy", "Another wallpaper operation is still active");
            var selected = ResolveTargets(target);
            var operation = new OperationData(Protocol.NewOperationId(), kind, "uploading", DateTimeOffset.UtcNow, DateTimeOffset.UtcNow,
                DisplayTopologyRevision: DisplayTopologyRevision);
            _targets[operation.Id] = selected; _operations[operation.Id] = operation;
            _operationCancellation[operation.Id] = new(); _activeOperation = operation.Id; Changed();
            return operation;
        }
    }

    private DisplayService.DisplayMonitor[] CheckReady(OperationData operation, CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        if (GetOperation(operation.Id)?.State == "cancelled") throw new OperationCanceledException(cancellation);
        if (operation.DisplayTopologyRevision != DisplayTopologyRevision)
            throw new OperationException("display_topology_changed", "Display topology changed; refresh and retry");
        return _targets[operation.Id];
    }

    public void ValidateFallbackParent(string? id, string? target = null)
    {
        lock (_gate)
        {
            if (id is null || GetOperation(id) is not { Kind: "live", State: "completed" } ||
                ResolveTargets(target).Any(d => !_assignments.TryGetValue(d.Info.Id, out var a) || a.LiveOperation != id || a.Host is null))
                throw new OperationException("invalid_state", "The fallback must match the current live operation on every selected display");
        }
    }

    public Task<OperationData> ApplyStaticAsync(OperationData op, WallpaperBody body, HttpRequest request, CancellationToken token) => ApplyAsync(op, body, request, "static", token);
    public Task<OperationData> ApplyLiveAsync(OperationData op, WallpaperBody body, HttpRequest request, CancellationToken token) => ApplyAsync(op, body, request, "live", token);
    public Task<OperationData> ApplyFallbackFrameAsync(OperationData op, WallpaperBody body, HttpRequest request, CancellationToken token) => ApplyAsync(op, body, request, "fallback", token);

    public async Task<OperationData> UploadAndQueueAsync(OperationData operation, WallpaperBody body, HttpRequest request, string kind, CancellationToken uploadCancellation)
    {
        string path;
        try { path = await SaveMediaAsync(body, request, kind, uploadCancellation, operation.Id); }
        catch (Exception ex)
        {
            lock (_gate)
            {
                _operationErrorCodes[operation.Id] = ex is OperationException error ? error.Code : "helper_error";
                var result = UpdateOperation(operation.Id, ex is OperationCanceledException ? "cancelled" : "failed", ex.Message);
                if (_activeOperation == operation.Id) _activeOperation = null;
                _targets.Remove(operation.Id);
                _stagedPaths.Remove(operation.Id); PruneMediaLocked();
                if (_operationCancellation.TryRemove(operation.Id, out var source)) source.Dispose();
                return result;
            }
        }
        lock (_gate) _stagedPaths[operation.Id] = path;
        var context = new DefaultHttpContext();
        context.Request.Headers["X-FocusLab-Operation-Id"] = request.Headers["X-FocusLab-Operation-Id"];
        var operationToken = TokenFor(operation.Id);
        _ = Task.Run(() => ApplyAsync(operation, body, context.Request, kind, operationToken, path));
        return GetOperation(operation.Id)!;
    }

    private async Task<OperationData> ApplyAsync(OperationData operation, WallpaperBody body, HttpRequest request, string kind, CancellationToken cancellation, string? preparedPath = null)
    {
        string? path = preparedPath;
        var committed = false;
        var mayBeSystemReferenced = false;
        var staged = new Dictionary<string, DynamicDesktopHost>(StringComparer.OrdinalIgnoreCase);
        try
        {
            if (body.Resolution is not (null or "1080p" or "4k")) throw new OperationException("invalid_media", "Resolution must be 1080p or 4k");
            path = preparedPath ?? await SaveMediaAsync(body, request, kind, cancellation, operation.Id);
            lock (_gate) _stagedPaths[operation.Id] = path;
            DisplayService.DisplayMonitor[] targets;
            lock (_gate) { targets = CheckReady(operation, cancellation); UpdateOperation(operation.Id, "applying"); }
            if (kind == "live")
            {
                foreach (var display in targets)
                {
                    cancellation.ThrowIfCancellationRequested();
                    var host = new DynamicDesktopHost(); staged[display.Info.Id] = host;
                    host.PlaybackFailed += () => _ = Task.Run(() => {
                        lock (_gate)
                        {
                            if (_assignments.TryGetValue(display.Info.Id, out var current) && current.LiveOperation == operation.Id)
                            { current.Host?.Dispose(); _assignments[display.Info.Id] = current with { Host = null, State = "error", Error = "The native video decoder failed" }; Changed(); }
                        }
                    });
                    if (!host.Attach(path, display, NormalizeResolution(body.Resolution)))
                        throw new OperationException("invalid_media", "The native player could not open and mount this MP4");
                }
            }
            // Cancellation and native commit share one lock. A completed commit wins a late cancel;
            // an accepted cancellation always prevents subsequent desktop changes.
            lock (_gate)
            {
                targets = CheckReady(operation, cancellation);
                if (kind == "fallback") ValidateFallbackParent(request.Headers["X-FocusLab-Operation-Id"].FirstOrDefault(), body.DisplayId ?? body.Target);
                if (kind == "live" && staged.Values.Any(host => !host.Reveal()))
                    throw new OperationException("helper_error", "A staged desktop window could not be revealed");
                if (kind != "live")
                {
                    mayBeSystemReferenced = true;
                    if (!DesktopWallpaperService.TrySetTargets(path, targets))
                        throw new OperationException("helper_error", "Windows rejected a selected display wallpaper; the validated image is retained for recovery");
                }
                foreach (var display in targets)
                {
                    _assignments.TryGetValue(display.Info.Id, out var old);
                    if (kind == "fallback") { _assignments[display.Info.Id] = old! with { StaticPath = path }; continue; }
                    var next = new Assignment(kind == "live" ? "running" : "idle", kind, NormalizeResolution(body.Resolution), body.PresetTitle,
                        path, kind == "live" ? operation.Id : null, kind == "live" ? old?.StaticPath ?? (old?.Mode == "static" ? old.Path : null) : path,
                        kind == "live" ? staged[display.Info.Id] : null);
                    _assignments[display.Info.Id] = next; old?.Host?.Dispose();
                }
                committed = true; staged.Clear(); Changed();
                _stagedPaths.Remove(operation.Id); PruneMediaLocked();
                return UpdateOperation(operation.Id, "completed");
            }
        }
        catch (OperationCanceledException) { lock (_gate) { return UpdateOperation(operation.Id, "cancelled"); } }
        catch (Exception ex)
        {
            lock (_gate)
            {
                if (GetOperation(operation.Id)?.State == "cancelled") return UpdateOperation(operation.Id, "cancelled");
                _operationErrorCodes[operation.Id] = ex is OperationException failure ? failure.Code : "helper_error";
                return UpdateOperation(operation.Id, "failed", ex.Message);
            }
        }
        finally
        {
            foreach (var host in staged.Values) host.Dispose();
            if (!committed && !mayBeSystemReferenced && path is not null) TryDelete(path);
            lock (_gate)
            {
                if (_activeOperation == operation.Id) _activeOperation = null;
                _targets.Remove(operation.Id); Changed();
                _stagedPaths.Remove(operation.Id); PruneMediaLocked();
                if (_operationCancellation.TryRemove(operation.Id, out var source)) source.Dispose();
            }
        }
    }

    public OperationData Cancel(string id)
    {
        lock (_gate)
        {
            var operation = GetOperation(id) ?? throw new OperationException("invalid_state", "Operation not found");
            if (operation.State is "completed" or "failed" or "cancelled") return operation;
            if (_operationCancellation.TryGetValue(id, out var source)) source.Cancel();
            Changed(); return UpdateOperation(id, "cancelled");
        }
    }

    public OperationData Control(string? action, string? operationId, string? target, string? idempotencyKey)
    {
        lock (_gate)
        {
            if (GetByIdempotency(idempotencyKey) is { } previous) return previous;
            var operation = new OperationData(Protocol.NewOperationId(), "control", "completed", DateTimeOffset.UtcNow, DateTimeOffset.UtcNow);
            try
            {
                if (_activeOperation is not null) throw new OperationException("busy", "A wallpaper operation is still active");
                var selected = ResolveTargets(target);
                if (action is not ("pause" or "resume" or "stop")) throw new OperationException("invalid_state", "Unknown control action");
                if (action != "stop" && selected.Any(d => !_assignments.TryGetValue(d.Info.Id, out var a) || a.Host is null))
                    throw new OperationException("invalid_state", "The selected display has no live wallpaper");
                foreach (var display in selected)
                {
                    if (!_assignments.TryGetValue(display.Info.Id, out var a) || a.Host is null) continue;
                    if (action == "stop")
                    {
                        a.Host.Dispose();
                        _assignments[display.Info.Id] = a with { Host = null, State = "idle", Mode = "static", Path = a.StaticPath ?? a.Path, LiveOperation = null };
                    }
                    else
                    {
                        var next = action == "pause" ? "paused" : "running";
                        if (a.State != next && !(action == "pause" ? a.Host.Pause() : a.Host.Resume()))
                            throw new OperationException("helper_error", "The native player rejected the manual control");
                        _assignments[display.Info.Id] = a with { State = next };
                    }
                }
                Changed();
                PruneMediaLocked();
            }
            catch (OperationException ex) { operation = operation with { State = "failed", Error = new(ex.Code, ex.Message, ex.Code == "busy") }; }
            _operations[operation.Id] = operation; RememberIdempotency(idempotencyKey, operation.Id); return operation;
        }
    }

    public void RebuildHosts()
    {
        lock (_gate)
        {
            var displays = _displays.EnumerateMonitors();
            foreach (var pair in _assignments.ToArray())
            {
                if (pair.Value.Host is not { } host) continue;
                var monitor = displays.FirstOrDefault(d => d.Info.Id == pair.Key);
                var ok = monitor is not null && host.Attach(pair.Value.Path, monitor, pair.Value.Resolution);
                if (ok) ok = host.Reveal();
                if (ok && pair.Value.State == "paused") ok = host.Pause();
                if (!ok) { host.Dispose(); _assignments[pair.Key] = pair.Value with { Host = null, State = "error", Error = "Desktop host reconstruction failed" }; }
            }
            Changed();
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            foreach (var source in _operationCancellation.Values) source.Cancel();
            foreach (var assignment in _assignments.Values) assignment.Host?.Dispose();
            _assignments.Clear();
            PruneMediaLocked();
            _stagedPaths.Clear();
        }
    }

    private async Task<string> SaveMediaAsync(WallpaperBody body, HttpRequest request, string kind, CancellationToken cancellation, string operationId)
    {
        var destination = Path.Combine(_mediaDirectory, Guid.NewGuid().ToString("N") + (kind == "live" ? ".mp4" : ".png"));
        var temporary = destination + ".part";
        lock (_gate) _stagedPaths[operationId] = destination;
        try
        {
            var limit = kind == "live" ? Protocol.LiveMaxBytes : 64 * 1024 * 1024;
            var mime = request.ContentType?.Split(';')[0].Trim().ToLowerInvariant();
            if (mime != (kind == "live" ? "video/mp4" : "image/png"))
                throw new OperationException("invalid_media", "Raw PNG or MP4 with its exact MIME is required");
            if (request.ContentLength is { } length && length > limit) throw new OperationException("payload_too_large", "Media exceeds the size limit");
            await using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 128 * 1024, true))
                await CopyWithLimitAsync(request.Body, output, limit, cancellation);
            // The exclusive writer is closed before the validator opens the file.
            ValidateMediaFile(temporary, kind, body.Resolution);
            cancellation.ThrowIfCancellationRequested(); File.Move(temporary, destination); return destination;
        }
        catch { TryDelete(temporary); TryDelete(destination); throw; }
    }

    internal static async Task CopyWithLimitAsync(Stream input, Stream output, long limit, CancellationToken cancellation)
    {
        var buffer = new byte[128 * 1024]; long count = 0;
        while (true)
        {
            var read = await input.ReadAsync(buffer.AsMemory(), cancellation);
            if (read == 0) return;
            count += read;
            if (count > limit) throw new OperationException("payload_too_large", "Media exceeds the size limit");
            await output.WriteAsync(buffer.AsMemory(0, read), cancellation);
        }
    }

    internal static void ValidateMediaFile(string path, string kind, string? resolution)
    {
        using var stream = File.OpenRead(path);
        Span<byte> header = stackalloc byte[12];
        var read = stream.Read(header);
        if (kind == "live")
        {
            if (read < 12 || !header.Slice(4, 4).SequenceEqual("ftyp"u8)) throw new OperationException("invalid_media", "Invalid MP4 signature");
            // Full decode, dimensions and playable duration are checked by the native player before commit.
            return;
        }
        if (read < 8 || !header[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }))
            throw new OperationException("invalid_media", "Invalid PNG signature");
        stream.Position = 0;
        using var image = System.Drawing.Image.FromStream(stream, false, true);
        if (!((image.Width == 1920 && image.Height == 1080) || (image.Width == 3840 && image.Height == 2160)))
            throw new OperationException("invalid_media", "PNG must be 1920×1080 or 3840×2160");
        if (resolution is not null && (resolution == "1080p" ? image.Width != 1920 : image.Width != 3840))
            throw new OperationException("invalid_media", "PNG dimensions do not match the requested resolution");
    }

    private static void TryDelete(string path) { try { File.Delete(path); } catch { } }
    private void PruneMediaLocked()
    {
        var protectedPaths = _assignments.Values.SelectMany(a => new[] { a.Path, a.StaticPath })
            .Concat(_stagedPaths.Values).Where(path => !string.IsNullOrWhiteSpace(path)).Select(path => path!);
        _retention.Prune(protectedPaths, DesktopWallpaperService.ReadReferencedPaths);
    }
    private static string NormalizeResolution(string? resolution) => resolution == "1080p" ? "1080p" : "4k";
    private OperationData UpdateOperation(string id, string state, string? error = null)
    {
        var old = _operations[id];
        if (old.State is "completed" or "failed" or "cancelled") return old;
        var next = old with { State = state, UpdatedAt = DateTimeOffset.UtcNow, Error = error is null ? null :
            new HelperError(ErrorCode(id) ?? "helper_error", error, false) };
        _operations[id] = next; Changed(); return next;
    }

    internal sealed class OperationException(string code, string message) : Exception(message)
    {
        public string Code { get; } = code;
    }
}
