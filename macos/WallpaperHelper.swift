import AppKit
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation
import ImageIO
import Network
import UniformTypeIdentifiers

// Keep in sync with protocol/focuslab-helper-v1.json. No third-party runtime.
let helperProtocol = "1.0", helperVersion = "1.0.0", helperHost = "127.0.0.1:47321"
let liveLimit = 250 * 1024 * 1024, pngLimit = 64 * 1024 * 1024
let controlNotification = Notification.Name("com.papershaders.studio.control")
let reloadNotification = Notification.Name("com.papershaders.studio.reload")

func appSupportDir() -> URL {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    let dir = base.appendingPathComponent("PaperShadersStudio", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    try? FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: dir.path)
    return dir
}
func privateDir(_ name: String) -> URL {
    let dir = appSupportDir().appendingPathComponent(name, isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    return dir
}
func now() -> String { ISO8601DateFormatter().string(from: Date()) }
func jsonData(_ value: Any) -> Data { (try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data("{}".utf8) }
func printJSON(_ value: Any) { print(String(data: jsonData(value), encoding: .utf8) ?? "{}") }

struct HelperFailure: Error {
    let code: String
    let message: String
    var status = 400
    var retryable = false
    var json: [String: Any] { ["code": code, "message": message, "retryable": retryable] }
}
func allowedOrigin(_ value: String) -> Bool {
    // Native/curl clients have no Origin. They still need a valid bearer token.
    if value.isEmpty { return true }
    if value == "https://focuslab.cv" || value == "https://www.focuslab.cv" { return true }
    guard let parts = URLComponents(string: value), parts.scheme == "http",
          parts.host == "127.0.0.1" || parts.host == "localhost", let port = parts.port,
          (1...65535).contains(port), value == "http://\(parts.host!):\(port)" else { return false }
    return true
}
func validWakeURL(_ url: URL) -> Bool {
    guard url.scheme == "focuslab-helper", url.user == nil, url.password == nil, url.port == nil else { return false }
    return (url.host == "wake" && (url.path.isEmpty || url.path == "/")) ||
        ((url.host == nil || url.host == "") && url.path == "/wake")
}
func randomSecret(bytes: Int) throws -> String {
    guard bytes > 0 else { throw HelperFailure(code: "helper_error", message: "Secure randomness unavailable.", status: 500) }
    var generator = SystemRandomNumberGenerator()
    let data = Data((0..<bytes).map { _ in UInt8.random(in: 0...255, using: &generator) })
    return data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}
func secureEqual(_ a: String, _ b: String) -> Bool {
    let lhs = Array(a.utf8), rhs = Array(b.utf8)
    guard lhs.count == rhs.count else { return false }
    var difference: UInt8 = 0
    for index in lhs.indices { difference |= lhs[index] ^ rhs[index] }
    return difference == 0
}

// Tokens are bound to an exact Origin and stored only in this user's private
// application-support directory. The file is deliberately independent of any
// OS credential prompt or access group so a downloaded helper can pair once.
final class PairingStore {
    private var testTokens: [String: String]?
    private var tokens: [String: String]
    private let fileURL: URL
    private(set) var lastReadError: String?
    convenience init(testTokens: [String: String]? = nil) { self.init(testTokens: testTokens, fileURL: appSupportDir().appendingPathComponent("pairing.json")) }
    init(testTokens: [String: String]?, fileURL: URL) {
        self.testTokens = testTokens; self.fileURL = fileURL
        self.tokens = testTokens ?? [:]
        if testTokens == nil { load() }
    }
    private func load() {
        do {
            guard FileManager.default.fileExists(atPath: fileURL.path) else { return }
            let values = try fileURL.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            guard values.isRegularFile == true, values.isSymbolicLink != true else { throw HelperFailure(code: "helper_error", message: "Pairing data is not a regular private file.", status: 503, retryable: true) }
            try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
            let data = try Data(contentsOf: fileURL)
            let decoded = try JSONDecoder().decode([String: String].self, from: data)
            tokens = decoded; lastReadError = nil
        } catch { lastReadError = "Could not read pairing data." }
    }
    private func persist() throws {
        let parent = fileURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: parent.path)
        let temp = parent.appendingPathComponent(".pairing-\(UUID().uuidString).tmp")
        defer { try? FileManager.default.removeItem(at: temp) }
        let data = try JSONEncoder().encode(tokens)
        try data.write(to: temp, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: temp.path)
        if FileManager.default.fileExists(atPath: fileURL.path) {
            _ = try FileManager.default.replaceItemAt(fileURL, withItemAt: temp)
        } else {
            try FileManager.default.moveItem(at: temp, to: fileURL)
        }
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
        lastReadError = nil
    }
    func token(for origin: String) -> String? {
        return (testTokens ?? tokens)[origin]
    }
    func origin(for authorization: String) -> String? {
        return (testTokens ?? tokens).first(where: { secureEqual(authorization, "Bearer \($0.value)") })?.key
    }
    func save(_ token: String, origin: String) throws {
        if testTokens != nil { testTokens?[origin] = token; return }
        let old = tokens[origin]; tokens[origin] = token
        do { try persist() } catch { if let old { tokens[origin] = old } else { tokens.removeValue(forKey: origin) }; throw HelperFailure(code: "helper_error", message: "Could not save pairing data.", status: 500, retryable: true) }
    }
    func revoke(_ origin: String) throws {
        if testTokens != nil { testTokens?.removeValue(forKey: origin); return }
        let old = tokens.removeValue(forKey: origin)
        do { try persist() } catch { if let old { tokens[origin] = old }; throw HelperFailure(code: "helper_error", message: "Could not revoke pairing data.", status: 500, retryable: true) }
    }
    func revokeAll() throws {
        if testTokens != nil { testTokens?.removeAll(); return }
        let old = tokens; tokens.removeAll()
        do {
            if FileManager.default.fileExists(atPath: fileURL.path) { try FileManager.default.removeItem(at: fileURL) }
            lastReadError = nil
        } catch { tokens = old; throw HelperFailure(code: "helper_error", message: "Could not revoke pairing data.", status: 500, retryable: true) }
    }
}
func displayID(_ screen: NSScreen) -> String { String((screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0) }
func displayInfos() -> [[String: Any]] {
    NSScreen.screens.map { screen in
        ["id": displayID(screen), "name": screen.localizedName,
         "width": Int(round(screen.frame.width * screen.backingScaleFactor)), "height": Int(round(screen.frame.height * screen.backingScaleFactor)),
         "scale": Double(screen.backingScaleFactor), "isMain": screen == NSScreen.screens.first]
    }
}
func targetScreens(_ target: String) throws -> [NSScreen] {
    let screens = NSScreen.screens
    guard !screens.isEmpty else { throw HelperFailure(code: "display_not_found", message: "No displays are available.", status: 409, retryable: true) }
    if target == "all" { return screens }; if target == "main" { return [screens[0]] }
    guard let screen = screens.first(where: { displayID($0) == target }) else { throw HelperFailure(code: "display_not_found", message: "The selected display is no longer connected.", status: 409, retryable: true) }
    return [screen]
}
struct Assignment: Codable {
    var mode: String
    var path: String
    var resolution: String
    var presetTitle: String
    var paused: Bool
    var operationID: String
    var fallbackPath: String?
    // The image that was on the desktop before a live operation replaced it.
    // Keep this separate from the operation's first-frame fallback.
    var systemStaticPath: String? = nil
    var lastError: String?
}
struct SavedModel: Codable { var revision: Int; var assignments: [String: Assignment] }

final class DesktopPlayerSlot {
    let window: NSWindow, player: AVQueuePlayer, looper: AVPlayerLooper
    private let layer: AVPlayerLayer
    private var observation: NSKeyValueObservation?
    private var disposed = false
    init(screen: NSScreen, videoURL: URL, failure: @escaping (String) -> Void) {
        let scale = max(1.0, screen.backingScaleFactor)
        let win = NSWindow(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        win.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
        win.ignoresMouseEvents = true; win.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        win.isOpaque = true; win.backgroundColor = .black; win.hasShadow = false; win.canHide = false; win.isReleasedWhenClosed = false
        let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size)); view.wantsLayer = true
        view.layer?.backgroundColor = NSColor.black.cgColor; view.layer?.contentsScale = scale; win.contentView = view
        let item = AVPlayerItem(url: videoURL), queue = AVQueuePlayer()
        queue.isMuted = true; queue.actionAtItemEnd = .none; queue.preventsDisplaySleepDuringVideoPlayback = false
        let loop = AVPlayerLooper(player: queue, templateItem: item), playerLayer = AVPlayerLayer(player: queue)
        playerLayer.frame = view.bounds; playerLayer.contentsScale = scale; playerLayer.isOpaque = true
        playerLayer.minificationFilter = .trilinear; playerLayer.magnificationFilter = .linear
        playerLayer.autoresizingMask = [.layerWidthSizable, .layerHeightSizable]
        playerLayer.videoGravity = .resizeAspectFill; playerLayer.backgroundColor = NSColor.black.cgColor; view.layer?.addSublayer(playerLayer)
        window = win; player = queue; looper = loop; layer = playerLayer
        observation = loop.observe(\.status, options: [.new]) { loop, _ in
            if loop.status == .failed { DispatchQueue.main.async { failure(loop.error?.localizedDescription ?? "Video playback failed.") } }
        }
    }
    func show(playing: Bool) { disposed = false; if playing { player.play() } else { player.pause() }; window.orderBack(nil) }
    func prepareForDisplay(timeout: TimeInterval = 8, completion: @escaping (Bool) -> Void) {
        disposed = false
        window.alphaValue = 0
        window.orderBack(nil)
        player.play()
        let deadline = Date().addingTimeInterval(timeout)
        func poll() {
            guard !disposed else { return }
            let itemReady = player.currentItem?.status == .readyToPlay
            if itemReady && layer.isReadyForDisplay && window.isVisible {
                completion(true)
            } else if Date() >= deadline {
                completion(false)
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05, execute: poll)
            }
        }
        poll()
    }
    func updateFrame(_ screen: NSScreen) {
        let scale = max(1.0, screen.backingScaleFactor)
        window.setFrame(screen.frame, display: true)
        window.contentView?.frame = NSRect(origin: .zero, size: screen.frame.size)
        window.contentView?.layer?.contentsScale = scale
        layer.contentsScale = scale
        layer.frame = window.contentView?.bounds ?? .zero
    }
    func tearDown() { disposed = true; observation = nil; player.pause(); looper.disableLooping(); player.removeAllItems(); layer.removeFromSuperlayer(); window.orderOut(nil); window.close() }
}

