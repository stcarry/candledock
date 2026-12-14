import Foundation

/// Fixed public chart endpoints. No credentials, wallet calls, or trading APIs.
struct CryptoAPI {
    enum RequestError: LocalizedError {
        case invalidRequest
        case invalidResponse

        var errorDescription: String? {
            switch self {
            case .invalidRequest: tr("지원하지 않는 가상자산 시세 요청입니다.", "Unsupported crypto market data request.")
            case .invalidResponse: tr("잘못된 가상자산 시세 응답입니다.", "Invalid crypto market data response.")
            }
        }
    }

    static func request(for path: String, requestedAt: Double = Date().timeIntervalSince1970 * 1000) throws -> URLRequest {
        guard path.hasPrefix("/api/crypto/"),
              let components = URLComponents(string: path),
              components.scheme == nil, components.host == nil, components.fragment == nil,
              ["/api/crypto/meta", "/api/crypto/history", "/api/crypto/mark"].contains(components.path)
        else { throw RequestError.invalidRequest }

        let history = components.path == "/api/crypto/history"
        let mark = components.path == "/api/crypto/mark"
        let allowed = history ? ["venue", "symbol", "resolution", "startTime", "endTime"] : mark ? ["venue", "symbol"] : ["venue"]
        var query: [String: String] = [:]
        for item in components.queryItems ?? [] {
            guard allowed.contains(item.name), query[item.name] == nil else { throw RequestError.invalidRequest }
            query[item.name] = item.value ?? ""
        }
        guard let venue = query["venue"], ["binance", "binance-perp", "hyperliquid"].contains(venue) else { throw RequestError.invalidRequest }

        guard !mark || venue == "binance-perp" else { throw RequestError.invalidRequest }

        var intervals: [String: (String, Double)] = [
            "1": ("1m", 60_000), "3": ("3m", 180_000), "5": ("5m", 300_000), "15": ("15m", 900_000),
            "30": ("30m", 1_800_000), "60": ("1h", 3_600_000),
            "240": ("4h", 14_400_000), "1D": ("1d", 86_400_000)
        ]
        if venue == "binance-perp" {
            intervals["1W"] = ("1w", 604_800_000)
            intervals["1M"] = ("1M", 2_592_000_000)
        }
        var symbol = query["symbol"] ?? ""
        var interval = "1d"
        var duration: Double = 86_400_000
        if history || mark {
            if venue != "hyperliquid" { symbol = symbol.uppercased() }
            let pattern = venue != "hyperliquid" ? "^[A-Z0-9]{1,32}$" : "^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$"
            guard symbol.range(of: pattern, options: .regularExpression) != nil else { throw RequestError.invalidRequest }
        }
        if history {
            guard let selected = intervals[query["resolution"] ?? "1D"]
            else { throw RequestError.invalidRequest }
            (interval, duration) = selected
        }

        var bounds: [URLQueryItem] = []
        if query["startTime"] != nil || query["endTime"] != nil {
            guard history, venue != "hyperliquid",
                  let start = query["startTime"], let end = query["endTime"],
                  start.range(of: "^[0-9]{1,15}$", options: .regularExpression) != nil,
                  end.range(of: "^[0-9]{1,15}$", options: .regularExpression) != nil,
                  let first = Double(start), let last = Double(end),
                  last > first, last - first < 1000 * duration
            else { throw RequestError.invalidRequest }
            bounds = [.init(name: "startTime", value: start), .init(name: "endTime", value: end)]
        }

        var endpoint = URLComponents()
        endpoint.scheme = "https"
        if venue == "hyperliquid" {
            endpoint.host = "api.hyperliquid.xyz"
            endpoint.path = "/info"
        } else {
            let perpetual = venue == "binance-perp"
            endpoint.host = perpetual ? "fapi.binance.com" : "api.binance.com"
            let base = perpetual ? "/fapi/v1" : "/api/v3"
            endpoint.path = base + (history ? "/klines" : mark ? "/premiumIndex" : "/exchangeInfo")
            if mark {
                endpoint.queryItems = [.init(name: "symbol", value: symbol)]
            } else if history {
                endpoint.queryItems = [
                    .init(name: "symbol", value: symbol), .init(name: "interval", value: interval),
                    .init(name: "limit", value: "1000")
                ] + bounds
            } else if !perpetual {
                endpoint.queryItems = [.init(name: "permissions", value: "SPOT"), .init(name: "showPermissionSets", value: "false")]
            }
        }
        guard let url = endpoint.url else { throw RequestError.invalidRequest }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if venue == "hyperliquid" {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            // Include the forming candle in the latest 5000-candle provider window.
            let body: [String: Any] = history ? [
                "type": "candleSnapshot",
                "req": ["coin": symbol, "interval": interval,
                        "startTime": max(0, floor(requestedAt / duration) * duration - 4999 * duration),
                        "endTime": floor(requestedAt)]
            ] : ["type": "metaAndAssetCtxs"]
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return request
    }

    static func fetch(path: String) async throws -> [String: Any] {
        let requestedAt = Date().timeIntervalSince1970 * 1000
        let request = try request(for: path, requestedAt: requestedAt)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw RequestError.invalidResponse }
        guard http.statusCode == 200 else {
            let venue = switch request.url?.host {
            case "api.binance.com": "Binance"
            case "fapi.binance.com": tr("Binance 무기한선물", "Binance Perpetual Futures")
            default: "Hyperliquid"
            }
            return ["status": 502, "body": ["error": tr("\(venue) 응답 \(http.statusCode)", "\(venue) responded \(http.statusCode)")]]
        }
        let json = try JSONSerialization.jsonObject(with: data)
        guard json is [Any] || json is [String: Any] else { throw RequestError.invalidResponse }
        if let object = json as? [String: Any], object["error"] != nil || (object["code"] as? Int ?? 0) < 0 {
            throw RequestError.invalidResponse
        }
        return ["status": 200, "body": ["requestedAt": requestedAt, "data": json]]
    }
}
