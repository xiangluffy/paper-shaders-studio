using Microsoft.Win32;

namespace FocusLabHelper;

internal static class WakeRegistration
{
    private const string Scheme = "focuslab-helper";

    public static void Register()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            var executable = Environment.ProcessPath ?? "FocusLabHelper.exe";
            var command = $"\"{executable.Replace("\"", "\\\"")}\" --wake \"%1\"";
            using var key = Registry.CurrentUser.CreateSubKey($"Software\\Classes\\{Scheme}");
            key?.SetValue(null, "URL:FocusLab Helper");
            key?.SetValue("URL Protocol", "");
            using var commandKey = key?.CreateSubKey("shell\\open\\command");
            commandKey?.SetValue(null, command);
        }
        catch
        {
            // Registration is best effort. Group policy may deny HKCU protocol registration.
        }
    }

    public static void Unregister()
    {
        if (!OperatingSystem.IsWindows()) return;
        try { Registry.CurrentUser.DeleteSubKeyTree($"Software\\Classes\\{Scheme}", throwOnMissingSubKey: false); }
        catch { }
    }

    public static async Task<bool> WakeExistingAsync(CancellationToken cancellationToken)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(500) };
            client.DefaultRequestHeaders.Add("X-FocusLab-Protocol", Protocol.Version);
            using var response = await client.GetAsync($"http://{Protocol.Host}:{Protocol.Port}/wake", cancellationToken);
            return response.IsSuccessStatusCode;
        }
        catch { return false; }
    }

    public static async Task<bool> ExitExistingAsync(CancellationToken cancellationToken)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(800) };
            client.DefaultRequestHeaders.Add("X-FocusLab-Protocol", Protocol.Version);
            using var response = await client.GetAsync($"http://{Protocol.Host}:{Protocol.Port}/exit", cancellationToken);
            return response.IsSuccessStatusCode;
        }
        catch { return false; }
    }
}
