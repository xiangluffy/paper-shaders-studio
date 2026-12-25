using System.Diagnostics;
using System.Runtime.InteropServices;
using Forms = System.Windows.Forms;

namespace FocusLabHelper;

/// A single user-session tray and hidden top-level window remain alive while idle.
internal sealed class HelperTray : IDisposable
{
    private readonly WallpaperService _wallpaper;
    private readonly TokenStore _tokens;
    private readonly Action _exit;
    private readonly Thread _thread;
    private HostForm? _form;
    private Forms.NotifyIcon? _icon;
    private Forms.Timer? _timer;
    private Forms.ToolStripMenuItem? _summary;
    private Forms.ApplicationContext? _context;
    private readonly ManualResetEventSlim _ready = new(false);

    public HelperTray(WallpaperService wallpaper, TokenStore tokens, Action exit)
    {
        _wallpaper = wallpaper; _tokens = tokens; _exit = exit;
        _thread = new Thread(Run) { IsBackground = true, Name = "FocusLab Tray" };
        _thread.SetApartmentState(ApartmentState.STA); _thread.Start();
        if (!_ready.Wait(TimeSpan.FromSeconds(5))) throw new InvalidOperationException("The helper tray did not start.");
    }

    private void Run()
    {
        _form = new HostForm(() => _wallpaper.RebuildHosts());
        _ = _form.Handle;
        _context = new Forms.ApplicationContext();
        var menu = new Forms.ContextMenuStrip();
        _summary = new Forms.ToolStripMenuItem("FocusLab · idle") { Enabled = false }; menu.Items.Add(_summary);
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("暂停动态壁纸", null, (_, _) => ManualControl("pause"));
        menu.Items.Add("继续动态壁纸", null, (_, _) => ManualControl("resume"));
        menu.Items.Add("停止动态壁纸", null, (_, _) => ManualControl("stop"));
        menu.Items.Add("撤销全部配对", null, (_, _) => { _tokens.Revoke(); Refresh(); });
        menu.Items.Add("打开 FocusLab", null, (_, _) => Process.Start(new ProcessStartInfo("https://focuslab.cv") { UseShellExecute = true }));
        menu.Items.Add("退出小助手", null, (_, _) => _exit());
        _icon = new Forms.NotifyIcon { Icon = System.Drawing.SystemIcons.Application, Text = "FocusLab Helper", ContextMenuStrip = menu, Visible = true };
        _timer = new Forms.Timer { Interval = 2500 }; _timer.Tick += (_, _) => Refresh(); _timer.Start();
        _ready.Set(); Forms.Application.Run(_context);
        _timer.Dispose(); _icon.Visible = false; _icon.Dispose(); menu.Dispose(); _form.Dispose();
    }

    public void ShowPairing(string origin, Action<bool> decision)
    {
        _form?.BeginInvoke(new Action(() =>
        {
            var result = Forms.MessageBox.Show($"允许 {origin} 控制你的本机壁纸吗？\n\n仅在你刚刚从该网站发起配对时选择“是”。",
                "FocusLab 本机配对", Forms.MessageBoxButtons.YesNo, Forms.MessageBoxIcon.Question);
            decision(result == Forms.DialogResult.Yes);
        }));
    }

    private void ManualControl(string action)
    {
        // Execute native work off the tray thread so the status window stays responsive.
        _ = Task.Run(() => {
            var result = _wallpaper.Control(action, null, "all", Guid.NewGuid().ToString("N"));
            if (result.State == "failed") _form?.BeginInvoke(new Action(() => _icon?.ShowBalloonTip(4000, "FocusLab", "操作未完成，请查看网页中的小助手状态。", Forms.ToolTipIcon.Warning)));
        });
    }

    private void Refresh()
    {
        var state = _wallpaper.Status(_tokens).State;
        if (_summary is not null) _summary.Text = $"FocusLab · {state}";
        if (_icon is not null) _icon.Text = $"FocusLab Helper · {state}";
    }

    public void Dispose()
    {
        try { _form?.BeginInvoke(new Action(() => _context?.ExitThread())); } catch { }
        if (Thread.CurrentThread != _thread) _thread.Join(2000);
        _ready.Dispose();
    }

    private sealed class HostForm(Action rebuild) : Forms.Form
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint RegisterWindowMessage(string value);
        private readonly uint _taskbarCreated = RegisterWindowMessage("TaskbarCreated");
        protected override void WndProc(ref Forms.Message message)
        {
            if ((uint)message.Msg == _taskbarCreated) _ = Task.Run(rebuild);
            base.WndProc(ref message);
        }
        protected override void SetVisibleCore(bool value) => base.SetVisibleCore(false);
    }
}
