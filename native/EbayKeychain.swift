import Foundation
import Security

// Only this app's single credential item is accessible. Secrets travel via stdin/stdout,
// never command arguments, files, diagnostics, or the application's database.
let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "Japan Treasure Hunter", kSecAttrAccount as String: "ebay-production"]
func output(_ value: Any) {
    if let data = try? JSONSerialization.data(withJSONObject: value) { FileHandle.standardOutput.write(data) }
}
func fail(_ code: OSStatus) -> Never { output(["error": "keychain", "code": Int(code)]); exit(1) }
let operation = CommandLine.arguments.dropFirst().first ?? "status"
if operation == "write" {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count <= 8192,
          let value = try? JSONSerialization.jsonObject(with: input) as? [String: String],
          let clientId = value["clientId"], let clientSecret = value["clientSecret"],
          !clientId.isEmpty, !clientSecret.isEmpty,
          let data = try? JSONSerialization.data(withJSONObject: ["clientId": clientId, "clientSecret": clientSecret]) else { fail(errSecParam) }
    let updated = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    if updated == errSecItemNotFound {
        var add = query; add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let result = SecItemAdd(add as CFDictionary, nil)
        if result != errSecSuccess { fail(result) }
    } else if updated != errSecSuccess { fail(updated) }
    output(["configured": true])
} else if operation == "read" || operation == "status" {
    var lookup = query; lookup[kSecMatchLimit as String] = kSecMatchLimitOne
    lookup[operation == "read" ? kSecReturnData as String : kSecReturnAttributes as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(lookup as CFDictionary, &result)
    if status == errSecItemNotFound { output(["configured": false]); exit(0) }
    if status != errSecSuccess { fail(status) }
    if operation == "read", let data = result as? Data { FileHandle.standardOutput.write(data) }
    else { output(["configured": true]) }
} else { fail(errSecParam) }