final class Operation {
    let id = UUID().uuidString
    let kind: String, origin: String, key: String, fingerprint: String, topology: String, target: String, title: String, resolution: String
    let parentID: String?
    let createdAt = now()
    var updatedAt = now(), state = "queued"
    var error: HelperFailure?
    var action: String?
    var file: URL?
    var terminal: Bool { ["completed", "failed", "cancelled"].contains(state) }
    var json: [String: Any] {
        var result: [String: Any] = ["id": id, "kind": kind, "state": state, "createdAt": createdAt, "updatedAt": updatedAt]
        if let error = error { result["error"] = error.json }; return result
    }
    init(kind: String, request: HTTPRequest, topology: String, target: String, bodyFingerprint: String = "") {
        self.kind = kind; origin = request.origin; key = request.headers["idempotency-key"] ?? ""; fingerprint = request.fingerprint + bodyFingerprint
        self.topology = topology; self.target = target; title = request.query["presetTitle"] ?? ""; resolution = request.query["resolution"] ?? "4k"; parentID = request.headers["x-focuslab-operation-id"]
    }
}

// Strict HTTP framing. Headers and authorization are checked before any file is opened.
struct HTTPRequest {
    var method: String, path: String
    var query: [String: String], headers: [String: String]
    var length: Int
    var origin: String { headers["origin"] ?? "" }
    var fingerprint: String { "\(method) \(path)?\(query.sorted(by: { $0.key < $1.key })) \(length) \(headers["content-type"] ?? "") \(headers["x-focuslab-operation-id"] ?? "")" }
    static func parse(_ data: Data) throws -> HTTPRequest {
        guard let text = String(data: data, encoding: .utf8), !text.contains("\0") else { throw HelperFailure(code: "helper_error", message: "Invalid HTTP headers.") }
        let lines = text.components(separatedBy: "\r\n"), first = (text.components(separatedBy: "\r\n").first ?? "").split(separator: " ", omittingEmptySubsequences: false)
        guard first.count == 3, first[2] == "HTTP/1.1", ["GET", "POST", "OPTIONS"].contains(String(first[0])), first[1].hasPrefix("/"), !first[1].hasPrefix("//"),
              let url = URLComponents(string: String(first[1])), url.scheme == nil, url.host == nil, url.fragment == nil else { throw HelperFailure(code: "helper_error", message: "Invalid HTTP request.") }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() where !line.isEmpty {
            guard !line.hasPrefix(" "), !line.hasPrefix("\t"), let colon = line.firstIndex(of: ":") else { throw HelperFailure(code: "helper_error", message: "Malformed HTTP header.") }
            let key = String(line[..<colon]).lowercased()
            guard !key.isEmpty, key.utf8.allSatisfy({ (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }), headers[key] == nil else { throw HelperFailure(code: "helper_error", message: "Duplicate or invalid HTTP header.") }
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            guard !value.contains("\r"), !value.contains("\n") else { throw HelperFailure(code: "helper_error", message: "Invalid header value.") }; headers[key] = value
        }
        guard headers["host"] == helperHost else { throw HelperFailure(code: "invalid_host", message: "Host must be exactly \(helperHost).", status: 403) }
        guard allowedOrigin(headers["origin"] ?? "") else { throw HelperFailure(code: "origin_forbidden", message: "Origin is not allowed.", status: 403) }
        guard headers["transfer-encoding"] == nil, headers["expect"] == nil else { throw HelperFailure(code: "helper_error", message: "Chunked requests and Expect are not supported.") }
        let rawLength = headers["content-length"] ?? "0"
        guard !rawLength.isEmpty, rawLength.utf8.allSatisfy({ (48...57).contains($0) }), let length = Int(rawLength), length >= 0 else { throw HelperFailure(code: "helper_error", message: "Invalid Content-Length.") }
        if first[0] == "POST" && headers["content-length"] == nil { throw HelperFailure(code: "helper_error", message: "Content-Length is required.", status: 411) }
        if first[0] != "POST" && length != 0 { throw HelperFailure(code: "helper_error", message: "Unexpected request body.") }
        var query: [String: String] = [:]
        for item in url.queryItems ?? [] { guard query[item.name] == nil else { throw HelperFailure(code: "helper_error", message: "Duplicate query parameter.") }; query[item.name] = item.value ?? "" }
        return HTTPRequest(method: String(first[0]), path: url.path, query: query, headers: headers, length: length)
    }
}
struct HTTPReply { var status = 200; var data: Any?; var error: HelperFailure?; var operationID: String? }
enum RequestGate { case receive(Operation?); case reply(HTTPReply) }

final class HTTPConnection {
    private let connection: NWConnection, queue = DispatchQueue(label: "cv.focuslab.helper.http.connection")
    private weak var app: WallpaperDaemonDelegate?
    private var buffer = Data(), request: HTTPRequest?, operation: Operation?, file: FileHandle?, fileURL: URL?
    private var received = 0, completed = false
    private var timer: DispatchSourceTimer?
    private let requestID = UUID().uuidString
    var onClose: (() -> Void)?
    init(_ connection: NWConnection, app: WallpaperDaemonDelegate) { self.connection = connection; self.app = app }
    func start() {
        connection.stateUpdateHandler = { [weak self] state in
            if case .failed = state { self?.close(abandoned: true) }; if case .cancelled = state { self?.close(abandoned: true) }
        }
        connection.start(queue: queue)
        let timer = DispatchSource.makeTimerSource(queue: queue); timer.schedule(deadline: .now() + 15)
        timer.setEventHandler { [weak self] in self?.send(HTTPReply(status: 408, error: HelperFailure(code: "helper_error", message: "Request timed out.", status: 408, retryable: true))) }
        timer.resume(); self.timer = timer; receive()
    }
    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self] data, _, done, error in
            guard let self = self, !self.completed else { return }
            do {
                if let data = data, !data.isEmpty { try self.consume(data) }; if self.completed { return }
                if error != nil || done { self.close(abandoned: true); return }; self.receive()
            } catch let failure as HelperFailure { self.send(HTTPReply(status: failure.status, error: failure)) }
            catch { self.send(HTTPReply(status: 500, error: HelperFailure(code: "helper_error", message: "Could not receive request.", status: 500))) }
        }
    }
    private func consume(_ data: Data) throws {
        if request == nil {
            buffer.append(data)
            guard let range = buffer.range(of: Data("\r\n\r\n".utf8)) else {
                if buffer.count > 16 * 1024 { throw HelperFailure(code: "payload_too_large", message: "HTTP headers are too large.", status: 413) }; return
            }
            guard range.lowerBound <= 16 * 1024 else { throw HelperFailure(code: "payload_too_large", message: "HTTP headers are too large.", status: 413) }
            let parsed = try HTTPRequest.parse(buffer.subdata(in: 0..<range.lowerBound)); request = parsed
            guard let app = app else { throw HelperFailure(code: "helper_error", message: "Helper is stopping.", status: 503) }
            switch DispatchQueue.main.sync(execute: { app.gate(parsed) }) {
            case .reply(let reply): send(reply); return
            case .receive(let op):
                operation = op
                if let op = op {
                    let url = privateDir("incoming").appendingPathComponent("\(op.id).part")
                    guard FileManager.default.createFile(atPath: url.path, contents: nil, attributes: [.posixPermissions: 0o600]) else { throw HelperFailure(code: "helper_error", message: "Could not create an upload file.", status: 500) }
                    fileURL = url; file = try FileHandle(forWritingTo: url); DispatchQueue.main.sync { op.file = url }
                }
            }
            let trailing = buffer.subdata(in: range.upperBound..<buffer.count); buffer.removeAll(keepingCapacity: false)
            timer?.schedule(deadline: .now() + 300); try consumeBody(trailing)
        } else { try consumeBody(data) }
    }
    private func consumeBody(_ data: Data) throws {
        guard let request = request else { return }
        if let op = operation, DispatchQueue.main.sync(execute: { op.terminal }) { send(HTTPReply(status: 409, error: HelperFailure(code: "invalid_state", message: "The upload was cancelled.", status: 409), operationID: op.id)); return }
        guard data.count <= request.length - received else { throw HelperFailure(code: "helper_error", message: "Request body exceeds Content-Length.") }; received += data.count
        if let file = file { try file.write(contentsOf: data) } else { buffer.append(data) }
        guard received == request.length else { return }; try file?.close(); file = nil
        guard let app = app else { close(abandoned: true); return }
        let reply = DispatchQueue.main.sync { app.finish(request, operation: operation, body: buffer, file: fileURL) }
        operation = nil; fileURL = nil; send(reply)
    }
    private func send(_ reply: HTTPReply) {
        guard !completed else { return }; completed = true; timer?.cancel(); timer = nil; try? file?.close(); file = nil
        if let op = operation { DispatchQueue.main.async { [weak app] in app?.abandon(op, failure: reply.error) }; operation = nil }
        if let url = fileURL { try? FileManager.default.removeItem(at: url); fileURL = nil }
        var envelope: [String: Any] = ["ok": reply.error == nil, "requestId": requestID]
        if let data = reply.data { envelope["data"] = data }; if let id = reply.operationID { envelope["operationId"] = id }
        if var error = reply.error?.json { error["requestId"] = requestID; envelope["error"] = error }
        let body = reply.status == 204 ? Data() : jsonData(envelope)
        var headers = "HTTP/1.1 \(reply.status) \(reply.status == 200 ? "OK" : reply.status == 202 ? "Accepted" : reply.status == 204 ? "No Content" : "Error")\r\n"
        headers += "Content-Type: application/json; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-FocusLab-Protocol: \(helperProtocol)\r\nVary: Origin, Access-Control-Request-Private-Network\r\n"
        if let origin = request?.origin, !origin.isEmpty, allowedOrigin(origin) {
            headers += "Access-Control-Allow-Origin: \(origin)\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
            headers += "Access-Control-Allow-Headers: Origin, Accept, Authorization, Content-Type, X-FocusLab-Protocol, X-FocusLab-Target, X-FocusLab-Resolution, X-FocusLab-Title, Idempotency-Key, X-FocusLab-Topology-Revision, X-FocusLab-Operation-Id, Access-Control-Request-Private-Network\r\n"
            headers += "Access-Control-Expose-Headers: X-FocusLab-Protocol, X-FocusLab-Operation-Id\r\nAccess-Control-Max-Age: 600\r\n"
            if request?.headers["access-control-request-private-network"]?.lowercased() == "true" { headers += "Access-Control-Allow-Private-Network: true\r\n" }
        }
        if let id = reply.operationID { headers += "X-FocusLab-Operation-Id: \(id)\r\n" }; headers += "\r\n"
        connection.send(content: Data(headers.utf8) + body, completion: .contentProcessed { [weak self] _ in self?.close(abandoned: false) })
    }
    private func close(abandoned: Bool) {
        if abandoned && !completed { completed = true; if let op = operation { DispatchQueue.main.async { [weak app] in app?.abandon(op, failure: nil) } }; operation = nil }
        timer?.cancel(); timer = nil; try? file?.close(); file = nil
        if let url = fileURL { try? FileManager.default.removeItem(at: url); fileURL = nil }
        connection.cancel(); let callback = onClose; onClose = nil; callback?()
    }
}
final class HelperHTTPServer {
    private var listener: NWListener?, connections: [UUID: HTTPConnection] = [:]
    private let queue = DispatchQueue(label: "cv.focuslab.helper.http.listener")
    func start(app: WallpaperDaemonDelegate, onReady: @escaping () -> Void) throws {
        let params = NWParameters.tcp; params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: 47321)
        params.allowLocalEndpointReuse = false; params.includePeerToPeer = false
        let listener = try NWListener(using: params)
        listener.newConnectionHandler = { [weak self, weak app] connection in
            guard let self = self, let app = app, self.connections.count < 16 else { connection.cancel(); return }
            let id = UUID(), session = HTTPConnection(connection, app: app); self.connections[id] = session
            session.onClose = { [weak self] in self?.queue.async { [weak self] in self?.connections.removeValue(forKey: id) } }; session.start()
        }
        listener.stateUpdateHandler = { state in
            if case .ready = state { DispatchQueue.main.async(execute: onReady) }
            if case .failed(let error) = state {
                let occupied = error == NWError.posix(.EADDRINUSE)
                var owner = ""
                if occupied {
                    let process = Process(), pipe = Pipe(); process.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
                    process.arguments = ["-nP", "-iTCP:47321", "-sTCP:LISTEN", "-Fpc"]
                    process.standardOutput = pipe; process.standardError = FileHandle.nullDevice
                    if (try? process.run()) != nil { process.waitUntilExit(); owner = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? "" }
                }
                printJSON(["ok": false, "error": ["code": occupied ? "port_in_use" : "helper_error", "message": occupied ? "Port 47321 is already in use. \(owner.trimmingCharacters(in: .whitespacesAndNewlines))" : "Could not start the loopback listener.", "retryable": true]])
                DispatchQueue.main.async { NSApp.terminate(nil) }
            }
        }
        self.listener = listener; listener.start(queue: queue)
    }
    func stop() { listener?.cancel(); listener = nil }
}

