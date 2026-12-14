import Foundation
@main struct MarketAPITests {
    static func main() throws {
        let u = try MarketAPI.endpoint(for:"/api/history?symbol=005930.KS&interval=60m")
        precondition(u.host == "query2.finance.yahoo.com" && u.path == "/v8/finance/chart/005930.KS")
        precondition(URLComponents(url:u,resolvingAgainstBaseURL:false)!.queryItems!.contains(.init(name:"range",value:"2y")))
        for (request,expected) in [
            ("/api/history?symbol=AAPL&interval=60m", "false"),
            ("/api/history?symbol=SPY&interval=60m&extended=1", "true"),
            ("/api/history?symbol=AAPL&interval=1d&extended=1", "false"),
            ("/api/history?symbol=005930.KS&interval=5m&extended=1", "false"),
        ] {
            let url = try MarketAPI.endpoint(for: request)
            precondition(URLComponents(url:url,resolvingAgainstBaseURL:false)!.queryItems!.contains(.init(name:"includePrePost",value:expected)))
        }
        let search = try MarketAPI.endpoint(for:"/api/search?q=%EC%82%BC%EC%84%B1")
        precondition(URLComponents(url:search,resolvingAgainstBaseURL:false)!.queryItems!.contains(.init(name:"q",value:"삼성")))
        for invalid in ["https://example.com", "/api/other", "/api/history?symbol=../../bad", "/api/history?symbol=AAPL&interval=99m"] {
            do { _ = try MarketAPI.endpoint(for:invalid);fatalError("Accepted invalid path: \(invalid)") } catch {}
        }
        print("Native market endpoint tests PASS")
    }
}
