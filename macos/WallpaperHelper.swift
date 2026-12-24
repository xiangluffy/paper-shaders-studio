import AppKit
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation

// MARK: - Paths & Models

let kControlNotification = Notification.Name("com.papershaders.studio.control")
let kReloadNotification = Notification.Name("com.papershaders.studio.reload")

func appSupportDir() -> URL {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    let dir = base.appendingPathComponent("PaperShadersStudio", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
}

func pidFileURL() -> URL { appSupportDir().appendingPathComponent("daemon.pid") }
func stateFileURL() -> URL { appSupportDir().appendingPathComponent("state.json") }
func liveConfigURL() -> URL { appSupportDir().appendingPathComponent("live-config.json") }

struct DisplayInfo: Codable {
    let id: String
    let name: String
    let width: Int
    let height: Int
    let scale: Double
    let isMain: Bool
}

struct DesktopImageInfo: Codable {
    let id: String
    let imagePath: String?
}

struct LiveConfig: Codable {
    var videoPath: String
    var target: String
    var resolution: String
    var presetTitle: String
    var studioUrl: String?
    var paused: Bool?
}

struct DaemonState: Codable {
    var running: Bool
    var paused: Bool
    var autoPaused: Bool
    var autoPauseReason: String?
    var resolution: String
    var presetTitle: String
    var target: String
    var videoPath: String
    var updatedAt: Double
    var pid: Int32?
}

struct StaticResult: Codable {
    let ok: Bool
    let displays: [DisplayInfo]
}

struct ErrorPayload: Codable {
    let ok: Bool
    let error: String
}

func printJSON<T: Encodable>(_ value: T) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.withoutEscapingSlashes]
    if let data = try? encoder.encode(value), let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

func exitWithError(_ message: String, code: Int32 = 1) -> Never {
    printJSON(ErrorPayload(ok: false, error: message))
    exit(code)
}

func screenDisplayID(_ screen: NSScreen) -> CGDirectDisplayID {
    if let num = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber {
        return CGDirectDisplayID(num.uint32Value)
    }
    return 0
}

func listDisplays() -> [DisplayInfo] {
    let screens = NSScreen.screens
    let mainID = screens.first.map(screenDisplayID) ?? 0
    return screens.enumerated().map { idx, screen in
        let did = screenDisplayID(screen)
        let scale = Double(screen.backingScaleFactor)
        let pixelW = Int(round(screen.frame.width * screen.backingScaleFactor))
        let pixelH = Int(round(screen.frame.height * screen.backingScaleFactor))
        let name = screen.localizedName.isEmpty ? "显示器 \(idx + 1)" : screen.localizedName
        return DisplayInfo(
            id: String(did),
            name: name,
            width: pixelW,
            height: pixelH,
            scale: scale,
            isMain: did == mainID
        )
    }
}

func matchingScreens(for target: String) -> [NSScreen] {
    let screens = NSScreen.screens
    if screens.isEmpty { return [] }
    if target == "all" || target.isEmpty {
        return screens
    }
    if target == "main" {
        return [screens[0]]
    }
    let filtered = screens.filter { String(screenDisplayID($0)) == target }
    return filtered.isEmpty ? [screens[0]] : filtered
}

func readLivePid() -> Int32? {
    guard let raw = try? String(contentsOf: pidFileURL(), encoding: .utf8) else { return nil }
    guard let pid = Int32(raw.trimmingCharacters(in: .whitespacesAndNewlines)), pid > 1 else {
        try? FileManager.default.removeItem(at: pidFileURL())
        return nil
    }
    if kill(pid, 0) == 0 || errno == EPERM {
        return pid
    }
    // Stale PID — clean up automatically
    try? FileManager.default.removeItem(at: pidFileURL())
    return nil
}

func readSavedState() -> DaemonState? {
    guard let data = try? Data(contentsOf: stateFileURL()) else { return nil }
    return try? JSONDecoder().decode(DaemonState.self, from: data)
}

