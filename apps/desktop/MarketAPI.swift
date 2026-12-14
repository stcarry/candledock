import Foundation

struct MarketAPI {
    enum RequestError: LocalizedError {
        case invalidRequest
        var errorDescription: String? { tr("지원하지 않는 시세 요청입니다.", "Unsupported market data request.") }
    }
    static func endpoint(for path: String) throws -> URL {
        guard let components = URLComponents(string: path), components.scheme == nil,
              components.host == nil else { throw RequestError.invalidRequest }
        let query = Dictionary((components.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { first, _ in first })
        var endpoint = URLComponents()
        endpoint.scheme = "https"
        endpoint.host = "query2.finance.yahoo.com"
        if components.path == "/api/history" {
            let symbol = (query["symbol"] ?? "").uppercased()
            guard symbol.range(of: "^[A-Z0-9.^=_-]{1,32}$", options: .regularExpression) != nil else { throw RequestError.invalidRequest }
            let interval = query["interval"] ?? "1d"
            let ranges = ["1m":"7d", "5m":"60d", "15m":"60d", "30m":"60d", "60m":"2y", "1d":"10y"]
            guard let range = ranges[interval] else { throw RequestError.invalidRequest }
            let extended = query["extended"] == "1" && interval != "1d" && !symbol.hasSuffix(".KS") && !symbol.hasSuffix(".KQ")
            endpoint.path = "/v8/finance/chart/\(symbol)"
            endpoint.queryItems = [.init(name:"interval", value:interval), .init(name:"range", value:range), .init(name:"includePrePost",value:extended ? "true" : "false")]
        } else if components.path == "/api/search" {
            endpoint.path = "/v1/finance/search"
            endpoint.queryItems = [.init(name:"q",value:String((query["q"] ?? "").prefix(80))), .init(name:"quotesCount",value:"12"), .init(name:"newsCount",value:"0")]
        } else { throw RequestError.invalidRequest }
        guard let url = endpoint.url else { throw RequestError.invalidRequest }
        return url
    }
    static func fetch(path: String) async throws -> [String: Any] {
        let url = try endpoint(for: path)
        var request = URLRequest(url:url, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:20)
        request.setValue("Mozilla/5.0", forHTTPHeaderField:"User-Agent")
        request.setValue("application/json", forHTTPHeaderField:"Accept")
        let requestedAt = Date().timeIntervalSince1970 * 1000
        let (data, response) = try await URLSession.shared.data(for:request)
        guard let http = response as? HTTPURLResponse else { throw RequestError.invalidRequest }
        guard http.statusCode == 200 else {
            return ["status":502, "body":["error":tr("Yahoo 응답 \(http.statusCode)", "Yahoo responded \(http.statusCode)")]]
        }
        let json = try JSONSerialization.jsonObject(with:data)
        return ["status":200, "body":["requestedAt":requestedAt, "data":json]]
    }
}
