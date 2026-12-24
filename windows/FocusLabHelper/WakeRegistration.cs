using Microsoft.Win32;

namespace FocusLabHelper;

internal static class WakeRegistration
{
    private const string Scheme = "focuslab-helper";

    internal static bool IsPureWake(string value) => Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.Scheme == Scheme && uri.Host == "wake" && string.IsNullOrEmpty(uri.UserInfo) &&
        uri.Port == -1 && string.IsNullOrEmpty(uri.AbsolutePath) && string.IsNullOrEmpty(uri.Query) && string.IsNullOrEmpty(uri.Fragment);

    public static void Register()
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            var executable = Environment.ProcessPath ?? "FocusLabHelper.exe";
            var command = $"\"{executable.Replace("\"", "\\\"")}\" --wake \"%1\"";
            using var existing = Registry.CurrentUser.OpenSubKey($"Software\\Classes\\{Scheme}\\shell\\open\\command");
            if (existing?.GetValue(null) is string previous && previous != command)
            {
                Console.Error.WriteLine("FocusLab wake scheme belongs to another installation; unregister that installation first."); return;
            }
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
        try
        {
            using var command = Registry.CurrentUser.OpenSubKey($"Software\\Classes\\{Scheme}\\shell\\open\\command");
            var executable = Environment.ProcessPath ?? "FocusLabHelper.exe";
            if (command?.GetValue(null) is not string value || !value.StartsWith($"\"{executable}\" --wake ", StringComparison.OrdinalIgnoreCase)) return;
            Registry.CurrentUser.DeleteSubKeyTree($"Software\\Classes\\{Scheme}", throwOnMissingSubKey: false);
        }
        catch { }
    }

    public static async Task<bool> WakeExistingAsync(CancellationToken cancellationToken)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(500) };
            client.DefaultRequestHeaders.Add("X-FocusLab-Protocol", Protocol.Version);
            using var response = await client.GetAsync($"http://{Protocol.Host}:{Protocol.Port}/health", cancellationToken);
            return response.IsSuccessStatusCode;
        }
        catch { return false; }
    }

}
