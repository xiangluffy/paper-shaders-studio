using System.Runtime.InteropServices;

namespace FocusLabHelper;

/// Rebuildable desktop host seam for Win10 WorkerW and Win11 24H2+ Progman layouts.
/// The media operation owns the lifetime; no power or occlusion heuristics are used.
internal sealed class DynamicDesktopHost : IDisposable
{
    private const uint SpawningWorkerW = 0x052C;
    private const int WmTaskbarCreated = 0x8001;
    private IntPtr _host;
    private string? _mediaPath;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindow(string? className, string? windowName);
    [DllImport("user32.dll")] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string? className, string? windowName);
    [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] private static extern bool SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int command);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);

    public bool IsAttached => _host != IntPtr.Zero && IsWindow(_host);
    public string? MediaPath => _mediaPath;

    public bool Attach(string mediaPath)
    {
        _mediaPath = mediaPath;
        _host = ResolveHost();
        return IsAttached;
    }

    public void OnWindowMessage(int message)
    {
        if (message == WmTaskbarCreated && !IsAttached && _mediaPath is not null) Attach(_mediaPath);
    }

    private static IntPtr ResolveHost()
    {
        var progman = FindWindow("Progman", null);
        if (progman != IntPtr.Zero)
        {
            _ = SendMessageTimeout(progman, SpawningWorkerW, IntPtr.Zero, IntPtr.Zero, 0, 1000, out _);
            var worker = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "WorkerW", null);
            if (worker != IntPtr.Zero) return worker;
            // Win11 24H2–26H2 can keep SHELLDLL_DefView directly under Progman.
            if (FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) return progman;
        }
        return IntPtr.Zero;
    }

    public void Dispose()
    {
        _host = IntPtr.Zero;
        _mediaPath = null;
    }
}