final class PairingChallenge {
    let id = UUID().uuidString, origin: String, expires = Date().addingTimeInterval(120)
    var status = "pending", token: String?, error: HelperFailure?
    init(origin: String) { self.origin = origin }
}

final class WallpaperDaemonDelegate: NSObject, NSApplicationDelegate {
    private let credentials: PairingStore
    private let server = HelperHTTPServer()
    private var assignments: [String: Assignment] = [:], slots: [String: DesktopPlayerSlot] = [:], operations: [String: Operation] = [:]
    private var stagedSlots: [String: [String: DesktopPlayerSlot]] = [:]
    private var operationOrder: [String] = [], activeID: String?, stateRevision = 0, topologyRevision = UUID().uuidString
    private var topologySignature = Data(), updatedAt = now(), statusItem: NSStatusItem?, signals: [DispatchSourceSignal] = []
    private var challenge: PairingChallenge?, pairingPanel: NSWindow?, pairingLabel: NSTextField?, challengeTimer: Timer?
    private let modelURL = appSupportDir().appendingPathComponent("helper-model-v1.json")
    init(credentials: PairingStore = PairingStore()) { self.credentials = credentials; super.init() }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory); topologySignature = jsonData(displayInfos())
        do { try server.start(app: self) { [weak self] in self?.listenerReady() } } catch {
            printJSON(["ok": false, "error": ["code": "port_in_use", "message": "Could not bind 127.0.0.1:47321.", "retryable": true]])
            NSApp.terminate(nil); return
        }
    }
    private func listenerReady() {
        // A conflicting process must fail before restoring any media or changing the menu/model.
        restoreModel(); setupObservers(); setupMenu()
        for sig in [SIGTERM, SIGINT] {
            signal(sig, SIG_IGN); let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { NSApp.terminate(nil) }; source.resume(); signals.append(source)
        }
        try? "\(getpid())\n".write(to: appSupportDir().appendingPathComponent("daemon.pid"), atomically: true, encoding: .utf8)
        if CommandLine.arguments.contains("--daemon") { legacyReload() }; changed()
    }
    func applicationWillTerminate(_ notification: Notification) {
        if let pending = challenge, pending.status == "pending" { pending.status = "denied" }
        clearPairing()
        server.stop(); for slot in slots.values { slot.tearDown() }
        for op in operations.values where !op.terminal { if let file = op.file { try? FileManager.default.removeItem(at: file) } }
        let url = appSupportDir().appendingPathComponent("daemon.pid")
        if (try? String(contentsOf: url, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)) == String(getpid()) { try? FileManager.default.removeItem(at: url) }
    }
    func application(_ application: NSApplication, open urls: [URL]) {
        // Wake-only. URI queries and fragments cannot reach pairing or control.
        if urls.contains(where: validWakeURL) { rebuildMenu() }
    }
    func application(_ sender: NSApplication, openFiles filenames: [String]) {
        if let filename = filenames.first { importLocalFile(URL(fileURLWithPath: filename)) }
        sender.reply(toOpenOrPrint: .success)
    }
    private func setupObservers() {
        NotificationCenter.default.addObserver(self, selector: #selector(screenChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(legacyControl(_:)), name: controlNotification, object: nil)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(legacyReload), name: reloadNotification, object: nil)
    }
    private func applyUserPlayback() {
        for (id, slot) in slots { if assignments[id]?.paused == true { slot.player.pause() } else { slot.player.play() } }; changed()
    }
    @objc private func screenChanged() {
        let signature = jsonData(displayInfos()); guard signature != topologySignature else { return }
        topologySignature = signature; topologyRevision = UUID().uuidString
        let pendingStaged = stagedSlots
        stagedSlots.removeAll()
        pendingStaged.values.forEach { $0.values.forEach { $0.tearDown() } }
        for id in pendingStaged.keys {
            if let operation = operations[id], !operation.terminal {
                abandon(operation, failure: HelperFailure(code: "display_topology_changed", message: "Displays changed before playback could start.", status: 409, retryable: true))
            }
        }
        let connected = Set(NSScreen.screens.map(displayID))
        for id in Array(slots.keys) where !connected.contains(id) { slots.removeValue(forKey: id)?.tearDown() }
        for screen in NSScreen.screens {
            let id = displayID(screen)
            if let slot = slots[id] { slot.updateFrame(screen) }
            else if let assignment = assignments[id], assignment.mode == "live", assignment.lastError == nil { makeSlot(screen: screen, assignment: assignment) }
        }; changed()
    }
    private func makeSlot(screen: NSScreen, assignment: Assignment) {
        let id = displayID(screen)
        guard FileManager.default.fileExists(atPath: assignment.path) else { assignments[id]?.lastError = "The saved video is missing."; return }
        let expectedPath = assignment.path
        let slot = DesktopPlayerSlot(screen: screen, videoURL: URL(fileURLWithPath: assignment.path)) { [weak self] message in
            guard let self = self, self.assignments[id]?.path == expectedPath else { return }
            self.assignments[id]?.lastError = message; self.slots.removeValue(forKey: id)?.tearDown(); self.changed()
        }
        slots.removeValue(forKey: id)?.tearDown(); slots[id] = slot; slot.show(playing: !assignment.paused)
    }
    private func restoreModel() {
        guard let data = try? Data(contentsOf: modelURL), let saved = try? JSONDecoder().decode(SavedModel.self, from: data) else { return }
        stateRevision = saved.revision; assignments = saved.assignments
        if !CommandLine.arguments.contains("--no-restore") {
            for screen in NSScreen.screens { if let assignment = assignments[displayID(screen)], assignment.mode == "live" { makeSlot(screen: screen, assignment: assignment) } }
        } else { assignments = [:] }
    }
    private func changed() {
        stateRevision += 1; updatedAt = now()
        if let data = try? JSONEncoder().encode(SavedModel(revision: stateRevision, assignments: assignments)) { try? data.write(to: modelURL, options: .atomic) }
        try? jsonData(legacyStatus()).write(to: appSupportDir().appendingPathComponent("state.json"), options: .atomic); rebuildMenu()
    }
    private func state(for id: String) -> String {
        if let error = assignments[id]?.lastError, !error.isEmpty { return "error" }
        if slots[id] != nil { return assignments[id]?.paused == true ? "paused" : "running" }; return "idle"
    }
    private func globalState() -> String {
        if let id = activeID, let op = operations[id], !op.terminal {
            if op.kind == "control", op.action == "stop" { return "stopping" }
            return op.state == "uploading" ? "uploading" : "applying"
        }
        let states = NSScreen.screens.map { state(for: displayID($0)) }
        if states.contains("error") { return "error" }; if states.contains("running") { return "running" }; if states.contains("paused") { return "paused" }; return "idle"
    }
    func status(origin: String) -> [String: Any] {
        let displays = displayInfos().map { info -> [String: Any] in
            var display = info; let id = info["id"] as! String
            display["state"] = state(for: id); display["lastError"] = assignments[id]?.lastError as Any? ?? NSNull()
            if let slot = slots[id] {
                let seconds = CMTimeGetSeconds(slot.player.currentTime())
                display["playbackTime"] = seconds.isFinite ? seconds : 0
                display["playbackRate"] = slot.player.rate
                display["mounted"] = slot.window.isVisible
            }
            if let assignment = assignments[id] { display["mode"] = assignment.mode; display["resolution"] = assignment.resolution; display["presetTitle"] = assignment.presetTitle }; return display
        }
        return ["protocol": helperProtocol, "version": helperVersion, "platform": "darwin", "paired": credentials.token(for: origin) != nil,
                "state": globalState(), "stateRevision": stateRevision, "displayTopologyRevision": topologyRevision, "updatedAt": updatedAt,
                "displays": displays, "activeOperation": activeID as Any? ?? NSNull()]
    }
    private func legacyStatus() -> [String: Any] {
        let active = assignments.sorted(by: { $0.key < $1.key }).first { $0.value.mode == "live" }, assignment = assignments.sorted(by: { $0.key < $1.key }).first { $0.value.mode == "live" }?.value
        return ["running": !slots.isEmpty, "paused": !slots.isEmpty && !slots.keys.contains(where: { state(for: $0) == "running" }),
                "resolution": assignment?.resolution ?? "", "presetTitle": assignment?.presetTitle ?? "", "target": assignments.count > 1 ? "all" : active?.key ?? "all",
                "videoPath": assignment?.path ?? "", "updatedAt": Date().timeIntervalSince1970 * 1000, "pid": getpid()]
    }
    private func authenticate(_ request: HTTPRequest) throws {
        guard let token = credentials.token(for: request.origin), request.headers["authorization"].map({ secureEqual($0, "Bearer \(token)") }) == true else { throw HelperFailure(code: "unauthorized", message: "Pair this origin with the desktop helper.", status: 401) }
    }
    private func normalizedRequest(_ original: HTTPRequest) -> HTTPRequest {
        var request = original
        if original.origin.isEmpty, let authorization = original.headers["authorization"], let origin = credentials.origin(for: authorization) {
            request.headers["origin"] = origin
        }
        return request
    }
    private func mutationCheck(_ request: HTTPRequest) throws {
        guard let key = request.headers["idempotency-key"], (8...128).contains(key.count), key.utf8.allSatisfy({ (33...126).contains($0) }) else { throw HelperFailure(code: "invalid_state", message: "A valid Idempotency-Key is required.") }
        guard request.headers["x-focuslab-topology-revision"] == topologyRevision else { throw HelperFailure(code: "display_topology_changed", message: "Refresh display status before retrying.", status: 409, retryable: true) }
    }
    func gate(_ original: HTTPRequest) -> RequestGate {
        let request = normalizedRequest(original)
        do {
            if request.method == "OPTIONS" {
                guard ["GET", "POST"].contains(request.headers["access-control-request-method"] ?? "") else { throw HelperFailure(code: "origin_forbidden", message: "Invalid preflight method.", status: 403) }
                let allowed = Set(["origin", "accept", "authorization", "content-type", "x-focuslab-protocol", "x-focuslab-target", "x-focuslab-resolution", "x-focuslab-title", "idempotency-key", "x-focuslab-topology-revision", "x-focuslab-operation-id", "access-control-request-private-network"])
                let wanted = (request.headers["access-control-request-headers"] ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
                guard wanted.allSatisfy({ allowed.contains($0) }) else { throw HelperFailure(code: "origin_forbidden", message: "Invalid preflight headers.", status: 403) }; return .reply(HTTPReply(status: 204))
            }
            if let protocolHeader = request.headers["x-focuslab-protocol"], Int(protocolHeader.split(separator: ".", omittingEmptySubsequences: false).first ?? "") != 1 {
                throw HelperFailure(code: "protocol_version_unsupported", message: "Protocol major version 1 is required.", status: 426)
            }
            let pairStatus = request.method == "GET" && request.path.hasPrefix("/pair/status/")
            let pairCancel = request.method == "POST" && request.path.hasPrefix("/pair/cancel/")
            if (request.method == "GET" && request.path == "/health") || pairStatus || request.method == "POST" && request.path == "/pair/request" {
                guard request.length <= 8 * 1024 else { throw HelperFailure(code: "payload_too_large", message: "Pairing request is too large.", status: 413) }; return .receive(nil)
            }
            if pairCancel { guard request.length <= 8 * 1024 else { throw HelperFailure(code: "payload_too_large", message: "Pairing cancel request is too large.", status: 413) }; return .receive(nil) }
            try authenticate(request); if request.method == "GET" { return .receive(nil) }
            try mutationCheck(request)
            if let kind = ["/wallpaper/static": "static", "/wallpaper/live": "live", "/wallpaper/fallback-frame": "fallback-frame"][request.path] {
                guard request.headers["content-type"]?.lowercased() == (kind == "live" ? "video/mp4" : "image/png"), request.length > 0 else { throw HelperFailure(code: "invalid_media", message: "A raw PNG or H.264 MP4 upload is required.", status: 415) }
                guard request.length <= (kind == "live" ? liveLimit : pngLimit) else { throw HelperFailure(code: "payload_too_large", message: "Upload exceeds the media size limit.", status: 413) }
                if kind == "live" && !["1080p", "4k"].contains(request.query["resolution"] ?? "4k") { throw HelperFailure(code: "invalid_media", message: "Resolution must be 1080p or 4k.") }
                let target = request.query["target"] ?? "all"; _ = try targetScreens(target)
                if let previous = operations.values.first(where: { $0.origin == request.origin && $0.key == request.headers["idempotency-key"] }) {
                    guard previous.fingerprint == request.fingerprint else { throw HelperFailure(code: "invalid_state", message: "Idempotency key was already used for a different request.", status: 409) }; return .reply(HTTPReply(status: 202, data: previous.json, operationID: previous.id))
                }
                guard activeID == nil else { throw HelperFailure(code: "busy", message: "Another wallpaper operation is active.", status: 409, retryable: true) }
                if kind == "fallback-frame" { try validateParent(request.headers["x-focuslab-operation-id"], origin: request.origin, target: target) }
                let op = Operation(kind: kind, request: request, topology: topologyRevision, target: target)
                addOperation(op); op.state = "uploading"; activeID = op.id; changed(); return .receive(op)
            }
            guard request.length <= 8 * 1024 else { throw HelperFailure(code: "payload_too_large", message: "Control request is too large.", status: 413) }; return .receive(nil)
        } catch let failure as HelperFailure { return .reply(HTTPReply(status: failure.status, error: failure)) }
        catch { return .reply(HTTPReply(status: 500, error: HelperFailure(code: "helper_error", message: "Could not accept request.", status: 500))) }
    }
    private func parseBody(_ body: Data) throws -> [String: Any] {
        guard let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { throw HelperFailure(code: "invalid_state", message: "A JSON object is required.") }; return object
    }
    func finish(_ original: HTTPRequest, operation: Operation?, body: Data, file: URL?) -> HTTPReply {
        let request = normalizedRequest(original)
        do {
            if request.method == "GET", request.path == "/health" {
                let paired = credentials.token(for: request.origin) != nil
                if credentials.lastReadError != nil { throw HelperFailure(code: "helper_error", message: "Pairing data could not be read. Check the helper's private application data and retry.", status: 503, retryable: true) }
                return HTTPReply(data: ["ok": true, "protocol": helperProtocol, "version": helperVersion, "platform": "darwin", "paired": paired])
            }
            if request.method == "POST", request.path == "/pair/request" { return try requestPairing(request, body: body) }
            if request.method == "GET", request.path.hasPrefix("/pair/status/") { return try pairingStatus(request) }
            if request.method == "POST", request.path.hasPrefix("/pair/cancel/") { return try cancelPairing(request) }
            try authenticate(request)
            if request.method == "GET", request.path == "/status" { return HTTPReply(data: status(origin: request.origin)) }
            if request.method == "GET", request.path.hasPrefix("/operations/") {
                let id = String(request.path.dropFirst("/operations/".count)); guard let op = operations[id], op.origin == request.origin else { throw HelperFailure(code: "invalid_state", message: "Operation was not found.", status: 404) }; return HTTPReply(data: op.json, operationID: op.id)
            }
            try mutationCheck(request)
            if let op = operation, let file = file {
                guard !op.terminal else { return HTTPReply(status: 202, data: op.json, operationID: op.id) }
                op.file = file; op.state = "applying"; op.updatedAt = now(); changed(); validateAndApply(op); return HTTPReply(status: 202, data: op.json, operationID: op.id)
            }
            if request.path == "/pair/revoke", request.method == "POST" {
                if let id = activeID, let op = operations[id], op.origin == request.origin { abandon(op, failure: nil) }
                try credentials.revoke(request.origin); changed(); return HTTPReply(data: ["revoked": true])
            }
            if request.path == "/pair/revoke-all", request.method == "POST" {
                try credentials.revokeAll(); clearPairing()
                if let id = activeID, let operation = operations[id], !operation.terminal { abandon(operation, failure: nil) }
                changed(); return HTTPReply(data: ["revoked": true])
            }
            if request.path.hasPrefix("/operations/"), request.path.hasSuffix("/cancel"), request.method == "POST" {
                let id = String(request.path.dropFirst("/operations/".count).dropLast("/cancel".count))
                guard let op = operations[id], op.origin == request.origin else { throw HelperFailure(code: "invalid_state", message: "Operation was not found.", status: 404) }
                if !op.terminal { abandon(op, failure: nil) }; return HTTPReply(data: op.json, operationID: op.id)
            }
            if request.path == "/wallpaper/control", request.method == "POST" {
                let json = try parseBody(body)
                guard let action = json["action"] as? String, ["pause", "resume", "stop"].contains(action) else { throw HelperFailure(code: "invalid_state", message: "Control must be pause, resume, or stop.") }
                let target = json["target"] as? String ?? "all"; _ = try targetScreens(target)
                let fingerprint = String(data: jsonData(json), encoding: .utf8) ?? ""
                if let previous = operations.values.first(where: { $0.origin == request.origin && $0.key == request.headers["idempotency-key"] }) {
                    guard previous.fingerprint == request.fingerprint + fingerprint else { throw HelperFailure(code: "invalid_state", message: "Idempotency key was already used.", status: 409) }; return HTTPReply(data: previous.json, operationID: previous.id)
                }
                guard activeID == nil else { throw HelperFailure(code: "busy", message: "Another operation is active.", status: 409, retryable: true) }
                let op = Operation(kind: "control", request: request, topology: topologyRevision, target: target, bodyFingerprint: fingerprint)
                op.action = action; addOperation(op); activeID = op.id; op.state = "applying"; changed()
                do { try control(action, target: target); complete(op) } catch let failure as HelperFailure { abandon(op, failure: failure) }
                return HTTPReply(data: op.json, operationID: op.id)
            }
            throw HelperFailure(code: "invalid_state", message: "Endpoint was not found.", status: 404)
        } catch let failure as HelperFailure { if let op = operation { abandon(op, failure: failure) }; return HTTPReply(status: failure.status, error: failure, operationID: operation?.id) }
        catch { let failure = HelperFailure(code: "helper_error", message: "Request failed.", status: 500); if let op = operation { abandon(op, failure: failure) }; return HTTPReply(status: 500, error: failure) }
    }
    private func addOperation(_ op: Operation) {
        operations[op.id] = op; operationOrder.append(op.id)
        while operationOrder.count > 128 { let id = operationOrder.removeFirst(); if operations[id]?.terminal == true { operations.removeValue(forKey: id) } }
    }
    func abandon(_ op: Operation, failure: HelperFailure?) {
        guard !op.terminal else { return }; op.state = failure == nil ? "cancelled" : "failed"; op.error = failure; op.updatedAt = now()
        stagedSlots.removeValue(forKey: op.id)?.values.forEach { $0.tearDown() }
        if activeID == op.id { activeID = nil }; if let file = op.file { try? FileManager.default.removeItem(at: file); op.file = nil }; changed()
    }
    private func complete(_ op: Operation) { op.state = "completed"; op.updatedAt = now(); op.file = nil; if activeID == op.id { activeID = nil }; changed(); pruneMedia() }
    private func validateParent(_ id: String?, origin: String, target: String) throws {
        guard let id = id, let parent = operations[id], parent.origin == origin, parent.kind == "live", parent.state == "completed" else { throw HelperFailure(code: "invalid_state", message: "Fallback frame requires a completed live operation.", status: 409) }
        guard parent.target == target else { throw HelperFailure(code: "invalid_state", message: "Fallback frame target must exactly match its live operation.", status: 409) }
        guard try targetScreens(target).map(displayID).allSatisfy({ assignments[$0]?.operationID == id && assignments[$0]?.mode == "live" }) else { throw HelperFailure(code: "invalid_state", message: "The live wallpaper was replaced on a selected display.", status: 409) }
    }
    private func validateAndApply(_ op: Operation) {
        guard let file = op.file else { return }; let live = op.kind == "live", resolution = op.resolution
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var failure: HelperFailure?
            do { if live { try validateVideo(file, resolution: resolution) } else { try validatePNG(file) } }
            catch let error as HelperFailure { failure = error }
            catch { failure = HelperFailure(code: "invalid_media", message: "Media could not be decoded.") }
            DispatchQueue.main.async {
                guard let self = self, !op.terminal else { return }; if let failure = failure { self.abandon(op, failure: failure); return }
                do {
                    guard op.topology == self.topologyRevision else { throw HelperFailure(code: "display_topology_changed", message: "Displays changed during upload.", status: 409, retryable: true) }
                    if op.kind == "fallback-frame" { try self.validateParent(op.parentID, origin: op.origin, target: op.target) }
                    let screens = try targetScreens(op.target), destination = privateDir("helper-media").appendingPathComponent("\(op.id).\(live ? "mp4" : "png")")
                    try FileManager.default.moveItem(at: file, to: destination); op.file = destination
                    if live {
                        self.stageLiveSlots(op, screens: screens, videoURL: destination)
                        return
                    } else {
                        try applyDesktopImage(destination, screens: screens)
                        for screen in screens {
                            let id = displayID(screen)
                            if op.kind == "fallback-frame" { self.assignments[id]?.fallbackPath = destination.path }
                            else { self.slots.removeValue(forKey: id)?.tearDown(); self.assignments[id] = Assignment(mode: "static", path: destination.path, resolution: pngResolution(destination), presetTitle: op.title, paused: false, operationID: op.id) }
                        }
                    }; self.complete(op)
                } catch let error as HelperFailure { self.abandon(op, failure: error) }
                catch { self.abandon(op, failure: HelperFailure(code: "helper_error", message: "Could not apply wallpaper.", status: 500)) }
            }
        }
    }
    private func stageLiveSlots(_ op: Operation, screens: [NSScreen], videoURL: URL) {
        guard !op.terminal, op.topology == topologyRevision else {
            abandon(op, failure: HelperFailure(code: "display_topology_changed", message: "Displays changed before playback could start.", status: 409, retryable: true)); return
        }
        var staged: [String: DesktopPlayerSlot] = [:]
        for screen in screens {
            let id = displayID(screen)
            staged[id] = DesktopPlayerSlot(screen: screen, videoURL: videoURL) { [weak self] message in
                guard let self = self, let assignment = self.assignments[id], assignment.path == videoURL.path else { return }
                self.assignments[id]?.lastError = message; self.slots.removeValue(forKey: id)?.tearDown(); self.changed()
            }
        }
        stagedSlots[op.id] = staged
        var pending = Set(staged.keys)
        func finishOne(_ id: String, _ ready: Bool) {
            guard let current = operations[op.id], !current.terminal else { return }
            guard ready else {
                abandon(current, failure: HelperFailure(code: "helper_error", message: "Video decoder did not become ready in time.", status: 504, retryable: true)); return
            }
            pending.remove(id)
            guard pending.isEmpty else { return }
            guard current.topology == topologyRevision else {
                abandon(current, failure: HelperFailure(code: "display_topology_changed", message: "Displays changed before playback could start.", status: 409, retryable: true)); return
            }
            guard let readySlots = stagedSlots.removeValue(forKey: current.id) else { return }
            var oldSlots: [DesktopPlayerSlot] = []
            for screen in screens {
                let display = displayID(screen)
                let old = assignments[display]
                let preservedStatic = NSWorkspace.shared.desktopImageURL(for: screen)?.path ?? (old?.mode == "static" ? old?.path : old?.systemStaticPath)
                assignments[display] = Assignment(mode: "live", path: videoURL.path, resolution: current.resolution, presetTitle: current.title, paused: false, operationID: current.id, systemStaticPath: preservedStatic)
                if let oldSlot = slots[display] { oldSlots.append(oldSlot) }
            }
            for (display, slot) in readySlots { slots[display] = slot; slot.window.alphaValue = 1; slot.show(playing: true) }
            oldSlots.forEach { $0.tearDown() }
            complete(current)
        }
        for (id, slot) in staged {
            slot.prepareForDisplay { ready in finishOne(id, ready) }
        }
    }
    private func control(_ action: String, target: String) throws {
        let screens = try targetScreens(target), liveIDs = try targetScreens(target).map(displayID).filter { assignments[$0]?.mode == "live" }
        if action != "stop" && liveIDs.isEmpty { throw HelperFailure(code: "invalid_state", message: "No live wallpaper is active on the selected displays.", status: 409) }
        for id in liveIDs {
            if action == "stop" {
                slots.removeValue(forKey: id)?.tearDown()
                if let old = assignments[id], let fallback = old.fallbackPath ?? old.systemStaticPath { assignments[id] = Assignment(mode: "static", path: fallback, resolution: old.resolution, presetTitle: old.presetTitle, paused: false, operationID: old.operationID) }
                else { assignments.removeValue(forKey: id) }
            } else {
                assignments[id]?.paused = action == "pause"
                if action == "resume", let screen = screens.first(where: { displayID($0) == id }), slots[id] == nil, var assignment = assignments[id] { assignment.lastError = nil; assignments[id] = assignment; makeSlot(screen: screen, assignment: assignment) }
            }
        }; applyUserPlayback()
    }
    private func pruneMedia() {
        let systemPaths = NSScreen.screens.compactMap { NSWorkspace.shared.desktopImageURL(for: $0)?.path }
        let retained = Set(assignments.values.flatMap { [$0.path, $0.fallbackPath, $0.systemStaticPath].compactMap { $0 } } + systemPaths)
        let files = ((try? FileManager.default.contentsOfDirectory(at: privateDir("helper-media"), includingPropertiesForKeys: [.contentModificationDateKey, .isRegularFileKey, .isSymbolicLinkKey])) ?? []).filter {
            let values = try? $0.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            return values?.isRegularFile == true && values?.isSymbolicLink != true && UUID(uuidString: $0.deletingPathExtension().lastPathComponent) != nil
        }.sorted { ((try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) > ((try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast) }
        let recent = Set(files.filter { !retained.contains($0.path) }.prefix(2).map(\.path))
        for file in files {
            let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            if values?.isRegularFile == true, values?.isSymbolicLink != true,
               !retained.contains(file.path), !recent.contains(file.path), UUID(uuidString: file.deletingPathExtension().lastPathComponent) != nil {
                try? FileManager.default.removeItem(at: file)
            }
        }
    }
    private func requestPairing(_ request: HTTPRequest, body: Data) throws -> HTTPReply {
        _ = try parseBody(body)
        if let challenge = pendingPairing(for: request.origin) {
            presentPairingPanel()
            return HTTPReply(data: ["pairingId": challenge.id, "expiresAt": ISO8601DateFormatter().string(from: challenge.expires)])
        }
        if let challenge = challenge, challenge.status == "pending", challenge.expires > Date() {
            throw HelperFailure(code: "busy", message: "A native pairing request is already open.", status: 409, retryable: true)
        }
        clearPairing(); let challenge = PairingChallenge(origin: request.origin); self.challenge = challenge
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 240), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        panel.title = "FocusLab 桌面小助手"; panel.isReleasedWhenClosed = false; panel.hidesOnDeactivate = false; panel.level = .modalPanel
        // AppKit rejects canJoinAllSpaces + moveToActiveSpace as mutually exclusive.
        // Joining all Spaces also keeps the confirmation on the currently active Space.
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.standardWindowButton(.closeButton)?.target = self; panel.standardWindowButton(.closeButton)?.action = #selector(denyPairing)
        let label = NSTextField(wrappingLabelWithString: "是否允许以下网站控制本机壁纸？\n\n\(request.origin.isEmpty ? "本机应用（无浏览器 Origin）" : request.origin)\n\n点击「允许」即可完成配对。")
        label.frame = NSRect(x: 24, y: 78, width: 412, height: 140); panel.contentView?.addSubview(label); pairingLabel = label
        let deny = NSButton(title: "拒绝", target: self, action: #selector(denyPairing)); deny.frame = NSRect(x: 242, y: 24, width: 88, height: 32); deny.bezelStyle = .rounded; panel.contentView?.addSubview(deny)
        let allow = NSButton(title: "允许", target: self, action: #selector(allowPairing)); allow.frame = NSRect(x: 336, y: 24, width: 100, height: 32); allow.bezelStyle = .rounded; allow.keyEquivalent = "\r"; allow.keyEquivalentModifierMask = []; panel.contentView?.addSubview(allow); panel.defaultButtonCell = allow.cell as? NSButtonCell
        pairingPanel = panel; presentPairingPanel(); rebuildMenu()
        challengeTimer = Timer.scheduledTimer(withTimeInterval: 120, repeats: false) { [weak self] _ in
            guard let self = self, let challenge = self.challenge, challenge.status == "pending" else { return }
            challenge.status = "expired"; self.dismissPairingUI()
        }
        return HTTPReply(data: ["pairingId": challenge.id, "expiresAt": ISO8601DateFormatter().string(from: challenge.expires)])
    }
    private func pendingPairing(for origin: String) -> PairingChallenge? {
        guard let challenge, challenge.status == "pending", challenge.expires > Date(), challenge.origin == origin else { return nil }
        return challenge
    }
    private func presentPairingPanel() {
        guard let panel = pairingPanel else { return }
        if #available(macOS 14.0, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
        panel.center(); panel.orderFrontRegardless(); panel.makeKeyAndOrderFront(nil)
    }
    @objc private func allowPairing() {
        guard let challenge = challenge, challenge.status == "pending", challenge.expires > Date() else { return }
        do { challenge.token = try randomSecret(bytes: 32); challenge.status = "approved"; pairingLabel?.stringValue = "\(challenge.origin)\n\nPairing allowed. Return to the browser to finish connecting."; dismissPairingUI() }
        catch let failure as HelperFailure { challenge.error = failure; challenge.status = "error"; dismissPairingUI() }
        catch { challenge.error = HelperFailure(code: "helper_error", message: "Could not create a pairing token.", status: 500, retryable: true); challenge.status = "error"; dismissPairingUI() }
    }
    @objc private func denyPairing() { if let challenge { challenge.status = "denied" }; dismissPairingUI() }
    private func dismissPairingUI() {
        challengeTimer?.invalidate(); challengeTimer = nil; pairingPanel?.orderOut(nil); pairingPanel?.close(); pairingPanel = nil; pairingLabel = nil; rebuildMenu()
    }
    private func clearPairing() { challenge = nil; dismissPairingUI() }
    private func pairingStatus(_ request: HTTPRequest) throws -> HTTPReply {
        let id = String(request.path.dropFirst("/pair/status/".count))
        guard let challenge = challenge, challenge.id == id, challenge.origin == request.origin else { throw HelperFailure(code: "invalid_state", message: "Pairing request was not found.", status: 404) }
        if challenge.status == "pending" && challenge.expires <= Date() { challenge.status = "expired"; dismissPairingUI() }
        if challenge.status == "approved", let token = challenge.token {
            try credentials.save(token, origin: challenge.origin); challenge.token = nil; challenge.status = "consumed"; dismissPairingUI()
            changed(); return HTTPReply(data: ["status": "approved", "token": token])
        }
        if let error = challenge.error { throw error }
        if challenge.status == "consumed" { return HTTPReply(data: ["status": "approved"]) }
        return HTTPReply(data: ["status": challenge.status])
    }
    private func cancelPairing(_ request: HTTPRequest) throws -> HTTPReply {
        let id = String(request.path.dropFirst("/pair/cancel/".count))
        guard let challenge = challenge, challenge.id == id, challenge.origin == request.origin else { throw HelperFailure(code: "invalid_state", message: "Pairing request was not found.", status: 404) }
        if challenge.status == "pending" { challenge.status = "denied"; dismissPairingUI() }
        clearPairing(); return HTTPReply(data: ["status": "cancelled"])
    }
    private func setupMenu() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "sparkles", accessibilityDescription: "FocusLab Helper"); item.button?.image?.isTemplate = true; item.button?.toolTip = "FocusLab Helper"; statusItem = item; rebuildMenu()
    }
    private func rebuildMenu() {
        guard let item = statusItem else { return }; let menu = NSMenu(), summary = NSMenuItem(title: "FocusLab · \(globalState())", action: nil, keyEquivalent: ""); summary.isEnabled = false
        if let challenge = challenge, challenge.status == "pending", challenge.expires > Date() {
            let origin = challenge.origin.isEmpty ? "本机应用" : challenge.origin
            let allow = NSMenuItem(title: "允许 \(origin) 配对", action: #selector(menuAllowPending), keyEquivalent: "")
            allow.target = self; menu.addItem(allow)
            let focus = NSMenuItem(title: "置顶配对确认窗", action: #selector(menuFocusPairing), keyEquivalent: "")
            focus.target = self; menu.addItem(focus)
            menu.addItem(.separator())
        }
        menu.addItem(summary)
        menu.addItem(.separator())
        for screen in NSScreen.screens {
            let id = displayID(screen), entry = NSMenuItem(title: "\(screen.localizedName) · \(state(for: id))", action: nil, keyEquivalent: "")
            let submenu = NSMenu()
            for (label, action) in [("暂停", "pause"), ("继续", "resume"), ("停止动态壁纸", "stop")] {
                let controlItem = NSMenuItem(title: label, action: #selector(menuDisplayControl(_:)), keyEquivalent: "")
                controlItem.target = self; controlItem.representedObject = ["target": id, "action": action]; submenu.addItem(controlItem)
            }
            entry.submenu = submenu; menu.addItem(entry)
        }
        menu.addItem(.separator())
        for (title, action) in [("Pause live wallpaper", #selector(menuPause)), ("Resume live wallpaper", #selector(menuResume)), ("Stop live wallpaper", #selector(menuStop)), ("导入壁纸文件…", #selector(menuImport)), ("Revoke all paired websites", #selector(menuRevokeAll)), ("Open FocusLab", #selector(menuOpen)), ("Quit helper", #selector(menuQuit))] { let entry = NSMenuItem(title: title, action: action, keyEquivalent: ""); entry.target = self; menu.addItem(entry) }; item.menu = menu
    }
    @objc private func menuAllowPending() { allowPairing() }
    @objc private func menuFocusPairing() { presentPairingPanel() }
    @objc private func menuImport() {
        let panel = NSOpenPanel(); panel.allowedContentTypes = [.png, .mpeg4Movie]; panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false; panel.prompt = "设为壁纸"
        NSApp.activate(ignoringOtherApps: true)
        if panel.runModal() == .OK, let url = panel.url { importLocalFile(url) }
    }
    private func importLocalFile(_ url: URL) {
        do {
            guard activeID == nil else { throw HelperFailure(code: "busy", message: "Another wallpaper operation is active.", status: 409) }
            let live = url.pathExtension.lowercased() == "mp4"
            let bytes = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard bytes > 0 && bytes <= (live ? liveLimit : pngLimit) else { throw HelperFailure(code: "payload_too_large", message: "The selected file exceeds the size limit.", status: 413) }
            let resolution: String
            if live {
                let track = AVURLAsset(url: url).tracks(withMediaType: .video).first
                resolution = track.map { abs($0.naturalSize.width) < 3000 ? "1080p" : "4k" } ?? "4k"
            } else { resolution = pngResolution(url) }
            let request = HTTPRequest(method: "POST", path: live ? "/wallpaper/live" : "/wallpaper/static", query: ["target": "all", "resolution": resolution, "presetTitle": url.deletingPathExtension().lastPathComponent], headers: ["origin": "native-menu", "idempotency-key": UUID().uuidString], length: bytes)
            let operation = Operation(kind: live ? "live" : "static", request: request, topology: topologyRevision, target: "all")
            let incoming = privateDir("incoming").appendingPathComponent("\(operation.id).part")
            try FileManager.default.copyItem(at: url, to: incoming)
            operation.file = incoming; operation.state = "applying"; addOperation(operation); activeID = operation.id; changed(); validateAndApply(operation)
        } catch {
            let alert = NSAlert(); alert.messageText = "无法导入壁纸"; alert.informativeText = (error as? HelperFailure)?.message ?? "请检查 PNG / H.264 MP4 文件及 16:9 分辨率。"; alert.runModal()
        }
    }
    @objc private func menuPause() { try? control("pause", target: "all") }
    @objc private func menuDisplayControl(_ sender: NSMenuItem) {
        if let values = sender.representedObject as? [String: String], let action = values["action"], let target = values["target"] { try? control(action, target: target) }
    }
    @objc private func menuResume() { try? control("resume", target: "all") }
    @objc private func menuStop() { try? control("stop", target: "all") }
    @objc private func menuRevokeAll() {
        do {
            try credentials.revokeAll(); clearPairing()
            if let id = activeID, let operation = operations[id], !operation.terminal { abandon(operation, failure: nil) }
            changed()
        }
        catch { NSSound.beep() }
    }
    @objc private func menuOpen() { NSWorkspace.shared.open(URL(string: "https://focuslab.cv")!) }
    @objc private func menuQuit() { NSApp.terminate(nil) }
    @objc private func legacyControl(_ notification: Notification) { if let action = notification.object as? String, ["pause", "resume", "stop"].contains(action) { try? control(action, target: "all") } }
    @objc private func legacyReload() {
        guard let data = try? Data(contentsOf: appSupportDir().appendingPathComponent("live-config.json")), let config = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let path = config["videoPath"] as? String, FileManager.default.fileExists(atPath: path), let screens = try? targetScreens(config["target"] as? String ?? "all") else { return }
        for screen in screens {
            let assignment = Assignment(mode: "live", path: path, resolution: config["resolution"] as? String ?? "4k", presetTitle: config["presetTitle"] as? String ?? "", paused: config["paused"] as? Bool ?? false, operationID: "legacy")
            assignments[displayID(screen)] = assignment; makeSlot(screen: screen, assignment: assignment)
        }; changed()
    }
    func protocolSelfTests() {
        let token = String(repeating: "test", count: 12)
        let app = WallpaperDaemonDelegate(credentials: PairingStore(testTokens: ["http://localhost:5173": token]))
        let raw = "GET /status HTTP/1.1\r\nHost: 127.0.0.1:47321\r\nX-FocusLab-Protocol: 1.0\r\nAuthorization: Bearer \(token)"
        let native = try! HTTPRequest.parse(Data(raw.utf8))
        if case .receive = app.gate(native) {} else { preconditionFailure("Native valid bearer rejected") }
        let response = app.finish(native, operation: nil, body: Data(), file: nil)
        precondition(response.status == 200 && response.error == nil)
        precondition((response.data as? [String: Any])?["paired"] as? Bool == true)
        let optionalHeader = raw.replacingOccurrences(of: "\r\nX-FocusLab-Protocol: 1.0", with: "")
        let withoutProtocol = try! HTTPRequest.parse(Data(optionalHeader.utf8))
        if case .receive = app.gate(withoutProtocol) {} else { preconditionFailure("Optional protocol header rejected") }
        var emptyOrigin = native; emptyOrigin.headers["origin"] = ""
        if case .receive = app.gate(emptyOrigin) {} else { preconditionFailure("Empty Origin was not normalized") }
        var wrong = native; wrong.headers["authorization"] = "Bearer wrong"
        if case .reply(let failure) = app.gate(wrong) { precondition(failure.error?.code == "unauthorized") } else { preconditionFailure("Wrong bearer accepted") }
        wrong.headers.removeValue(forKey: "authorization")
        if case .reply(let failure) = app.gate(wrong) { precondition(failure.error?.code == "unauthorized") } else { preconditionFailure("Missing bearer accepted") }
        var browser = native; browser.headers["origin"] = "https://focuslab.cv"
        if case .reply(let failure) = app.gate(browser) { precondition(failure.error?.code == "unauthorized") } else { preconditionFailure("Cross-origin token accepted") }
        let parentRequest = HTTPRequest(method: "POST", path: "/wallpaper/live", query: ["target": "main"], headers: ["origin": "http://localhost:5173", "idempotency-key": "self-test-parent"], length: 1)
        let parent = Operation(kind: "live", request: parentRequest, topology: app.topologyRevision, target: "main")
        parent.state = "completed"; app.operations[parent.id] = parent
        do { try app.validateParent(parent.id, origin: parent.origin, target: "all"); preconditionFailure("Fallback accepted a different display target") }
        catch let failure as HelperFailure { precondition(failure.code == "invalid_state") }
        catch { preconditionFailure("Unexpected fallback validation error") }
        // Sleep/session notifications cannot alter a user's explicit pause intent.
        app.assignments["self-test"] = Assignment(mode: "live", path: "", resolution: "1080p", presetTitle: "", paused: true, operationID: "test")
        app.setupObservers()
        for paused in [true, false] {
            app.assignments["self-test"]?.paused = paused
            for name in [NSWorkspace.willSleepNotification, NSWorkspace.didWakeNotification, NSWorkspace.screensDidSleepNotification,
                         NSWorkspace.screensDidWakeNotification, NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
                NSWorkspace.shared.notificationCenter.post(name: name, object: nil)
            }
            precondition(app.assignments["self-test"]?.paused == paused && app.stateRevision == 0)
        }
        NotificationCenter.default.removeObserver(app); DistributedNotificationCenter.default().removeObserver(app)

        // One-click pairing: approval is polled without a bearer, and the token
        // is returned exactly once. A second poll cannot recover it.
        let pairingApp = WallpaperDaemonDelegate(credentials: PairingStore(testTokens: [:]))
        let pairing = PairingChallenge(origin: "http://localhost:5173"); pairing.status = "approved"; pairing.token = String(repeating: "p", count: 64); pairingApp.challenge = pairing
        let statusRequest = HTTPRequest(method: "GET", path: "/pair/status/\(pairing.id)", query: [:], headers: ["origin": pairing.origin], length: 0)
        let first = try! pairingApp.pairingStatus(statusRequest)
        precondition((first.data as? [String: Any])?["status"] as? String == "approved" && (first.data as? [String: Any])?["token"] as? String == String(repeating: "p", count: 64))
        let second = try! pairingApp.pairingStatus(statusRequest)
        precondition((second.data as? [String: Any])?["status"] as? String == "approved" && (second.data as? [String: Any])?["token"] == nil, "Pairing token was returned more than once")

        // Repeated requests from the same origin reuse the active challenge;
        // a different origin remains the only case that is rejected as busy.
        let pendingApp = WallpaperDaemonDelegate(credentials: PairingStore(testTokens: [:]))
        let pending = PairingChallenge(origin: "https://focuslab.cv")
        pendingApp.challenge = pending
        let repeatedRequest = HTTPRequest(method: "POST", path: "/pair/request", query: [:], headers: ["origin": pending.origin], length: 2)
        let repeated = try! pendingApp.requestPairing(repeatedRequest, body: Data("{}".utf8))
        precondition(repeated.status == 200 && repeated.error == nil)
        precondition((repeated.data as? [String: Any])?["pairingId"] as? String == pending.id, "Same-origin request did not reuse the active pairing ID")
        var conflictingRequest = repeatedRequest
        conflictingRequest.headers["origin"] = "https://www.focuslab.cv"
        do {
            _ = try pendingApp.requestPairing(conflictingRequest, body: Data("{}".utf8))
            preconditionFailure("Different-origin pairing request was not rejected")
        } catch let failure as HelperFailure {
            precondition(failure.code == "busy" && failure.status == 409)
        } catch { preconditionFailure("Different-origin pairing returned unexpected error") }

        // Private file persistence is atomic and leaves no world/group access.
        let testDir = FileManager.default.temporaryDirectory.appendingPathComponent("focuslab-pairing-\(UUID().uuidString)")
        let testFile = testDir.appendingPathComponent("pairing.json")
        let fileStore = PairingStore(testTokens: nil, fileURL: testFile)
        try! fileStore.save("persisted-token", origin: "http://localhost:5173")
        let dirMode = (try? FileManager.default.attributesOfItem(atPath: testDir.path)[.posixPermissions] as? NSNumber)?.uint16Value
        let fileMode = (try? FileManager.default.attributesOfItem(atPath: testFile.path)[.posixPermissions] as? NSNumber)?.uint16Value
        precondition(dirMode == 0o700 && fileMode == 0o600)
        let restored = PairingStore(testTokens: nil, fileURL: testFile)
        precondition(restored.token(for: "http://localhost:5173") == "persisted-token")
        try! restored.revokeAll(); precondition(restored.token(for: "http://localhost:5173") == nil && !FileManager.default.fileExists(atPath: testFile.path))
        try? FileManager.default.removeItem(at: testDir)
    }
}

func validatePNG(_ url: URL) throws {
    let handle = try FileHandle(forReadingFrom: url); defer { try? handle.close() }
    guard try handle.read(upToCount: 8) == Data([137, 80, 78, 71, 13, 10, 26, 10]),
          let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) == 1,
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int,
          (width == 1920 && height == 1080) || (width == 3840 && height == 2160),
          CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary) != nil else {
        throw HelperFailure(code: "invalid_media", message: "Expected a decodable 1920×1080 or 3840×2160 PNG.", status: 415)
    }
}
func pngResolution(_ url: URL) -> String {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] else { return "4k" }
    return properties[kCGImagePropertyPixelWidth] as? Int == 1920 ? "1080p" : "4k"
}
func validateVideo(_ url: URL, resolution: String) throws {
    let handle = try FileHandle(forReadingFrom: url); defer { try? handle.close() }
    let header = try handle.read(upToCount: 12) ?? Data()
    guard header.count == 12, header.subdata(in: 4..<8) == Data("ftyp".utf8) else { throw HelperFailure(code: "invalid_media", message: "Expected an MP4 container.", status: 415) }
    // AVFoundation uses the extension as a format hint; a valid MP4 uploaded as .part
    // otherwise reports zero tracks. A private hard link preserves atomic upload staging.
    let validationURL = url.pathExtension.lowercased() == "mp4" ? url : privateDir("incoming").appendingPathComponent("\(UUID().uuidString).mp4")
    if validationURL != url { try FileManager.default.linkItem(at: url, to: validationURL) }
    defer { if validationURL != url { try? FileManager.default.removeItem(at: validationURL) } }
    let asset = AVURLAsset(url: validationURL)
    guard asset.isPlayable, let track = asset.tracks(withMediaType: .video).first,
          let rawFormat = track.formatDescriptions.first, CMFormatDescriptionGetMediaSubType(rawFormat as! CMFormatDescription) == kCMVideoCodecType_H264 else {
        throw HelperFailure(code: "invalid_media", message: "A playable H.264 video is required.", status: 415)
    }
    let size = track.naturalSize.applying(track.preferredTransform), duration = CMTimeGetSeconds(asset.duration)
    let width = Int(abs(size.width).rounded()), height = Int(abs(size.height).rounded())
    guard duration.isFinite, duration > 0, resolution == "1080p" ? (width == 1920 && height == 1080) : (width == 3840 && height == 2160) else {
        throw HelperFailure(code: "invalid_media", message: "Video must match the selected 16:9 export resolution.", status: 415)
    }
}
func applyDesktopImage(_ url: URL, screens: [NSScreen]) throws {
    let previous = screens.map { (screen: $0, url: NSWorkspace.shared.desktopImageURL(for: $0)) }
    let options: [NSWorkspace.DesktopImageOptionKey: Any] = [.imageScaling: NSImageScaling.scaleProportionallyUpOrDown.rawValue, .allowClipping: true]
    do { for screen in screens { try NSWorkspace.shared.setDesktopImageURL(url, for: screen, options: options) } }
    catch {
        for old in previous { if let original = old.url { try? NSWorkspace.shared.setDesktopImageURL(original, for: old.screen, options: options) } }
        throw HelperFailure(code: "helper_error", message: "macOS could not apply the desktop image.", status: 500)
    }
}
func argument(_ name: String) -> String? {
    let args = CommandLine.arguments; guard let index = args.firstIndex(of: name), index + 1 < args.count else { return nil }; return args[index + 1]
}
func selfTest() {
    precondition(allowedOrigin("https://focuslab.cv")); precondition(allowedOrigin("https://www.focuslab.cv"))
    precondition(allowedOrigin("http://127.0.0.1:5173")); precondition(allowedOrigin("http://localhost:65535"))
    precondition(allowedOrigin(""))
    for origin in ["null", "https://focuslab.cv.evil.test", "https://focuslab.cv/", "https://focuslab.cv:443", "http://localhost:0", "http://localhost:65536", "http://user@localhost:5173", "http://127.1:5173", "http://[::1]:5173"] { precondition(!allowedOrigin(origin), origin) }
    precondition(validWakeURL(URL(string: "focuslab-helper://wake?token=ignored&action=stop")!)); precondition(!validWakeURL(URL(string: "focuslab-helper://apply?path=ignored")!))
    precondition(secureEqual("abcdef", "abcdef")); precondition(!secureEqual("abcdef", "abcdeg"))
    let valid = "GET /health HTTP/1.1\r\nHost: 127.0.0.1:47321\r\nOrigin: https://focuslab.cv\r\nX-FocusLab-Protocol: 1.0"
    precondition((try? HTTPRequest.parse(Data(valid.utf8))) != nil)
    for invalid in [valid + "\r\nHost: evil.test", valid.replacingOccurrences(of: "127.0.0.1:47321", with: "localhost:47321"), valid + "\r\nTransfer-Encoding: chunked", valid + "\r\nContent-Length: -1"] { precondition((try? HTTPRequest.parse(Data(invalid.utf8))) == nil) }
    for origin in ["null", "https://unknown.example"] { precondition((try? HTTPRequest.parse(Data((valid.replacingOccurrences(of: "https://focuslab.cv", with: origin)).utf8))) == nil) }
    WallpaperDaemonDelegate().protocolSelfTests()
    selfTestVideoFixtures()
    printJSON(["ok": true, "tests": "exact origins/host, native valid/wrong/missing bearer, origin-bound tokens, wake-only URI, HTTP framing, same-origin pair/request reuse, cross-origin 409 busy, once-only pairing token and private-file revoke, sleep/session cannot change manual playback, .part H.264 validation and alias cleanup"])
}

func selfTestVideoFixtures() {
    let fixtureDir = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent(".studio-runtime/phase2-mac", isDirectory: true)
    let fixtures: [(String, String)] = [("1080p.mp4", "1080p"), ("4k.mp4", "4k")]
    guard fixtures.allSatisfy({ FileManager.default.fileExists(atPath: fixtureDir.appendingPathComponent($0.0).path) }) else {
        return
    }
    let incoming = privateDir("incoming")
    for (filename, resolution) in fixtures {
        let part = incoming.appendingPathComponent("self-test-\(UUID().uuidString).part")
        let before = Set((try? FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil).map(\.path)) ?? [])
        do {
            try FileManager.default.copyItem(at: fixtureDir.appendingPathComponent(filename), to: part)
            try validateVideo(part, resolution: resolution)
            let after = Set((try? FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil).map(\.path)) ?? [])
            precondition(after.subtracting(before).subtracting([part.path]).isEmpty, "valid .part alias leaked")
        } catch {
            preconditionFailure("fixture \(filename) failed validation: \(error)")
        }
        try? FileManager.default.removeItem(at: part)
    }
    let invalid = incoming.appendingPathComponent("self-test-\(UUID().uuidString).part")
    let beforeInvalid = Set((try? FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil).map(\.path)) ?? [])
    // A plausible ftyp passes the magic gate, reaches AVFoundation, then fails decode.
    try? Data([0, 0, 0, 24] + Array("ftypisom".utf8) + Array(repeating: UInt8(0), count: 20)).write(to: invalid, options: .atomic)
    do { try validateVideo(invalid, resolution: "1080p"); preconditionFailure("invalid .part media was accepted") }
    catch let failure as HelperFailure { precondition(failure.code == "invalid_media") }
    catch { preconditionFailure("invalid .part returned unexpected error: \(error)") }
    let afterInvalid = Set((try? FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil).map(\.path)) ?? [])
    precondition(afterInvalid.subtracting(beforeInvalid).subtracting([invalid.path]).isEmpty, "invalid .part alias leaked")
    try? FileManager.default.removeItem(at: invalid)
}

