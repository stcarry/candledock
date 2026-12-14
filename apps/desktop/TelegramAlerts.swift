// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import Foundation
import Security

struct TelegramAlerts {
    struct Credentials: Codable {
        let token: String
        let chatID: String

        init(token: String, chatID: String) throws {
            self.token = token.trimmingCharacters(in: .whitespacesAndNewlines)
            self.chatID = chatID.trimmingCharacters(in: .whitespacesAndNewlines)
            guard self.token.range(of: #"^[0-9]{5,20}:[A-Za-z0-9_-]{20,100}$"#, options: .regularExpression) != nil,
                  self.chatID.range(of: #"^(?:-?[0-9]{1,20}|@[A-Za-z0-9_]{5,32})$"#, options: .regularExpression) != nil else {
                throw Failure.invalidCredentials
            }
        }
    }

    enum Failure: LocalizedError {
        case invalidCredentials, missing, keychain, network, rejected(Int), invalidMessage
        var errorDescription: String? {
            switch self {
            case .invalidCredentials: "봇 토큰과 Chat ID 형식을 확인해주세요."
            case .missing: "텔레그램 연결 정보를 먼저 저장해주세요."
            case .keychain: "macOS 키체인에서 텔레그램 설정을 읽거나 저장하지 못했습니다."
            case .network: "텔레그램에 연결하지 못했습니다. 인터넷 연결을 확인해주세요."
            case .rejected(401): "텔레그램이 봇 토큰을 거부했습니다."
            case .rejected(400), .rejected(403): "텔레그램이 전송을 거부했습니다. Chat ID와 봇의 채팅방 권한을 확인해주세요."
            case .rejected(429): "텔레그램 전송 한도에 도달했습니다. 잠시 뒤 다시 시도해주세요."
            case let .rejected(code): "텔레그램 전송 실패 (HTTP \(code))."
            case .invalidMessage: "보낼 메시지의 길이를 확인해주세요."
            }
        }
    }

    private static var item: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "org.candledock.desktop.telegram",
         kSecAttrAccount as String: "alerts"]
    }

    static func save(token: String, chatID: String) throws {
        let value = try JSONEncoder().encode(Credentials(token: token, chatID: chatID))
        let status = SecItemUpdate(item as CFDictionary, [kSecValueData as String: value] as CFDictionary)
        if status == errSecItemNotFound {
            var newItem = item
            newItem[kSecValueData as String] = value
            guard SecItemAdd(newItem as CFDictionary, nil) == errSecSuccess else { throw Failure.keychain }
        } else if status != errSecSuccess {
            throw Failure.keychain
        }
    }

    static func stored() throws -> Credentials? {
        var query = item
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data,
              let credentials = try? JSONDecoder().decode(Credentials.self, from: data) else { throw Failure.keychain }
        return credentials
    }

    static func remove() throws {
        let status = SecItemDelete(item as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure.keychain }
    }

    static func request(_ credentials: Credentials, text: String) throws -> URLRequest {
        guard !text.isEmpty, text.utf16.count <= 4096 else { throw Failure.invalidMessage }
        // Validate again at the outbound boundary, including values decoded from Keychain.
        let checked = try Credentials(token: credentials.token, chatID: credentials.chatID)
        var url = URLComponents()
        url.scheme = "https"
        url.host = "api.telegram.org"
        url.path = "/bot\(checked.token)/sendMessage"
        guard let endpoint = url.url else { throw Failure.invalidCredentials }
        var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["chat_id": checked.chatID, "text": text])
        return request
    }

    static func send(_ text: String) async throws {
        guard let credentials = try stored() else { throw Failure.missing }
        let request = try request(credentials, text: text)
        let data: Data
        let response: URLResponse
        let session = URLSession(configuration: .ephemeral, delegate: RejectRedirects(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            // A URLSession error can contain the token-bearing URL.
            throw Failure.network
        }
        guard let http = response as? HTTPURLResponse else { throw Failure.network }
        let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard http.statusCode == 200 && payload?["ok"] as? Bool == true else {
            throw Failure.rejected(payload?["error_code"] as? Int ?? http.statusCode)
        }
    }
}

nonisolated private final class RejectRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
