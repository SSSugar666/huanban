import Foundation
import Darwin

@_silgen_name("huanban_process")
func processIdentity(_ pid: Int32, _ path: UnsafeMutablePointer<CChar>, _ capacity: Int32, _ birth: UnsafeMutablePointer<UInt64>) -> Int32
enum ShimError: Error { case rejected }
do {
    guard let file = ProcessInfo.processInfo.environment["CAM_RUNTIME_PLAN"], file.hasPrefix("/"),
          let plan = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: file))) as? [String: Any],
          let node = plan["node"] as? String, node.hasPrefix("/"),
          let entry = plan["entry"] as? String, entry.hasPrefix("/"),
          let appExe = plan["appExe"] as? String else { throw ShimError.rejected }
    var bytes = [CChar](repeating: 0, count: 4096), birth: UInt64 = 0
    let owner = processIdentity(getppid(), &bytes, Int32(bytes.count), &birth) == 1 && String(cString: bytes) == appExe
    if ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true", let events = plan["events"] as? String {
        let record: [String: Any] = ["action": "shim_owner", "result": owner ? "original" : URL(fileURLWithPath: String(cString: bytes)).lastPathComponent,
                                    "appServer": CommandLine.arguments.contains("app-server"),
                                    "startupConfig": CommandLine.arguments.contains("--print-startup-config"), "parentPid": Int(getppid())]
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
