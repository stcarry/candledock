import Foundation
nonisolated struct NativeFileReader {
    @concurrent static func read(_ url:URL) async throws -> String {
        let limit=10_000_000
        let attributes=try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
        guard attributes.isRegularFile == true,(attributes.fileSize ?? limit+1)<=limit else {
            throw NSError(domain:"Import",code:1,userInfo:[NSLocalizedDescriptionKey:tr("UTF-8 CSV/JSON 파일을 선택해주세요 (최대10MB).", "Please choose a UTF-8 CSV/JSON file (max 10 MB).")])
        }
        let handle=try FileHandle(forReadingFrom:url)
        defer { try? handle.close() }
        var data=Data()
        while data.count<=limit {
            try Task.checkCancellation()
            guard let chunk=try handle.read(upToCount:min(65_536,limit+1-data.count)),!chunk.isEmpty else { break }
            data.append(chunk)
        }
        guard data.count<=limit,let text=String(data:data,encoding:.utf8) else {
            throw NSError(domain:"Import",code:2,userInfo:[NSLocalizedDescriptionKey:tr("UTF-8 CSV/JSON 파일을 선택해주세요 (최대10MB).", "Please choose a UTF-8 CSV/JSON file (max 10 MB).")])
        }
        return text
    }
}
