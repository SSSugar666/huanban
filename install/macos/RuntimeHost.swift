import Foundation
import AppKit
import Darwin

@_silgen_name("huanban_process")
func processIdentity(_ pid: Int32, _ path: UnsafeMutablePointer<CChar>, _ capacity: Int32, _ birth: UnsafeMutablePointer<UInt64>) -> Int32

func identity(_ pid: Int32) throws -> [String: Any] {
    var bytes = [CChar](repeating: 0, count: 4096)
    var birth: UInt64 = 0
    guard processIdentity(pid, &bytes, Int32(bytes.count), &birth) == 1 else { throw HostError.rejected }
    return ["pid": Int(pid), "path": String(cString: bytes), "created": String(birth), "started": Double(birth) / 1000]
}
enum HostError: Error { case rejected }
func verified(_ input: [String: Any]) throws -> (Int32, [String: Any]) {
    guard let number = input["pid"] as? Int, number > 0, number <= Int(Int32.max),
          let expected = input["appExe"] as? String, expected.hasPrefix("/"),
          let created = input["created"] as? String else { throw HostError.rejected }
    let value = try identity(Int32(number))
    guard value["path"] as? String == expected, value["created"] as? String == created else { throw HostError.rejected }
    return (Int32(number), value)
}
func run() throws -> [String: Any] {
    let bytes = FileHandle.standardInput.readDataToEndOfFile()
    guard bytes.count <= 16384,
          let input = try JSONSerialization.jsonObject(with: bytes) as? [String: Any] else { throw HostError.rejected }
    let action = CommandLine.arguments.dropFirst().first ?? ""
    if action == "inspect-process", let pid = input["pid"] as? Int, pid > 0, pid <= Int(Int32.max) {
        return try identity(Int32(pid))
    }
    if action == "inventory", let exe = input["appExe"] as? String {
        let entries = NSWorkspace.shared.runningApplications.compactMap { app -> [String: Any]? in
            guard let value = try? identity(app.processIdentifier), value["path"] as? String == exe else { return nil }
            return value
        }
        return ["processes": entries]
    }
    let (pid, value) = try verified(input)
    if action == "verify-listener" {
        guard let port = input["port"] as? Int, (1024...65535).contains(port) else { throw HostError.rejected }
        let task = Process(), pipe = Pipe()
        task.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        task.arguments = ["-nP", "-iTCP:\(port)", "-sTCP:LISTEN", "-Fpn"]
        task.standardOutput = pipe; task.standardError = FileHandle.nullDevice
        try task.run()
        let output = pipe.fileHandleForReading.readDataToEndOfFile(); task.waitUntilExit()
        guard output.count < 65536, task.terminationStatus == 0,
              let text = String(data: output, encoding: .utf8) else { throw HostError.rejected }
        var owner: Int32 = 0, count = 0
        for line in text.split(separator: "\n") {
            if line.first == "p" { owner = Int32(line.dropFirst()) ?? 0 }
            if line.first == "n" {
                guard owner == pid, line == "n127.0.0.1:\(port)" else { throw HostError.rejected }
                count += 1
            }
        }
        guard count == 1 else { throw HostError.rejected }
        _ = try verified(input)
        return ["verified": true]
    }
    guard let app = NSRunningApplication(processIdentifier: pid) else { throw HostError.rejected }
    if action == "activate" {
        let activated = app.activate(options: [.activateIgnoringOtherApps])
        return ["activated": activated]
    }
    if action == "quit" {
        return ["requested": app.terminate(), "created": value["created"]!]
    }
    throw HostError.rejected
}
do {
    let result = try run()
    let bytes = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
    FileHandle.standardOutput.write(bytes)
} catch {
    FileHandle.standardError.write(Data("MAC_HOST_REJECTED\n".utf8))
    exit(1)
}
