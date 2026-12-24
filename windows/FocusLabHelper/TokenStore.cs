using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace FocusLabHelper;

/// <summary>Stores the pairing token using the Windows user-scoped DPAPI.</summary>
internal sealed class TokenStore
{
    private readonly object _gate = new();
    private PendingPair? _pending;
    private readonly string _directory;
    private readonly string _tokenPath;

    public TokenStore()
    {
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        _directory = Path.Combine(localAppData, "FocusLabHelper");
        _tokenPath = Path.Combine(_directory, "pair-token.dpapi");
        Directory.CreateDirectory(_directory);
    }

    public bool IsPaired => File.Exists(_tokenPath);

    public string? ReadToken()
    {
        lock (_gate)
        {
            try
            {
                if (!File.Exists(_tokenPath)) return null;
                var encrypted = File.ReadAllBytes(_tokenPath);
                var plain = Dpapi.Unprotect(encrypted);
                return Encoding.UTF8.GetString(plain);
            }
            catch
            {
                // A token encrypted under another Windows account is unusable and should be paired again.
                return null;
            }
        }
    }

    public PairChallenge CreatePairing()
    {
        lock (_gate)
        {
            var id = "pair_" + Guid.NewGuid().ToString("N");
            var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
            var expires = DateTimeOffset.UtcNow.Add(Protocol.PairCodeTtl);
            _pending = new PendingPair(id, code, expires);
            return new PairChallenge(id, code, expires);
        }
    }

    public bool CompletePairing(string pairingId, string code, out string token, out DateTimeOffset expiresAt)
    {
        lock (_gate)
        {
            token = string.Empty;
            expiresAt = DateTimeOffset.UtcNow;
            if (_pending is null || _pending.ExpiresAt <= DateTimeOffset.UtcNow ||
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
            var encrypted = Dpapi.Protect(Encoding.UTF8.GetBytes(token));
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
    private sealed record PendingPair(string PairingId, string Code, DateTimeOffset ExpiresAt);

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
