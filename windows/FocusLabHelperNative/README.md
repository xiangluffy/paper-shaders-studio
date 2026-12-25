# FocusLab native Windows helper (Step 2)

This directory is an independent C++20 Win32 implementation seam for the
FocusLab Helper Protocol 1.0. It is intentionally isolated from the managed
helper in `windows/FocusLabHelper` while the native media path is validated.

The executable binds only to `127.0.0.1:47321`, validates protocol and Origin
headers, stores origin-bound pairing tokens with user-scoped Windows DPAPI, and
implements the health, pairing, status, wallpaper, control, and operation
routes. Media is staged below `%LOCALAPPDATA%\\FocusLabHelperNative\\media`.

`MediaHost` owns the WorkerW child surface and Media Foundation validation seam.
The class is deliberately small so a frame-server `IMFMediaEngine` can replace
the surface implementation without changing HTTP or operation state handling.

Build from a Visual Studio developer prompt:

```powershell
cmake -S windows/FocusLabHelperNative -B windows/FocusLabHelperNative/build -A x64
cmake --build windows/FocusLabHelperNative/build --config Release
windows/FocusLabHelperNative/build/Release/FocusLabHelperNative.exe --self-test
```

Useful diagnostics:

```text
FocusLabHelperNative.exe --status-fixture
FocusLabHelperNative.exe --revoke
FocusLabHelperNative.exe --help
```
