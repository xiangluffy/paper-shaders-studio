using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace FocusLabHelper;

internal sealed class DisplayService
{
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

    private delegate bool MonitorEnumProc(IntPtr monitor, IntPtr hdc, ref Rect clip, IntPtr data);

    [DllImport("user32.dll")]
    private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc callback, IntPtr data);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfoEx info);

    public IReadOnlyList<DisplayInfo> Enumerate()
    {
        var displays = new List<DisplayInfo>();
        if (!OperatingSystem.IsWindows()) return displays;
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr monitor, IntPtr hdc, ref Rect clip, IntPtr data) =>
        {
            var info = new MonitorInfoEx { CbSize = Marshal.SizeOf<MonitorInfoEx>() };
            if (!GetMonitorInfo(monitor, ref info)) return true;
            var width = Math.Max(0, info.RcMonitor.Right - info.RcMonitor.Left);
            var height = Math.Max(0, info.RcMonitor.Bottom - info.RcMonitor.Top);
            var id = info.SzDevice?.TrimEnd('\0') ?? $"display-{displays.Count + 1}";
            displays.Add(new DisplayInfo(
                id, id, width, height, 1.0, (info.DwFlags & MonitorInfofPrimary) != 0));
            return true;
        }, IntPtr.Zero);

        if (displays.Count == 0)
            displays.Add(new DisplayInfo("primary", "Primary display", 0, 0, 1.0, true));
        return displays.OrderBy(x => x.Id, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    public string TopologyRevision()
    {
        var canonical = string.Join("|", Enumerate().Select(x => $"{x.Id}:{x.Width}x{x.Height}:{x.Scale:0.###}:{x.IsMain}"));
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant()[..16];
    }

    public bool Exists(string? id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Equals("all", StringComparison.OrdinalIgnoreCase) ||
            id.Equals("main", StringComparison.OrdinalIgnoreCase)) return true;
        return Enumerate().Any(x => x.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
    }
}
