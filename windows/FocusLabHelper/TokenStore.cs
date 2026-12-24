using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace FocusLabHelper;

/// <summary>Stores the pairing token using the Windows user-scoped DPAPI.</summary>
internal sealed class TokenStore
{
    private readonly object _gate = new();
    private PendingPair? _pending;
    private readonly string _directory;
    private readonly string _tokenPath;

    public TokenStore() : this(null) { }
    internal TokenStore(string? directory)
    {
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        _directory = directory ?? Path.Combine(localAppData, "FocusLabHelper");
        _tokenPath = Path.Combine(_directory, "pair-token.dpapi");
        Directory.CreateDirectory(_directory);
    }

    public bool IsPaired => ReadTokens().Count > 0;

    private Dictionary<string, string> ReadTokens()
    {
        lock (_gate)
        {
            try
            {
                if (!File.Exists(_tokenPath)) return new();
                var encrypted = File.ReadAllBytes(_tokenPath);
                var plain = Dpapi.Unprotect(encrypted);
                return JsonSerializer.Deserialize<Dictionary<string, string>>(plain) ?? new();
            }
            catch
            {
                Console.Error.WriteLine("FocusLab pairing storage could not be read; revoke local pairing and pair again.");
                return new();
            }
        }
    }

    public bool Authenticate(string? supplied, string? origin)
    {
        if (string.IsNullOrEmpty(supplied)) return false;
        var tokens = ReadTokens();
        IEnumerable<string> candidates = string.IsNullOrEmpty(origin) ? tokens.Values :
            tokens.TryGetValue(origin, out var value) ? new[] { value } : Array.Empty<string>();
        return candidates.Any(token => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(token), Encoding.UTF8.GetBytes(supplied)));
    }

    public PairChallenge CreatePairing(string origin)
    {
        lock (_gate)
        {
            var id = "pair_" + Guid.NewGuid().ToString("N");
            var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
            var expires = DateTimeOffset.UtcNow.Add(Protocol.PairCodeTtl);
            _pending = new PendingPair(id, code, expires, origin);
            return new PairChallenge(id, code, expires);
        }
    }

    public bool CompletePairing(string pairingId, string code, string origin, out string token, out DateTimeOffset expiresAt)
    {
        lock (_gate)
        {
            token = string.Empty;
            expiresAt = DateTimeOffset.UtcNow;
            if (_pending is null || _pending.Origin != origin || _pending.ExpiresAt <= DateTimeOffset.UtcNow ||
                !CryptographicOperations.FixedTimeEquals(
                    Encoding.UTF8.GetBytes(_pending.PairingId), Encoding.UTF8.GetBytes(pairingId)) ||
                !CryptographicOperations.FixedTimeEquals(
                    Encoding.UTF8.GetBytes(_pending.Code), Encoding.UTF8.GetBytes(code)))
            {
                _pending = null;
                return false;
            }

            token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
            expiresAt = DateTimeOffset.UtcNow.AddYears(10);
            var tokens = ReadTokens(); tokens[origin] = token;
            var encrypted = Dpapi.Protect(JsonSerializer.SerializeToUtf8Bytes(tokens));
            Directory.CreateDirectory(_directory);
            File.WriteAllBytes(_tokenPath, encrypted);
            _pending = null;
            return true;
        }
    }

    public void Revoke()
    {
        lock (_gate)
        {
            _pending = null;
            try { if (File.Exists(_tokenPath)) File.Delete(_tokenPath); } catch { /* best effort */ }
        }
    }

    internal sealed record PairChallenge(string PairingId, string Code, DateTimeOffset ExpiresAt);
    private sealed record PendingPair(string PairingId, string Code, DateTimeOffset ExpiresAt, string Origin);

    private static class Dpapi
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct DataBlob { public int cbData; public IntPtr pbData; }

        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CryptProtectData(ref DataBlob dataIn, string? description,
            IntPtr optionalEntropy, IntPtr reserved, IntPtr prompt, int flags, out DataBlob dataOut);

        [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CryptUnprotectData(ref DataBlob dataIn, IntPtr description,
            IntPtr optionalEntropy, IntPtr reserved, IntPtr prompt, int flags, out DataBlob dataOut);

        [DllImport("kernel32.dll")]
        private static extern IntPtr LocalFree(IntPtr hMem);

        public static byte[] Protect(byte[] plain)
        {
            if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("DPAPI requires Windows");
            var input = ToBlob(plain);
            try
            {
                if (!CryptProtectData(ref input, "FocusLab Helper pairing token", IntPtr.Zero,
                    IntPtr.Zero, IntPtr.Zero, 0, out var output))
                    throw new CryptographicException(Marshal.GetLastWin32Error());
                try { return FromBlob(output); } finally { LocalFree(output.pbData); }
            }
            finally { Marshal.FreeHGlobal(input.pbData); }
        }

        public static byte[] Unprotect(byte[] encrypted)
        {
            if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("DPAPI requires Windows");
            var input = ToBlob(encrypted);
            try
            {
                if (!CryptUnprotectData(ref input, IntPtr.Zero, IntPtr.Zero,
                    IntPtr.Zero, IntPtr.Zero, 0, out var output))
                    throw new CryptographicException(Marshal.GetLastWin32Error());
                try { return FromBlob(output); } finally { LocalFree(output.pbData); }
            }
            finally { Marshal.FreeHGlobal(input.pbData); }
        }

        private static DataBlob ToBlob(byte[] value)
        {
            var ptr = Marshal.AllocHGlobal(value.Length);
            Marshal.Copy(value, 0, ptr, value.Length);
            return new DataBlob { cbData = value.Length, pbData = ptr };
        }

        private static byte[] FromBlob(DataBlob blob)
        {
            var value = new byte[blob.cbData];
            if (blob.cbData > 0) Marshal.Copy(blob.pbData, value, 0, blob.cbData);
            return value;
        }
    }
}