func writeState(_ state: DaemonState) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
    if let data = try? encoder.encode(state) {
        try? data.write(to: stateFileURL(), options: .atomic)
    }
}

func currentStatus() -> DaemonState {
    if let pid = readLivePid() {
        if var st = readSavedState() {
            st.running = true
            st.pid = pid
            return st
        }
        let cfg = (try? Data(contentsOf: liveConfigURL())).flatMap { try? JSONDecoder().decode(LiveConfig.self, from: $0) }
        return DaemonState(
            running: true,
            paused: cfg?.paused ?? false,
            autoPaused: false,
            autoPauseReason: nil,
            resolution: cfg?.resolution ?? "4k",
            presetTitle: cfg?.presetTitle ?? "",
            target: cfg?.target ?? "all",
            videoPath: cfg?.videoPath ?? "",
            updatedAt: Date().timeIntervalSince1970 * 1000,
            pid: pid
        )
    }
    let prev = readSavedState()
    return DaemonState(
        running: false,
        paused: false,
        autoPaused: false,
        autoPauseReason: nil,
        resolution: prev?.resolution ?? "",
        presetTitle: prev?.presetTitle ?? "",
        target: prev?.target ?? "all",
        videoPath: prev?.videoPath ?? "",
        updatedAt: Date().timeIntervalSince1970 * 1000,
        pid: nil
    )
}

func stopRunningDaemon(waitTimeoutSec: Double = 2.5) {
    guard let pid = readLivePid() else { return }
    DistributedNotificationCenter.default().postNotificationName(
        kControlNotification,
        object: "stop",
        userInfo: nil,
        deliverImmediately: true
    )
    let deadline = Date().addingTimeInterval(waitTimeoutSec)
    while Date() < deadline {
        if kill(pid, 0) != 0 && errno == ESRCH {
            break
        }
        Thread.sleep(forTimeInterval: 0.05)
    }
    if kill(pid, 0) == 0 {
        kill(pid, SIGTERM)
        let sigDeadline = Date().addingTimeInterval(1.0)
        while Date() < sigDeadline {
            if kill(pid, 0) != 0 && errno == ESRCH { break }
            Thread.sleep(forTimeInterval: 0.05)
        }
    }
    if kill(pid, 0) == 0 {
        kill(pid, SIGKILL)
    }
    try? FileManager.default.removeItem(at: pidFileURL())
    var st = currentStatus()
    st.running = false
    st.paused = false
    st.autoPaused = false
    st.pid = nil
    st.updatedAt = Date().timeIntervalSince1970 * 1000
    writeState(st)
}

func daemonCoversAnyScreen(targetScreens: [NSScreen]) -> Bool {
    guard readLivePid() != nil else { return false }
    guard let st = readSavedState() else { return true }
    if st.target == "all" || st.target.isEmpty { return true }
    let liveScreens = matchingScreens(for: st.target)
    let liveIDs = Set(liveScreens.map(screenDisplayID))
    return targetScreens.contains { liveIDs.contains(screenDisplayID($0)) }
}

// MARK: - Live Desktop Daemon

final class DesktopPlayerSlot {
    let displayID: CGDirectDisplayID
    let window: NSWindow
    let player: AVQueuePlayer
    let looper: AVPlayerLooper
    let layer: AVPlayerLayer

