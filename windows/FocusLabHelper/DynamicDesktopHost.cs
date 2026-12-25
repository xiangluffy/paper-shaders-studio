using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace FocusLabHelper;

/// Native WPF MediaElement surface parented into WorkerW. The helper only reports a
/// successful live operation after MediaOpened has fired, and tears the surface down
/// with its dispatcher so no player or window handles survive a cancellation/stop.
internal sealed class DynamicDesktopHost : IDisposable
{
    private const uint SpawningWorkerW = 0x052C;
    private const int SwShow = 5;
    private const int GwlStyle = -16;
    private const int GwlExStyle = -20;
    private const long WsChild = 0x40000000L;
    private const long WsVisible = 0x10000000L;
    private const long WsExTransparent = 0x20L;
    private const long WsExNoActivate = 0x08000000L;
    private const uint SwpNoActivate = 0x0010;
    private const uint SwpShowWindow = 0x0040;

    private IntPtr _host;
    private IntPtr _windowHandle;
    private Thread? _thread;
    private Dispatcher? _dispatcher;
    private Window? _window;
    private MediaElement? _media;
    private string? _mediaPath;
    private DisplayService.DisplayMonitor? _monitor;
    private bool _disposed;
    private bool _manuallyPaused;
    public event Action? PlaybackFailed;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindow(string? className, string? windowName);
    [DllImport("user32.dll")] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string? className, string? windowName);
    [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetParent(IntPtr child, IntPtr parent);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr child);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int command);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int index, IntPtr value);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hWnd, out Rect rect);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out Rect rect);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint RegisterWindowMessage(string message);

    [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }

    public bool IsAttached => _windowHandle != IntPtr.Zero && IsWindow(_windowHandle) && _media is not null;
    public string? MediaPath => _mediaPath;

    public bool Attach(string mediaPath, DisplayService.DisplayMonitor? monitor = null, string resolution = "4k")
    {
        Dispose();
        if (!OperatingSystem.IsWindows() || !File.Exists(mediaPath)) return false;
        _mediaPath = mediaPath;
        _monitor = monitor;
        _host = ResolveHost();
        if (_host == IntPtr.Zero) { Dispose(); return false; }

        using var ready = new ManualResetEventSlim(false);
        using var opened = new ManualResetEventSlim(false);
        using var failed = new ManualResetEventSlim(false);
        Exception? startupError = null;
        _thread = new Thread(() =>
        {
            try
            {
                _dispatcher = Dispatcher.CurrentDispatcher;
                _media = new MediaElement
                {
                    LoadedBehavior = MediaState.Manual,
                    UnloadedBehavior = MediaState.Manual,
                    Stretch = Stretch.UniformToFill,
                    IsMuted = true,
                    Volume = 0,
                    Source = new Uri(mediaPath, UriKind.Absolute)
                };
                _media.MediaOpened += (_, _) =>
                {
                    var expectedWidth = resolution == "1080p" ? 1920 : 3840;
                    var expectedHeight = resolution == "1080p" ? 1080 : 2160;
                    try {
                        if (_media.NaturalVideoWidth != expectedWidth || _media.NaturalVideoHeight != expectedHeight ||
                            !_media.NaturalDuration.HasTimeSpan || _media.NaturalDuration.TimeSpan <= TimeSpan.Zero) failed.Set();
                        opened.Set();
                    } catch (ObjectDisposedException) { }
                };
                _media.MediaFailed += (_, _) => { try { failed.Set(); opened.Set(); } catch (ObjectDisposedException) { } PlaybackFailed?.Invoke(); };
                _media.MediaEnded += (_, _) =>
                {
                    if (_media is not null)
                    {
                        _media.Position = TimeSpan.Zero;
                        if (!_manuallyPaused) _media.Play();
                    }
                };
                _window = new Window
                {
                    WindowStyle = WindowStyle.None,
                    ResizeMode = ResizeMode.NoResize,
                    ShowInTaskbar = false,
                    ShowActivated = false,
                    AllowsTransparency = false,
                    Background = System.Windows.Media.Brushes.Black,
                    Content = _media
                };
                _window.SourceInitialized += (_, _) =>
                {
                    var hwnd = new WindowInteropHelper(_window).Handle;
                    _ = SetParent(hwnd, _host);
                    if (!IsWindow(hwnd) || GetParent(hwnd) != _host)
                        throw new InvalidOperationException("Could not parent the media window");
                    SetWindowLongPtr(hwnd, GwlStyle, new IntPtr(GetWindowLongPtr(hwnd, GwlStyle).ToInt64() | WsChild | WsVisible));
                    SetWindowLongPtr(hwnd, GwlExStyle, new IntPtr(GetWindowLongPtr(hwnd, GwlExStyle).ToInt64() | WsExTransparent | WsExNoActivate));
                    ResizeToHost(hwnd);
                    _windowHandle = hwnd;
                    ShowWindow(hwnd, 0);
                    try { ready.Set(); } catch (ObjectDisposedException) { }
                };
                _window.SizeChanged += (_, _) =>
                {
                    if (_windowHandle != IntPtr.Zero) ResizeToHost(_windowHandle);
                };
                _window.Show();
                ShowWindow(_windowHandle, 0);
                _media.Play();
                Dispatcher.Run();
            }
            catch (Exception error)
            {
                startupError = error;
                try { ready.Set(); opened.Set(); } catch (ObjectDisposedException) { }
            }
        }) { IsBackground = true, Name = "FocusLab Media Surface" };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
        if (!ready.Wait(TimeSpan.FromSeconds(5)) || startupError is not null || !IsAttached ||
            !opened.Wait(TimeSpan.FromSeconds(5)) || failed.IsSet)
        {
            Dispose();
            return false;
        }
        return IsAttached;
    }

    public bool Pause() => DispatchMedia(media => { _manuallyPaused = true; media.Pause(); });
    public bool Resume() => DispatchMedia(media => { _manuallyPaused = false; media.Play(); });
    public bool Stop() => DispatchMedia(media => media.Stop());
    public bool Reveal()
    {
        if (!IsAttached) return false;
        ResizeToHost(_windowHandle); ShowWindow(_windowHandle, SwShow); return true;
    }

    private bool DispatchMedia(Action<MediaElement> action)
    {
        if (!IsAttached || _dispatcher is null || _media is null) return false;
        using var completed = new ManualResetEventSlim(false);
        var succeeded = false;
        try
        {
            _dispatcher.BeginInvoke(new Action(() =>
            {
                try { if (_media is not null) { action(_media); succeeded = true; } }
                catch { succeeded = false; }
                finally { completed.Set(); }
            }));
            return completed.Wait(TimeSpan.FromSeconds(1)) && succeeded;
        }
        catch { return false; }
    }

    private void InstallTaskbarHook(IntPtr hwnd)
    {
        var source = HwndSource.FromHwnd(hwnd);
        if (source is null) return;
        var taskbarCreated = RegisterWindowMessage("TaskbarCreated");
        source.AddHook((IntPtr hookHwnd, int message, IntPtr wParam, IntPtr lParam, ref bool handled) =>
        {
            if ((uint)message == taskbarCreated && !IsAttached)
            {
                var path = _mediaPath;
                if (path is not null) _ = Task.Run(() => Attach(path, _monitor));
                handled = true;
            }
            return IntPtr.Zero;
        });
    }

    private void ResizeToHost(IntPtr hwnd)
    {
        if (_monitor is not null && GetWindowRect(_host, out var hostRect))
        {
            SetWindowPos(hwnd, new IntPtr(1), _monitor.Left - hostRect.Left, _monitor.Top - hostRect.Top,
                _monitor.Right - _monitor.Left, _monitor.Bottom - _monitor.Top, SwpNoActivate);
            return;
        }
        if (!GetClientRect(_host, out var rect)) return;
        SetWindowPos(hwnd, new IntPtr(1), rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, SwpNoActivate);
    }

    private static IntPtr ResolveHost()
    {
        var progman = FindWindow("Progman", null);
        if (progman == IntPtr.Zero) return IntPtr.Zero;
        _ = SendMessageTimeout(progman, SpawningWorkerW, IntPtr.Zero, IntPtr.Zero, 0, 1000, out _);
        if (FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) return progman;
        var cursor = IntPtr.Zero;
        while ((cursor = FindWindowEx(IntPtr.Zero, cursor, "WorkerW", null)) != IntPtr.Zero)
            if (FindWindowEx(cursor, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                return FindWindowEx(IntPtr.Zero, cursor, "WorkerW", null);
        return IntPtr.Zero;
    }

    public void Dispose()
    {
        if (_disposed && _thread is null) return;
        _disposed = true;
        try
        {
            if (_dispatcher is not null && !_dispatcher.HasShutdownStarted)
                _dispatcher.BeginInvoke(new Action(() =>
                {
                    _window?.Close();
                    _dispatcher.BeginInvokeShutdown(DispatcherPriority.Normal);
                }));
            if (_thread is { IsAlive: true } && !ReferenceEquals(Thread.CurrentThread, _thread)) _thread.Join(1500);
        }
        catch { }
        finally
        {
            _window = null;
            _media = null;
            _dispatcher = null;
            _thread = null;
            _windowHandle = IntPtr.Zero;
            _host = IntPtr.Zero;
            _mediaPath = null;
            _monitor = null;
            _disposed = false;
        }
    }
}
