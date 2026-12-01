import Foundation
import Darwin

@_silgen_name("huanban_process")
func processIdentity(_ pid: Int32, _ path: UnsafeMutablePointer<CChar>, _ capacity: Int32, _ birth: UnsafeMutablePointer<UInt64>) -> Int32
@_silgen_name("huanban_parent")
func parentIdentity(_ pid: Int32) -> Int32
func ownsMenu(_ plan: [String: Any]) -> Bool {
    guard let appExe = plan["appExe"] as? String,
          let guiPid = plan["guiPid"] as? Int,
          let created = plan["guiCreated"] as? String else { return false }
    let bundle = URL(fileURLWithPath: appExe).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let helpers = bundle.appendingPathComponent("Contents/Frameworks").path + "/"
    var pid = getppid()
    for _ in 0..<6 {
        var path = [CChar](repeating: 0, count: 4096), birth: UInt64 = 0
        guard processIdentity(pid, &path, Int32(path.count), &birth) == 1 else { return false }
        let executable = String(cString: path)
        if executable == appExe { return Int(pid) == guiPid && String(birth) == created }
        // Electron on Mac starts app-server from a separately named, signed
        // utility app. Only helpers in the already verified original bundle
        // may link this CLI to the exact GUI; Node/tool processes are excluded.
        guard executable.hasPrefix(helpers), executable.contains(".app/Contents/MacOS/") else { return false }
        let next = parentIdentity(pid)
        guard next > 0, next != pid else { return false }
        pid = next
    }
    return false
}
enum ShimError: Error { case rejected }
do {
    if CommandLine.arguments.count == 2 && CommandLine.arguments[1] == "--owner-self-test" {
        var bytes = [CChar](repeating: 0, count: 4096), birth: UInt64 = 0
        let pid = getppid()
        guard processIdentity(pid, &bytes, Int32(bytes.count), &birth) == 1 else { exit(1) }
        var plan: [String: Any] = ["appExe": String(cString: bytes), "guiPid": Int(pid), "guiCreated": String(birth)]
        guard ownsMenu(plan) else { exit(1) }
        plan["guiCreated"] = "1"; guard !ownsMenu(plan) else { exit(1) }
        plan["guiCreated"] = String(birth); plan["guiPid"] = 1; guard !ownsMenu(plan) else { exit(1) }
        plan["guiPid"] = Int(pid); plan["appExe"] = "/Applications/Fixture.app/Contents/MacOS/Fixture"
        guard !ownsMenu(plan) else { exit(1) }
        print("{\"ok\":true,\"directParent\":true,\"birthChecked\":true,\"pidChecked\":true,\"toolParentRejected\":true}")
        exit(0)
    }
    guard let file = ProcessInfo.processInfo.environment["CAM_RUNTIME_PLAN"], file.hasPrefix("/"),
          var plan = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: file))) as? [String: Any],
          let node = plan["node"] as? String, node.hasPrefix("/"),
          let entry = plan["entry"] as? String, entry.hasPrefix("/"),
          let appExe = plan["appExe"] as? String, appExe.hasPrefix("/") else { throw ShimError.rejected }
    if CommandLine.arguments.contains("app-server") && !CommandLine.arguments.contains("--print-startup-config") {
        for _ in 0..<20 where plan["guiPid"] == nil {
            Thread.sleep(forTimeInterval: 0.05)
            if let updated = try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: file))) as? [String: Any] { plan = updated }
        }
    }
    var bytes = [CChar](repeating: 0, count: 4096), birth: UInt64 = 0
    _ = processIdentity(getppid(), &bytes, Int32(bytes.count), &birth)
    let owner = ownsMenu(plan)
    if ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true", let events = plan["events"] as? String {
        let record: [String: Any] = ["action": "shim_owner", "result": owner ? "original" : URL(fileURLWithPath: String(cString: bytes)).lastPathComponent,
                                    "appServer": CommandLine.arguments.contains("app-server"),
                                    "startupConfig": CommandLine.arguments.contains("--print-startup-config"), "parentPid": Int(getppid()), "parentPath": String(cString: bytes)]
        if let data = try? JSONSerialization.data(withJSONObject: record),
           let handle = FileHandle(forWritingAtPath: events) {
            handle.seekToEndOfFile(); handle.write(data); handle.write(Data("\n".utf8)); try? handle.close()
        } else if let data = try? JSONSerialization.data(withJSONObject: record) {
            try? (data + Data("\n".utf8)).write(to: URL(fileURLWithPath: events))
        }
    }
    var env = ProcessInfo.processInfo.environment
    env.removeValue(forKey: "NODE_OPTIONS"); env.removeValue(forKey: "NODE_PATH")
    env["CAM_RUNTIME_UI_OWNER"] = owner ? "1" : "0"
    let child = Process()
    child.executableURL = URL(fileURLWithPath: node)
    child.arguments = [entry] + CommandLine.arguments.dropFirst()
    child.environment = env
    child.standardInput = FileHandle.standardInput; child.standardOutput = FileHandle.standardOutput; child.standardError = FileHandle.standardError
    try child.run(); child.waitUntilExit(); exit(child.terminationStatus)
} catch {
    FileHandle.standardError.write(Data("MAC_RUNTIME_SHIM_REJECTED\n".utf8)); exit(1)
}