    init(screen: NSScreen, videoURL: URL) {
        self.displayID = screenDisplayID(screen)

        let win = NSWindow(
            contentRect: screen.frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        win.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
        win.ignoresMouseEvents = true
        win.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        win.isOpaque = true
        win.backgroundColor = .black
        win.hasShadow = false
        win.canHide = false
        win.isReleasedWhenClosed = false
        win.setFrame(screen.frame, display: true)

        let contentView = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
        contentView.wantsLayer = true
        contentView.layer?.backgroundColor = NSColor.black.cgColor
        win.contentView = contentView

        let item = AVPlayerItem(url: videoURL)
        let queuePlayer = AVQueuePlayer()
        queuePlayer.isMuted = true
        queuePlayer.actionAtItemEnd = .none
        queuePlayer.preventsDisplaySleepDuringVideoPlayback = false
        let playerLooper = AVPlayerLooper(player: queuePlayer, templateItem: item)

        let playerLayer = AVPlayerLayer(player: queuePlayer)
        playerLayer.frame = contentView.bounds
        playerLayer.autoresizingMask = [.layerWidthSizable, .layerHeightSizable]
        playerLayer.videoGravity = .resizeAspectFill
        playerLayer.backgroundColor = NSColor.black.cgColor
        contentView.layer?.addSublayer(playerLayer)

        self.window = win
        self.player = queuePlayer
        self.looper = playerLooper
        self.layer = playerLayer

        win.orderBack(nil)
    }

    func updateFrame(for screen: NSScreen) {
        window.setFrame(screen.frame, display: true)
        layer.frame = window.contentView?.bounds ?? NSRect(origin: .zero, size: screen.frame.size)
    }

    func setPlaying(_ playing: Bool) {
        if playing {
            if player.rate == 0 {
                player.play()
            }
        } else {
            if player.rate != 0 {
                player.pause()
            }
        }
    }

    func tearDown() {
        player.pause()
        looper.disableLooping()
        player.removeAllItems()
        layer.removeFromSuperlayer()
        window.orderOut(nil)
        window.close()
    }
}

final class WallpaperDaemonDelegate: NSObject, NSApplicationDelegate {
    private var slots: [DesktopPlayerSlot] = []
    private var config: LiveConfig?
    private var statusItem: NSStatusItem?
    private var occlusionTimer: Timer?
    private var sigTermSource: DispatchSourceSignal?
    private var sigIntSource: DispatchSourceSignal?

    private var userPaused = false
    private var systemAsleep = false
    private var screenLocked = false
    private var lowPowerMode = false
    private var occluded = false

    private var autoPaused: Bool {
        systemAsleep || screenLocked || lowPowerMode || occluded
    }

    private var autoPauseReason: String? {
        if systemAsleep { return "sleep" }
        if screenLocked { return "locked" }
        if lowPowerMode { return "low-power" }
        if occluded { return "occluded" }
        return nil
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        // Ensure single instance
        if let existing = readLivePid(), existing != getpid() {
            stopRunningDaemon(waitTimeoutSec: 2.0)
        }
        try? "\(getpid())\n".write(to: pidFileURL(), atomically: true, encoding: .utf8)

        lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled

        setupSignalHandlers()
        setupStatusItem()
        setupObservers()
        reloadFromDisk()

        occlusionTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            self?.checkOcclusion()
        }
    }

    private func setupSignalHandlers() {
        signal(SIGTERM, SIG_IGN)
        signal(SIGINT, SIG_IGN)

        let termSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
        termSrc.setEventHandler { [weak self] in
            self?.shutdownAndExit()
        }
        termSrc.resume()
        self.sigTermSource = termSrc

        let intSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
        intSrc.setEventHandler { [weak self] in
            self?.shutdownAndExit()
        }
        intSrc.resume()
        self.sigIntSource = intSrc
    }

