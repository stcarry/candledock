import Foundation
@main struct NativeFileTests {
 static func main() async throws {
  let directory=URL(fileURLWithPath:"/private/tmp/funnest-file-tests-\(UUID().uuidString)")
  try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true)
  defer { try? FileManager.default.removeItem(at:directory) }
  let file=directory.appendingPathComponent("valid.csv")
  try "date,action,price,qty\n2026-01-01,BUY,100,1".write(to:file,atomically:true,encoding:.utf8)
  let text=try await NativeFileReader.read(file);precondition(text.contains("BUY"))
  let large=directory.appendingPathComponent("large.csv")
  FileManager.default.createFile(atPath:large.path,contents:nil)
  let handle=try FileHandle(forWritingTo:large);try handle.truncate(atOffset:10_000_001);try handle.close()
  do { _=try await NativeFileReader.read(large);fatalError("oversized file accepted") }catch{}
  try Data([0xff,0xfe,0xff]).write(to:file)
  do { _=try await NativeFileReader.read(file);fatalError("invalid UTF8 accepted") }catch{}
  do { _=try await NativeFileReader.read(directory);fatalError("directory accepted") }catch{}
  print("Native bounded file read tests PASS")
 }
}
