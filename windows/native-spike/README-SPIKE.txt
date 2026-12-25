FocusLabWinLiveSpike
====================

This is a native C++20 Win32 validation spike for Windows 10 through Windows
11 26H2. It is deliberately separate from the managed helper and never changes
the user's static wallpaper. The process owns only its test child surface and
restores that surface on every normal exit.

Example (run in an elevated-free normal console):

  FocusLabWinLiveSpike.exe --probe-only --report-json probe.json
  FocusLabWinLiveSpike.exe --mp4 C:\path\wallpaper.mp4 --surface dcomp --duration-sec 30 --report-json dcomp.json
  FocusLabWinLiveSpike.exe --mp4 C:\path\wallpaper.mp4 --surface layered --duration-sec 30 --report-json layered.json
  FocusLabWinLiveSpike.exe --mp4 C:\path\wallpaper.mp4 --stop-file C:\Temp\focuslab.stop --report-json run.json

The JSON report keeps the selected monitor's physical-pixel rectangle, DPI,
Progman/SHELLDLL_DefView/WorkerW hierarchy, z-order check, media dimensions,
first-frame and loop observations, Explorer rebuild count, and stage-specific
HRESULT/Win32 diagnostics. CI runs the probe only; a green CI result does not
prove a particular Windows 11 26H2 Explorer/GPU desktop composition path.

The executable is linked with /MT and uses only Windows system libraries. No
runtime DLL or third-party DLL is distributed.
