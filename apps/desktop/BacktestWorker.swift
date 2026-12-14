import Foundation

/// One isolated process per request. Python serializes storage mutations with a file lock.
/// Files avoid pipe-buffer deadlocks for large backtest responses.
struct BacktestWorker {
    private static var active: [UUID:Process] = [:]
    static func terminateAll() { for process in active.values where process.isRunning { process.terminate() } }
    static func run(_ input: Data, executable: URL, dataDirectory: URL) async throws -> Data {
        guard input.count <= 10_000_000 else { throw failure(tr("백테스트 요청이 너무 큽니다.", "The backtest request is too large.")) }
        let input = try withLanguage(input)
        let folder=FileManager.default.temporaryDirectory.appendingPathComponent("funnest-worker-"+UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        defer { try? FileManager.default.removeItem(at:folder) }
        let request=folder.appendingPathComponent("request.json"),response=folder.appendingPathComponent("response.json"),errors=folder.appendingPathComponent("errors.log")
        try input.write(to:request)
        FileManager.default.createFile(atPath:response.path,contents:nil)
        FileManager.default.createFile(atPath:errors.path,contents:nil)
        let stdin=try FileHandle(forReadingFrom:request),stdout=try FileHandle(forWritingTo:response),stderr=try FileHandle(forWritingTo:errors)
        defer { try? stdin.close();try? stdout.close();try? stderr.close() }
        let process=Process()
        let identifier=UUID();active[identifier]=process
        defer { active.removeValue(forKey:identifier) }
        process.executableURL=executable
        process.standardInput=stdin;process.standardOutput=stdout;process.standardError=stderr
        var environment=ProcessInfo.processInfo.environment
        environment["FUNNEST_BACKTEST_DATA"]=dataDirectory.path
        environment["MPLCONFIGDIR"]=dataDirectory.appendingPathComponent("matplotlib").path
        environment["PYTHONNOUSERSITE"]="1"
        process.environment=environment
        let timeout=Task {
            try await Task.sleep(for:.seconds(240))
            if process.isRunning { process.terminate() }
        }
        defer { timeout.cancel() }
        let status: Int32 = try await withCheckedThrowingContinuation { continuation in
            process.terminationHandler={ child in continuation.resume(returning:child.terminationStatus) }
            do { try process.run() } catch { continuation.resume(throwing:error) }
        }
        guard status == 0 else {
            let detail=(try? String(contentsOf:errors,encoding:.utf8)) ?? ""
            throw failure(tr("백테스트 엔진 실행에 실패했습니다. ", "The backtest engine failed to run. ")+String(detail.suffix(1600)))
        }
        let attributes=try response.resourceValues(forKeys:[.fileSizeKey])
        guard (attributes.fileSize ?? 0) <= 80_000_000 else { throw failure(tr("결과가 너무 큽니다. 기간이나 종목 수를 줄여주세요.", "The result is too large. Shorten the period or reduce the number of tickers.")) }
        return try Data(contentsOf:response)
    }
    /// Makes sure the JSON written to the Python worker's stdin carries `lang` ("ko" or "en").
    /// The web UI sends it with the message; fall back to the system language when absent.
    private static func withLanguage(_ input: Data) throws -> Data {
        guard var object = try JSONSerialization.jsonObject(with: input) as? [String: Any] else { return input }
        let requested = (object["lang"] as? String)?.lowercased()
        object["lang"] = requested.map { $0.hasPrefix("ko") ? "ko" : "en" } ?? (isKorean ? "ko" : "en")
        return try JSONSerialization.data(withJSONObject: object)
    }
    private static func failure(_ message:String)->NSError { NSError(domain:"BacktestWorker",code:1,userInfo:[NSLocalizedDescriptionKey:message]) }
}
