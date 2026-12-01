import AppKit
import Foundation

final class HuanbanApp: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    let state = NSTextField(labelWithString: "正在检查…")
    let detail = NSTextField(wrappingLabelWithString: "")
    let primary = NSButton(title: "安装并启用", target: nil, action: nil)
    let toggle = NSButton(title: "停用", target: nil, action: nil)
    let remove = NSButton(title: "卸载", target: nil, action: nil)
    var installed = false, enabled = false, busy = false, updateAvailable = false
    var resources: URL { Bundle.main.resourceURL! }
    let errors = [
        "VERIFIED_ORIGINAL_REQUIRED": "未找到兼容的官方客户端，请先安装 Codex 或 ChatGPT 桌面版。",
        "ORIGINAL_RESTART_REQUIRED": "原版正在运行。请正常退出 ChatGPT，再点打开。当前任务不会被强制关闭。",
        "ORIGINAL_SESSION_PRESERVED": "已保留当前原版会话，请正常退出后重新打开。",
        "NORMAL_RESTART_DECLINED": "原版尚未正常退出，请处理原版提示后重试。",
        "RUNTIME_ATTACHMENT_UNCONFIRMED": "账号菜单尚未连接。原版窗口已保留，请稍后重试。",
        "CODEX_VERSION_INCOMPATIBLE": "当前原版的账号接口不兼容，未进行接入。",
        "LOGIN_STARTUP_FAILED": "登录启动未登记成功，请重新启用。",
        "COMPANION_STARTUP_UNCONFIRMED": "登录启动已登记，但后台尚未确认运行。请在系统设置的登录项中检查换班，再刷新状态。",
        "UNOWNED_APPLICATION": "目标位置存在其他应用，未覆盖，请检查 ~/Applications/Huanban.app。"
    ]
    func label(_ text: String, _ size: CGFloat, _ weight: NSFont.Weight = .regular) -> NSTextField {
        let view = NSTextField(labelWithString: text)
        view.font = .systemFont(ofSize: size, weight: weight)
        view.textColor = NSColor(calibratedRed: 0.09, green: 0.13, blue: 0.21, alpha: 1)
        return view
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 450), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "换班"; window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: .aqua)
        window.backgroundColor = NSColor(calibratedRed: 0.97, green: 0.98, blue: 1, alpha: 1)
        let content = window.contentView!
        content.wantsLayer = true; content.layer?.backgroundColor = window.backgroundColor.cgColor
        let image = NSImageView(frame: NSRect(x: 36, y: 335, width: 64, height: 64))
        image.image = NSImage(contentsOf: resources.appendingPathComponent("huanban.png")); image.imageScaling = .scaleProportionallyUpOrDown
        content.addSubview(image)
        let title = label("换班", 30, .bold); title.frame = NSRect(x: 118, y: 365, width: 300, height: 40); content.addSubview(title)
        let subtitle = label("Codex 账号切换", 13); subtitle.textColor = .secondaryLabelColor; subtitle.frame = NSRect(x: 120, y: 337, width: 300, height: 25); content.addSubview(subtitle)
        let card = NSView(frame: NSRect(x: 32, y: 138, width: 536, height: 170)); card.wantsLayer = true; card.layer?.backgroundColor = NSColor.white.cgColor; card.layer?.cornerRadius = 16
        content.addSubview(card)
        state.font = .systemFont(ofSize: 23, weight: .bold); state.frame = NSRect(x: 56, y: 249, width: 490, height: 34); content.addSubview(state)
        detail.font = .systemFont(ofSize: 13); detail.textColor = NSColor(calibratedRed: 0.28, green: 0.33, blue: 0.41, alpha: 1); detail.frame = NSRect(x: 57, y: 158, width: 488, height: 75); content.addSubview(detail)
        primary.frame = NSRect(x: 32, y: 75, width: 536, height: 44); primary.bezelStyle = .rounded; primary.controlSize = .large; primary.font = .systemFont(ofSize: 15, weight: .semibold); primary.bezelColor = .systemIndigo; primary.contentTintColor = .white; primary.target = self; primary.action = #selector(open); content.addSubview(primary)
        toggle.frame = NSRect(x: 28, y: 25, width: 125, height: 30); toggle.bezelStyle = .inline; toggle.target = self; toggle.action = #selector(changeEnabled); content.addSubview(toggle)
        remove.frame = NSRect(x: 452, y: 25, width: 120, height: 30); remove.bezelStyle = .inline; remove.target = self; remove.action = #selector(uninstall); content.addSubview(remove)
        let refreshButton = NSButton(title: "刷新状态", target: self, action: #selector(refresh)); refreshButton.frame = NSRect(x: 242, y: 25, width: 120, height: 30); refreshButton.bezelStyle = .inline; content.addSubview(refreshButton)
        window.center(); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        refresh()
    }
    func command(_ action: String, completion: @escaping ([String: Any]) -> Void) {
        if busy { return }
        busy = true; primary.isEnabled = false; toggle.isEnabled = false; remove.isEnabled = false
        DispatchQueue.global(qos: .userInitiated).async {
            var result: [String: Any] = ["ok": false, "code": "CONTROL_UNAVAILABLE"]
            let task = Process(), pipe = Pipe()
            task.executableURL = self.resources.appendingPathComponent("runtime/node")
            task.arguments = [self.resources.appendingPathComponent("src/macos-lifecycle.cjs").path, action]
            var env = ProcessInfo.processInfo.environment
            for key in ["NODE_OPTIONS", "NODE_PATH", "CAM_RUNTIME_PLAN", "CAM_RUNTIME_UI_OWNER", "CODEX_CLI_PATH"] { env.removeValue(forKey: key) }
            task.environment = env; task.standardOutput = pipe; task.standardError = FileHandle.nullDevice
            do {
                try task.run()
                let timer = DispatchWorkItem { if task.isRunning { task.terminate() } }
                DispatchQueue.global().asyncAfter(deadline: .now() + 70, execute: timer)
                let data = pipe.fileHandleForReading.readDataToEndOfFile(); task.waitUntilExit(); timer.cancel()
                if data.count < 65536, let value = try JSONSerialization.jsonObject(with: data) as? [String: Any] { result = value }
            } catch {}
            let finalResult = result
            DispatchQueue.main.async {
                self.busy = false; self.primary.isEnabled = true; self.toggle.isEnabled = true; self.remove.isEnabled = true
                completion(finalResult)
            }
        }
    }
    func show(_ result: [String: Any]) {
        if result["ok"] as? Bool != true {
            state.stringValue = "未完成"; state.textColor = .systemOrange
            detail.stringValue = errors[result["code"] as? String ?? ""] ?? "操作未完成，请刷新状态后重试。错误：\(result["code"] as? String ?? "UNKNOWN")"
            return
        }
        installed = result["installed"] as? Bool ?? installed; enabled = result["enabled"] as? Bool ?? enabled
        updateAvailable = result["updateAvailable"] as? Bool ?? false
        state.stringValue = installed ? (enabled ? "已启用" : "已停用") : "准备安装"
        state.textColor = enabled ? .systemGreen : .labelColor
        detail.stringValue = installed ? "后台助手：\(result["running"] as? Bool == true ? "运行中" : "未运行")\n安装版本：\(result["version"] as? String ?? "—")\n关闭此窗口不会退出后台；停用和卸载保留账号数据。" : "安装到当前用户的 Applications 文件夹。\n添加和切换账号在原版头像菜单中完成。\nmacOS 开发预览版，尚未签名和公证。"
        primary.title = updateAvailable ? "安装更新" : installed ? (enabled ? "打开 ChatGPT →" : "启用换班") : "安装并启用"
        toggle.title = enabled ? "停用并退出后台" : "启用后台"; toggle.isHidden = !installed; remove.isHidden = !installed
    }
    @objc func refresh() { command("--status") { self.show($0) } }
    @objc func open() {
        let action = !installed || updateAvailable ? "--install" : enabled ? "--open" : "--enable"
        state.stringValue = action == "--open" ? "正在打开…" : "正在处理…"
        command(action) { result in
            if result["ok"] as? Bool == true && action == "--install" {
                let destination = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Huanban.app")
                if Bundle.main.bundleURL.standardizedFileURL != destination.standardizedFileURL {
                    let config = NSWorkspace.OpenConfiguration(); config.createsNewApplicationInstance = true
                    NSWorkspace.shared.openApplication(at: destination, configuration: config) { _, error in
                        DispatchQueue.main.async { if error == nil { NSApp.terminate(nil) } else { self.show(result) } }
                    }
                    return
                }
            }
            if result["ok"] as? Bool == true && action == "--open" { self.refresh() } else { self.show(result) }
        }
    }
    @objc func changeEnabled() { command(enabled ? "--disable" : "--enable") { self.show($0) } }
    @objc func uninstall() {
        let alert = NSAlert(); alert.messageText = "卸载换班？"; alert.informativeText = "将移除换班和登录启动项，保留本机加密账号数据。原版应用不会被删除。"; alert.addButton(withTitle: "卸载"); alert.addButton(withTitle: "取消")
        if alert.runModal() == .alertFirstButtonReturn { command("--uninstall") { self.show($0) } }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
let delegate = HuanbanApp()
NSApplication.shared.delegate = delegate
NSApplication.shared.setActivationPolicy(.regular)
if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--self-test" {
    delegate.applicationDidFinishLaunching(Notification(name: NSApplication.didFinishLaunchingNotification))
    let deadline = Date().addingTimeInterval(12)
    while delegate.busy && Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
    RunLoop.current.run(until: Date().addingTimeInterval(0.5))
    delegate.window.displayIfNeeded()
    guard !delegate.busy, let view = delegate.window.contentView,
          let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { exit(1) }
    view.cacheDisplay(in: view.bounds, to: bitmap)
    guard let bytes = bitmap.representation(using: .png, properties: [:]) else { exit(1) }
    do { try bytes.write(to: URL(fileURLWithPath: CommandLine.arguments[2])) } catch { exit(1) }
    print("{\"ok\":true,\"statusWindowRendered\":true,\"originalTouched\":false}")
    exit(0)
}
NSApplication.shared.run()
