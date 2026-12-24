using Microsoft.AspNetCore.Http;

namespace FocusLabHelper;

internal static class ProtocolSelfTest
{
    public static int Run()
    {
        var request = new DefaultHttpContext().Request;
        request.Host = new HostString("127.0.0.1", Protocol.Port);
        if (!Protocol.IsValidHost(request)) return 1;
        request.Headers["X-FocusLab-Protocol"] = "1.7";
        if (!Protocol.IsValidProtocol(request)) return 2;
        request.Headers["X-FocusLab-Protocol"] = "2.0";
        if (Protocol.IsValidProtocol(request)) return 3;
        request.Headers.Remove("X-FocusLab-Protocol");
        if (!Protocol.IsValidProtocol(request)) return 4;
        if (!Protocol.IsAllowedOrigin("https://focuslab.cv")) return 5;
        if (!Protocol.IsAllowedOrigin("http://localhost:5173")) return 6;
        if (Protocol.IsAllowedOrigin("http://localhost")) return 7;
        if (Protocol.IsAllowedOrigin("https://localhost:5173")) return 8;
        request.Host = new HostString("localhost", Protocol.Port);
        if (Protocol.IsValidHost(request)) return 9;
        return 0;
    }
}