    private func setupStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = item.button {
            if let sym = NSImage(systemSymbolName: "sparkles", accessibilityDescription: "Paper Shaders Studio") {
                sym.isTemplate = true
                button.image = sym
            } else {
                button.title = "✦"
            }
            button.toolTip = "Paper Shaders Studio 动态壁纸"
        }
        self.statusItem = item
        rebuildMenu()
    }

    private func setupObservers() {
        let dnc = DistributedNotificationCenter.default()
        dnc.addObserver(self, selector: #selector(handleControlNotification(_:)), name: kControlNotification, object: nil)
        dnc.addObserver(self, selector: #selector(handleReloadNotification(_:)), name: kReloadNotification, object: nil)

        let wnc = NSWorkspace.shared.notificationCenter
        wnc.addObserver(self, selector: #selector(handleSleep), name: NSWorkspace.screensDidSleepNotification, object: nil)
        wnc.addObserver(self, selector: #selector(handleWake), name: NSWorkspace.screensDidWakeNotification, object: nil)
        wnc.addObserver(self, selector: #selector(handleSleep), name: NSWorkspace.willSleepNotification, object: nil)
        wnc.addObserver(self, selector: #selector(handleWake), name: NSWorkspace.didWakeNotification, object: nil)
        wnc.addObserver(self, selector: #selector(handleSessionResign), name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
        wnc.addObserver(self, selector: #selector(handleSessionActive), name: NSWorkspace.sessionDidBecomeActiveNotification, object: nil)

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(handleScreenChange), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        nc.addObserver(self, selector: #selector(handlePowerStateChange), name: NSNotification.Name.NSProcessInfoPowerStateDidChange, object: nil)
    }

    @objc private func handleControlNotification(_ note: Notification) {
        let action = (note.object as? String) ?? ""
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            switch action {
            case "pause":
                self.userPaused = true
                self.applyPlaybackState()
            case "resume":
                self.userPaused = false
                self.applyPlaybackState()
            case "stop":
                self.shutdownAndExit()
            default:
                break
            }
        }
    }

    @objc private func handleReloadNotification(_ note: Notification) {
        DispatchQueue.main.async { [weak self] in
            self?.reloadFromDisk()
        }
    }

    @objc private func handleSleep() {
        systemAsleep = true
        applyPlaybackState()
    }

    @objc private func handleWake() {
        systemAsleep = false
        applyPlaybackState()
    }

    @objc private func handleSessionResign() {
        screenLocked = true
        applyPlaybackState()
    }

    @objc private func handleSessionActive() {
        screenLocked = false
        applyPlaybackState()
    }

    @objc private func handlePowerStateChange() {
        lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled
        applyPlaybackState()
    }

    @objc private func handleScreenChange() {
        reloadFromDisk()
    }

    private func reloadFromDisk() {
        guard let data = try? Data(contentsOf: liveConfigURL()),
              let cfg = try? JSONDecoder().decode(LiveConfig.self, from: data) else {
            return
        }
        let videoURL = URL(fileURLWithPath: cfg.videoPath)
        guard FileManager.default.fileExists(atPath: videoURL.path) else {
            return
        }

        self.config = cfg
        if let explicitPause = cfg.paused {
            self.userPaused = explicitPause
        }

        let targetScreens = matchingScreens(for: cfg.target)
        let newSlots = targetScreens.map { DesktopPlayerSlot(screen: $0, videoURL: videoURL) }

        // Start playback on new slots before tearing down old ones for seamless hot-swap
        let shouldPlay = !userPaused && !autoPaused
        for slot in newSlots {
            slot.setPlaying(shouldPlay)
        }

        let oldSlots = self.slots
        self.slots = newSlots
        for old in oldSlots {
            old.tearDown()
        }

        persistState()
        rebuildMenu()
    }

    private func applyPlaybackState() {
        let shouldPlay = !userPaused && !autoPaused
        for slot in slots {
            slot.setPlaying(shouldPlay)
        }
        persistState()
        rebuildMenu()
    }

    private func checkOcclusion() {
        if slots.isEmpty || systemAsleep || screenLocked { return }
        guard let infoList = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return
        }
        let myPid = Int(getpid())
        var normalWindowRects: [CGRect] = []

        for info in infoList {
            let layer = (info[kCGWindowLayer as String] as? Int) ?? -1
            if layer != 0 { continue }
            let ownerPid = (info[kCGWindowOwnerPID as String] as? Int) ?? 0
            if ownerPid == myPid { continue }
            let alpha = (info[kCGWindowAlpha as String] as? Double) ?? 1.0
            if alpha < 0.96 { continue }
            if let boundsDict = info[kCGWindowBounds as String] as? NSDictionary,
               let rect = CGRect(dictionaryRepresentation: boundsDict),
               rect.width > 200, rect.height > 200 {
                normalWindowRects.append(rect)
            }
        }

        let allOccluded = slots.allSatisfy { slot in
            let screenBounds = CGDisplayBounds(slot.displayID)
            let screenArea = screenBounds.width * screenBounds.height
            guard screenArea > 0 else { return false }
            return normalWindowRects.contains { winRect in
                let inter = screenBounds.intersection(winRect)
                if inter.isNull { return false }
                let coverage = (inter.width * inter.height) / screenArea
                return coverage >= 0.92
            }
        }

        if allOccluded != occluded {
            occluded = allOccluded
            applyPlaybackState()
        }
    }

    private func persistState() {
        let cfg = config
        let state = DaemonState(
            running: true,
            paused: userPaused,
            autoPaused: autoPaused,
            autoPauseReason: autoPauseReason,
            resolution: cfg?.resolution ?? "4k",
            presetTitle: cfg?.presetTitle ?? "",
            target: cfg?.target ?? "all",
            videoPath: cfg?.videoPath ?? "",
            updatedAt: Date().timeIntervalSince1970 * 1000,
            pid: getpid()
        )
        writeState(state)
    }

    private func rebuildMenu() {
        guard let item = statusItem else { return }
        let menu = NSMenu()

        let resLabel = (config?.resolution.uppercased() ?? "4K")
        let titleLabel = config?.presetTitle.isEmpty == false ? config!.presetTitle : "动态壁纸"
        let statusPrefix: String
        if userPaused {
            statusPrefix = "已暂停"
        } else if autoPaused {
            statusPrefix = "省电暂停"
        } else {
            statusPrefix = "运行中"
        }

        let summaryItem = NSMenuItem(title: "\(statusPrefix) · \(resLabel) · \(titleLabel)", action: nil, keyEquivalent: "")
        summaryItem.isEnabled = false
        menu.addItem(summaryItem)
        menu.addItem(NSMenuItem.separator())

        let toggleTitle = userPaused ? "恢复播放" : "暂停动态壁纸"
        let toggleItem = NSMenuItem(title: toggleTitle, action: #selector(menuTogglePause), keyEquivalent: "")
        toggleItem.target = self
        menu.addItem(toggleItem)

        let stopItem = NSMenuItem(title: "停止动态壁纸（恢复静态桌面）", action: #selector(menuStop), keyEquivalent: "")
        stopItem.target = self
        menu.addItem(stopItem)

        menu.addItem(NSMenuItem.separator())

        let openItem = NSMenuItem(title: "打开 Paper Shaders Studio", action: #selector(menuOpenStudio), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        item.menu = menu
    }

    @objc private func menuTogglePause() {
        userPaused = !userPaused
        applyPlaybackState()
    }

    @objc private func menuStop() {
        shutdownAndExit()
    }

    @objc private func menuOpenStudio() {
        let urlStr = config?.studioUrl ?? "http://127.0.0.1:5173"
        if let url = URL(string: urlStr) {
            NSWorkspace.shared.open(url)
        }
    }

    private func shutdownAndExit() {
        occlusionTimer?.invalidate()
        occlusionTimer = nil
        for slot in slots {
            slot.tearDown()
        }
        slots.removeAll()
        try? FileManager.default.removeItem(at: pidFileURL())
        let state = DaemonState(
            running: false,
            paused: false,
            autoPaused: false,
            autoPauseReason: nil,
            resolution: config?.resolution ?? "",
            presetTitle: config?.presetTitle ?? "",
            target: config?.target ?? "all",
            videoPath: config?.videoPath ?? "",
            updatedAt: Date().timeIntervalSince1970 * 1000,
            pid: nil
        )
        writeState(state)
        NSApp.terminate(nil)
        exit(0)
    }
}

// MARK: - CLI Entrypoint

func argValue(_ flag: String, in args: [String]) -> String? {
    guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else { return nil }
    return args[idx + 1]
}

let args = Array(CommandLine.arguments.dropFirst())
let cmd = args.first ?? "--status"

switch cmd {
case "--list-displays":
    printJSON(listDisplays())

case "--get-desktop-images":
    let items = NSScreen.screens.map { screen -> DesktopImageInfo in
        let did = String(screenDisplayID(screen))
        let url = NSWorkspace.shared.desktopImageURL(for: screen)
        return DesktopImageInfo(id: did, imagePath: url?.path)
    }
    printJSON(items)

case "--status":
    printJSON(currentStatus())

case "--set-static":
    guard let imagePath = argValue("--image", in: args), !imagePath.isEmpty else {
        exitWithError("缺少 --image 参数")
    }
    let imageURL = URL(fileURLWithPath: imagePath)
    guard FileManager.default.fileExists(atPath: imageURL.path) else {
        exitWithError("静态壁纸文件不存在：\(imagePath)")
    }
    let target = argValue("--target", in: args) ?? "all"
    let keepLive = args.contains("--keep-live")
    let screens = matchingScreens(for: target)
    if screens.isEmpty {
        exitWithError("未找到可用的 macOS 显示器")
    }
    if !keepLive && daemonCoversAnyScreen(targetScreens: screens) {
        stopRunningDaemon(waitTimeoutSec: 2.5)
    }
    let options: [NSWorkspace.DesktopImageOptionKey: Any] = [
        .imageScaling: NSImageScaling.scaleProportionallyUpOrDown.rawValue,
        .allowClipping: true,
    ]
    let allInfo = listDisplays()
    var applied: [DisplayInfo] = []
    for screen in screens {
        do {
            try NSWorkspace.shared.setDesktopImageURL(imageURL, for: screen, options: options)
            let did = String(screenDisplayID(screen))
            if let info = allInfo.first(where: { $0.id == did }) {
                applied.append(info)
            }
        } catch {
            exitWithError("设置静态壁纸失败：\(error.localizedDescription)")
        }
    }
    printJSON(StaticResult(ok: true, displays: applied))

case "--pause", "--resume":
    let action = cmd == "--pause" ? "pause" : "resume"
    let wantPaused = action == "pause"
    guard readLivePid() != nil else {
        printJSON(currentStatus())
        exit(0)
    }
    DistributedNotificationCenter.default().postNotificationName(
        kControlNotification,
        object: action,
        userInfo: nil,
        deliverImmediately: true
    )
    let deadline = Date().addingTimeInterval(1.5)
    while Date() < deadline {
        let st = currentStatus()
        if st.paused == wantPaused { break }
        Thread.sleep(forTimeInterval: 0.04)
    }
    printJSON(currentStatus())

case "--reload":
    guard readLivePid() != nil else {
        printJSON(currentStatus())
        exit(0)
    }
    let beforeTs = readSavedState()?.updatedAt ?? 0
    DistributedNotificationCenter.default().postNotificationName(
        kReloadNotification,
        object: nil,
        userInfo: nil,
        deliverImmediately: true
    )
    let deadline = Date().addingTimeInterval(2.0)
    while Date() < deadline {
        if let st = readSavedState(), st.updatedAt > beforeTs { break }
        Thread.sleep(forTimeInterval: 0.05)
    }
    printJSON(currentStatus())

case "--stop":
    stopRunningDaemon(waitTimeoutSec: 2.5)
    printJSON(currentStatus())

case "--daemon":
    let app = NSApplication.shared
    let delegate = WallpaperDaemonDelegate()
    app.delegate = delegate
    app.run()

default:
    exitWithError("未知子命令：\(cmd)")
}