let command = CommandLine.arguments.dropFirst().first ?? "--serve"
switch command {
case "--self-test": selfTest()
case "--list-displays": printJSON(displayInfos())
case "--diagnose":
    // Read-only local diagnostic uses the same origin-bound private-file credential and
    // authenticated protocol as the website. The credential is never printed.
    let origin = argument("--origin") ?? "http://127.0.0.1:4173"
    guard allowedOrigin(origin), let token = PairingStore().token(for: origin) else {
        printJSON(["ok": false, "error": "No readable pairing for this origin; pair from the website first."]); exit(1)
    }
    var request = URLRequest(url: URL(string: "http://127.0.0.1:47321/status")!)
    request.timeoutInterval = 4; request.setValue(origin, forHTTPHeaderField: "Origin")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization"); request.setValue(helperProtocol, forHTTPHeaderField: "X-FocusLab-Protocol")
    let finished = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: request) { data, _, error in
        if let data = data, let object = try? JSONSerialization.jsonObject(with: data) { printJSON(object) }
        else { printJSON(["ok": false, "error": error?.localizedDescription ?? "No status response"] ) }
        finished.signal()
    }.resume()
    if finished.wait(timeout: .now() + 5) == .timedOut { printJSON(["ok": false, "error": "Diagnostic request timed out"]); exit(1) }
