using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace FocusLabHelper;

internal sealed class DisplayService
{
    private readonly Func<IReadOnlyList<DisplayMonitor>>? _fixture;
    public DisplayService() { }
    internal DisplayService(Func<IReadOnlyList<DisplayMonitor>> fixture) { _fixture = fixture; }
    private const uint MonitorInfofPrimary = 1;

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MonitorInfoEx
    {
        public int CbSize;
        public Rect RcMonitor;
        public Rect RcWork;
        public uint DwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string SzDevice;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DisplayDevice
    {
        public int Cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
        public uint StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceId;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
    }

    internal sealed record DisplayMonitor(DisplayInfo Info, int Left, int Top, int Right, int Bottom);

    private delegate bool MonitorEnumProc(IntPtr monitor, IntPtr hdc, ref Rect clip, IntPtr data);

    [DllImport("user32.dll")]
    private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc callback, IntPtr data);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfoEx info);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplayDevices(string? deviceName, uint deviceNumber, ref DisplayDevice displayDevice, uint flags);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiAwarenessContext);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr monitor, int dpiType, out uint dpiX, out uint dpiY);

    private static readonly IntPtr PerMonitorV2 = new(-4);
    private const int EffectiveDpi = 0;

    public static void ConfigureDpiAwareness()
    {
        if (!OperatingSystem.IsWindows()) return;
        try { _ = SetProcessDpiAwarenessContext(PerMonitorV2); } catch { }
    }

    public IReadOnlyList<DisplayInfo> Enumerate()
    {
        return EnumerateMonitors().Select(x => x.Info).ToArray();
    }

    public IReadOnlyList<DisplayMonitor> EnumerateMonitors()
    {
        if (_fixture is not null) return _fixture();
        var displays = new List<DisplayMonitor>();
        if (!OperatingSystem.IsWindows()) return displays;
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr monitor, IntPtr hdc, ref Rect clip, IntPtr data) =>
        {
            var info = new MonitorInfoEx { CbSize = Marshal.SizeOf<MonitorInfoEx>() };
            if (!GetMonitorInfo(monitor, ref info)) return true;
            var width = Math.Max(0, info.RcMonitor.Right - info.RcMonitor.Left);
            var height = Math.Max(0, info.RcMonitor.Bottom - info.RcMonitor.Top);
            if (width <= 0 || height <= 0) return true;
            var gdiName = info.SzDevice?.TrimEnd('\0') ?? "";
            var adapter = new DisplayDevice { Cb = Marshal.SizeOf<DisplayDevice>() };
            for (uint index = 0; ; index++)
            {
                var candidate = new DisplayDevice { Cb = Marshal.SizeOf<DisplayDevice>() };
                if (!EnumDisplayDevices(null, index, ref candidate, 0)) break;
                if (candidate.DeviceName == gdiName) { adapter = candidate; break; }
            }
            if (IsVirtualAdapter(adapter)) return true;
            var monitorDevice = new DisplayDevice { Cb = Marshal.SizeOf<DisplayDevice>() };
            var hasMonitor = EnumDisplayDevices(gdiName, 0, ref monitorDevice, 1);
            if (hasMonitor && IsVirtualAdapter(monitorDevice)) return true;
            var id = hasMonitor && !string.IsNullOrWhiteSpace(monitorDevice.DeviceId) ? monitorDevice.DeviceId.TrimEnd('\0') : gdiName;
            var scale = 1.0;
            try
            {
                if (GetDpiForMonitor(monitor, EffectiveDpi, out var dpiX, out _) == 0 && dpiX > 0)
                    scale = dpiX / 96.0;
            }
            catch { }
            var display = new DisplayInfo(id, monitorDevice.DeviceString?.TrimEnd('\0') is { Length: > 0 } name ? name : gdiName,
                width, height, scale, (info.DwFlags & MonitorInfofPrimary) != 0);
            displays.Add(new DisplayMonitor(display, info.RcMonitor.Left, info.RcMonitor.Top,
                info.RcMonitor.Right, info.RcMonitor.Bottom));
            return true;
        }, IntPtr.Zero);

        return displays.OrderBy(x => x.Info.Id, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    private static bool IsVirtualAdapter(DisplayDevice adapter)
    {
        var identity = $"{adapter.DeviceString} {adapter.DeviceId} {adapter.DeviceKey}";
        return identity.Contains("MuMu", StringComparison.OrdinalIgnoreCase) ||
            identity.Contains("GameViewer", StringComparison.OrdinalIgnoreCase);
    }

    public string TopologyRevision()
    {
        var canonical = string.Join("|", EnumerateMonitors().Select(x => $"{x.Info.Id}:{x.Left},{x.Top},{x.Right},{x.Bottom}:{x.Info.Scale:0.###}:{x.Info.IsMain}"));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant()[..16];
    }

    public bool Exists(string? id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Equals("all", StringComparison.OrdinalIgnoreCase) ||
            id.Equals("main", StringComparison.OrdinalIgnoreCase)) return true;
        return Enumerate().Any(x => x.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
    }
}
