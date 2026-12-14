import Foundation

@main struct TelegramAlertsTests {
    static func main() throws {
        let fake = "123456:abcdefghijklmnopqrstuv"
        let credentials = try TelegramAlerts.Credentials(token: fake, chatID: "-1001234567890")
        let request = try TelegramAlerts.request(credentials, text: "가격 도달")
        precondition(request.url?.scheme == "https" && request.url?.host == "api.telegram.org")
        precondition(request.url?.path == "/bot\(fake)/sendMessage" && request.httpMethod == "POST")
        let payload = try JSONSerialization.jsonObject(with: request.httpBody!) as! [String:String]
        precondition(payload == ["chat_id":"-1001234567890","text":"가격 도달"])
        do {
            _ = try TelegramAlerts.Credentials(token: "https://example.com/fake", chatID: "123456")
            fatalError("Invalid token accepted")
        } catch TelegramAlerts.Failure.invalidCredentials {}
        print("Telegram transport request checks passed")
    }
}
