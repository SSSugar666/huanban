import Foundation
import Security
import CryptoKit

enum VaultError: Error { case invalid, unavailable }
let header = Data("HUANBAN1".utf8)

func key(create: Bool, service: String, keychain: SecKeychain? = nil) throws -> SymmetricKey {
    var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service, kSecAttrAccount as String: "vault-v1",
        kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
    if let keychain { query[kSecMatchSearchList as String] = [keychain] }
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecSuccess {
        guard let bytes = found as? Data, bytes.count == 32 else { throw VaultError.invalid }
        return SymmetricKey(data: bytes)
    }
    guard status == errSecItemNotFound && create else { throw VaultError.unavailable }
    var bytes = Data(count: 32)
    let randomStatus = bytes.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 32, $0.baseAddress!) }
    guard randomStatus == errSecSuccess else { throw VaultError.unavailable }
    var item: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service, kSecAttrAccount as String: "vault-v1",
        kSecValueData as String: bytes, kSecAttrLabel as String: "Huanban account vault"]
    if let keychain { item[kSecUseKeychain as String] = keychain }
    let added = SecItemAdd(item as CFDictionary, nil)
    if added == errSecDuplicateItem { return try key(create: false, service: service, keychain: keychain) }
    guard added == errSecSuccess else { throw VaultError.unavailable }
    return SymmetricKey(data: bytes)
}

func transform(_ operation: String, _ bytes: Data, service: String, keychain: SecKeychain? = nil) throws -> Data {
    if operation == "protect" {
        let box = try AES.GCM.seal(bytes, using: key(create: true, service: service, keychain: keychain))
        guard let combined = box.combined else { throw VaultError.invalid }
        return header + combined
    }
    guard operation == "unprotect", bytes.starts(with: header) else { throw VaultError.invalid }
    let box = try AES.GCM.SealedBox(combined: bytes.dropFirst(header.count))
    return try AES.GCM.open(box, using: key(create: false, service: service, keychain: keychain))
}

func selfTest() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("huanban-keychain-test-" + UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
    var chain: SecKeychain?
    let password = Data(UUID().uuidString.utf8)
    let status = directory.appendingPathComponent("test.keychain").path.withCString { file in
        password.withUnsafeBytes { SecKeychainCreate(file, UInt32($0.count), $0.baseAddress, false, nil, &chain) }
    }
    defer { if let chain { SecKeychainDelete(chain) }; try? FileManager.default.removeItem(at: directory) }
    guard status == errSecSuccess, let chain else { throw VaultError.unavailable }
    let service = "community.huanban.test." + UUID().uuidString
    let plain = Data("synthetic-keychain-fixture".utf8)
    let cipher = try transform("protect", plain, service: service, keychain: chain)
    guard cipher != plain, try transform("unprotect", cipher, service: service, keychain: chain) == plain else { throw VaultError.invalid }
    guard try transform("protect", plain, service: service, keychain: chain) != cipher else { throw VaultError.invalid }
    var tampered = cipher; tampered[tampered.count - 1] ^= 1
    var rejected = false
    do { _ = try transform("unprotect", tampered, service: service, keychain: chain) } catch { rejected = true }
    guard rejected else { throw VaultError.invalid }
    print("{\"ok\":true,\"keychain\":true,\"roundTrip\":true,\"randomNonce\":true,\"tamperRejected\":true,\"isolatedTestKeychain\":true}")
}

do {
    if CommandLine.arguments == [CommandLine.arguments[0], "--self-test"] { try selfTest() }
    else {
        guard CommandLine.arguments.count == 1 else { throw VaultError.invalid }
        let input = FileHandle.standardInput.readDataToEndOfFile()
        guard input.count <= 12 * 1024 * 1024,
            let request = try JSONSerialization.jsonObject(with: input) as? [String: String],
            let operation = request["operation"], let encoded = request["data"],
            let data = Data(base64Encoded: encoded), data.count <= 8 * 1024 * 1024 else { throw VaultError.invalid }
        let result = try transform(operation, data, service: "community.huanban.vault")
        print(result.base64EncodedString())
    }
} catch {
    FileHandle.standardError.write(Data("VAULT_UNAVAILABLE\n".utf8)); exit(1)
}
