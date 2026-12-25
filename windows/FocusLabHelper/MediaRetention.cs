using System.Text.RegularExpressions;

namespace FocusLabHelper;

/// Prunes only UUID-named final media owned by this helper. Unknown names, reparse
/// points, and uncertain desktop references are retained conservatively.
internal sealed class MediaRetention
{
    private static readonly Regex OwnedFinalName = new(
        "^[0-9a-fA-F]{32}\\.(?:png|mp4)$", RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private readonly string _directory;

    public MediaRetention(string directory)
    {
        _directory = Path.GetFullPath(directory);
        Directory.CreateDirectory(_directory);
    }

    public int Prune(IEnumerable<string> protectedPaths, Func<DesktopReferenceSnapshot>? desktopReferences = null)
    {
        try { if ((File.GetAttributes(_directory) & FileAttributes.ReparsePoint) != 0) return 0; }
        catch { return 0; }
        var protectedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var path in protectedPaths ?? Array.Empty<string>()) AddProtected(protectedSet, path);
        if (desktopReferences is not null)
        {
            var snapshot = desktopReferences();
            if (snapshot.Uncertain) return 0;
            foreach (var path in snapshot.Paths) AddProtected(protectedSet, path);
        }

        FileInfo[] candidates;
        try
        {
            candidates = Directory.EnumerateFiles(_directory, "*", SearchOption.TopDirectoryOnly)
                .Where(path => OwnedFinalName.IsMatch(Path.GetFileName(path)))
                .Select(path => new FileInfo(path))
                .Where(info => IsRegularNonReparse(info))
                .ToArray();
        }
        catch { return 0; }

        var inactive = candidates
            .Where(info => !protectedSet.Contains(Path.GetFullPath(info.FullName)))
            .OrderByDescending(info => info.LastWriteTimeUtc)
            .ThenByDescending(info => info.Name, StringComparer.Ordinal)
            .Skip(2)
            .ToArray();
        var removed = 0;
        foreach (var file in inactive)
        {
            try { file.Delete(); removed++; } catch { }
        }
        return removed;
    }

    private void AddProtected(HashSet<string> protectedSet, string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return;
        try
        {
            var full = Path.GetFullPath(path);
            if (IsInsideDirectory(full)) protectedSet.Add(full);
        }
        catch { }
    }

    private bool IsInsideDirectory(string path)
    {
        var root = _directory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        return path.StartsWith(root, StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsRegularNonReparse(FileInfo file)
    {
        try
        {
            return (file.Attributes & FileAttributes.ReparsePoint) == 0 &&
                (file.Attributes & FileAttributes.Directory) == 0 &&
                string.IsNullOrEmpty(file.LinkTarget);
        }
        catch { return false; }
    }
}

internal sealed record DesktopReferenceSnapshot(IReadOnlyCollection<string> Paths, bool Uncertain);
