using System.Runtime.InteropServices;

namespace FocusLabHelper;

internal static class DesktopWallpaperService
{
    private static readonly Guid DesktopWallpaperClass = new("C2CF3110-460E-4FC1-B9D0-8A1C0C9CC4BD");

    [ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDesktopWallpaper
    {
        void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorId, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
        void GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorId, [MarshalAs(UnmanagedType.LPWStr)] out string wallpaper);
        void GetMonitorDevicePathAt(uint monitorIndex, [MarshalAs(UnmanagedType.LPWStr)] out string monitorId);
        void GetMonitorDevicePathCount(out uint count);
        void GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitorId, out Rect rect);
        void SetBackgroundColor(uint color);
        void GetBackgroundColor(out uint color);
        void SetPosition(uint position);
        void GetPosition(out uint position);
        void SetSlideshow(IntPtr items);
        void GetSlideshow(out IntPtr items);
        void SetSlideshowOptions(uint options, uint slideshowTick);
        void GetSlideshowOptions(out uint options, out uint slideshowTick);
        void AdvanceSlideshow([MarshalAs(UnmanagedType.LPWStr)] string monitorId, uint direction);
        void GetStatus(out uint state);
        void Enable(bool enable);
    }

    [StructLayout(LayoutKind.Sequential)] private struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    public static bool TrySet(string path, string? target, IReadOnlyList<DisplayService.DisplayMonitor> displays)
    {
        if (!OperatingSystem.IsWindows() || !File.Exists(path)) return false;
        object? instance = null;
        try
        {
            var type = Type.GetTypeFromCLSID(DesktopWallpaperClass, throwOnError: true)!;
            instance = Activator.CreateInstance(type);
            var desktop = (IDesktopWallpaper)instance!;
            desktop.GetMonitorDevicePathCount(out var count);
            if (count == 0 || displays.Count == 0) return false;
            var selected = SelectedIndices(desktop, target, displays, count);
            var applied = 0;
            foreach (var index in selected)
            {
                desktop.GetMonitorDevicePathAt(index, out var monitorId);
                desktop.SetWallpaper(monitorId, Path.GetFullPath(path));
                applied++;
            }
            return applied > 0;
        }
        catch { return false; }
        finally
        {
            if (instance is not null && Marshal.IsComObject(instance))
                Marshal.FinalReleaseComObject(instance);
        }
    }

    public static bool TrySetTargets(string path, IReadOnlyList<DisplayService.DisplayMonitor> targets)
    {
        // Pass frozen physical targets to COM; never resolve "all" again after upload.
        foreach (var target in targets)
            if (!TrySet(path, target.Info.Id, targets)) return false;
        return targets.Count > 0;
    }

    private static IEnumerable<uint> SelectedIndices(IDesktopWallpaper desktop, string? target,
        IReadOnlyList<DisplayService.DisplayMonitor> displays, uint count)
    {
        if (string.IsNullOrWhiteSpace(target) || target.Equals("all", StringComparison.OrdinalIgnoreCase))
            return displays.SelectMany(display => MatchRect(desktop, display, count)).Distinct();
        if (target.Equals("main", StringComparison.OrdinalIgnoreCase))
        {
            var main = displays.FirstOrDefault(x => x.Info.IsMain);
            return main is null ? Array.Empty<uint>() : MatchRect(desktop, main, count);
        }
        var match = displays.FirstOrDefault(x => x.Info.Id.Equals(target, StringComparison.OrdinalIgnoreCase));
        return match is null ? Array.Empty<uint>() : MatchRect(desktop, match, count);
    }

    private static IEnumerable<uint> MatchRect(IDesktopWallpaper desktop, DisplayService.DisplayMonitor target, uint count)
    {
        for (uint index = 0; index < count; index++)
        {
            desktop.GetMonitorDevicePathAt(index, out var monitorId);
            desktop.GetMonitorRECT(monitorId, out var rect);
            if (rect.Left == target.Left && rect.Top == target.Top &&
                rect.Right == target.Right && rect.Bottom == target.Bottom)
                return new[] { index };
        }
        return Array.Empty<uint>();
    }
}
