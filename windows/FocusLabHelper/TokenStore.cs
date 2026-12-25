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
    private string? _lastPairingId;
    private string? _lastPairingStatus;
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
            var expires = DateTimeOffset.UtcNow.Add(Protocol.PairingTtl);
            _pending = new PendingPair(id, expires, origin);
            _lastPairingId = null; _lastPairingStatus = null;
            return new PairChallenge(id, expires);
        }
    }

    public PairStatus GetPairingStatus(string pairingId, string origin, out string? token, out DateTimeOffset? expiresAt)
    {
        lock (_gate)
        {
            token = null; expiresAt = null;
            if (_pending is null || !SecureEquals(_pending.PairingId, pairingId) || _pending.Origin != origin)
            {
                if (_lastPairingId == pairingId && _lastPairingStatus is not null)
                    return new PairStatus(_lastPairingStatus, null, null);
                return new PairStatus("expired", null, null);
            }
            if (_pending.ExpiresAt <= DateTimeOffset.UtcNow) { RememberPairing(_pending.PairingId, "expired"); _pending = null; return new PairStatus("expired", null, null); }
            if (!_pending.Approved) return new PairStatus("pending", null, _pending.ExpiresAt);
            if (_pending.TokenDelivered) return new PairStatus("approved", null, _pending.ExpiresAt);

            token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
            expiresAt = DateTimeOffset.UtcNow.AddYears(10);
            var tokens = ReadTokens(); tokens[origin] = token;
            WriteTokens(tokens);
            _pending = _pending with { TokenDelivered = true, Token = null };
            // The token is returned exactly once. Keep only a non-sensitive terminal marker.
            RememberPairing(_pending.PairingId, "approved");
            return new PairStatus("approved", token, expiresAt);
        }
    }

    public bool ApprovePairing(string pairingId, string origin, bool approved)
    {
        lock (_gate)
        {
            if (_pending is null || !SecureEquals(_pending.PairingId, pairingId) || _pending.Origin != origin || _pending.ExpiresAt <= DateTimeOffset.UtcNow)
            { if (_pending?.PairingId == pairingId) { RememberPairing(pairingId, "expired"); _pending = null; } return false; }
            if (!approved) { RememberPairing(pairingId, "denied"); _pending = null; return true; }
            _pending = _pending with { Approved = true };
            return true;
        }
    }

    public bool CancelPairing(string pairingId, string origin)
    {
        lock (_gate)
        {
            if (_pending is null || !_pending.PairingId.Equals(pairingId, StringComparison.Ordinal) || _pending.Origin != origin) return false;
            RememberPairing(pairingId, "denied"); _pending = null; return true;
        }
    }

    private static bool SecureEquals(string left, string right) => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(left), Encoding.UTF8.GetBytes(right));

    private void RememberPairing(string id, string status) { _lastPairingId = id; _lastPairingStatus = status; }

    private void WriteTokens(Dictionary<string, string> tokens)
    {
        var encrypted = Dpapi.Protect(JsonSerializer.SerializeToUtf8Bytes(tokens));
        Directory.CreateDirectory(_directory);
        var temporary = _tokenPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, encrypted);
            File.Move(temporary, _tokenPath, true);
        }
        finally { try { if (File.Exists(temporary)) File.Delete(temporary); } catch { } }
    }

    public void Revoke()
    {
        lock (_gate)
        {
            _pending = null; _lastPairingId = null; _lastPairingStatus = null;
            try { if (File.Exists(_tokenPath)) File.Delete(_tokenPath); } catch { /* best effort */ }
        }
    }

    internal sealed record PairChallenge(string PairingId, DateTimeOffset ExpiresAt);
    internal sealed record PairStatus(string Status, string? Token, DateTimeOffset? ExpiresAt);
    private sealed record PendingPair(string PairingId, DateTimeOffset ExpiresAt, string Origin, bool Approved = false, bool TokenDelivered = false, string? Token = null);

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