case "--get-desktop-images": printJSON(NSScreen.screens.map { ["id": displayID($0), "imagePath": NSWorkspace.shared.desktopImageURL(for: $0)?.path ?? ""] })
case "--status":
    let url = appSupportDir().appendingPathComponent("state.json")
    var status = ((try? Data(contentsOf: url)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]) ?? [:]
    if let pid = status["pid"] as? Int32, kill(pid, 0) != 0 { status["running"] = false; status["paused"] = false }; printJSON(status)
case "--pause", "--resume", "--stop", "--reload":
    DistributedNotificationCenter.default().postNotificationName(command == "--reload" ? reloadNotification : controlNotification,
        object: command == "--reload" ? nil : String(command.dropFirst(2)), userInfo: nil, deliverImmediately: true)
    printJSON(["ok": true])
case "--set-static":
    do {
        guard let path = argument("--image") else { throw HelperFailure(code: "invalid_media", message: "--image is required.") }
        let url = URL(fileURLWithPath: path); try validatePNG(url); let screens = try targetScreens(argument("--target") ?? "all"); try applyDesktopImage(url, screens: screens)
        if !CommandLine.arguments.contains("--keep-live") { DistributedNotificationCenter.default().postNotificationName(controlNotification, object: "stop", userInfo: nil, deliverImmediately: true) }
        printJSON(["ok": true, "displays": displayInfos()])
    } catch let error as HelperFailure { printJSON(["ok": false, "error": error.json]); exit(1) }
    catch { printJSON(["ok": false, "error": "Could not apply image."]); exit(1) }
case "--serve", "--daemon":
    let app = NSApplication.shared, delegate = WallpaperDaemonDelegate(); app.delegate = delegate; app.run()
default: printJSON(["ok": false, "error": "Unknown command."]); exit(1)
}
