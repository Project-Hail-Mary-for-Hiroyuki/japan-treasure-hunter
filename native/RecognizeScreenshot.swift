import Foundation
import Vision
import ImageIO

struct Line: Codable {
    let text: String
    let confidence: Float
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}
struct Output: Codable { let engine: String; let lines: [Line] }
do {
    guard CommandLine.arguments.count == 2 else { throw NSError(domain: "OCR", code: 1) }
    let imageURL = URL(fileURLWithPath: CommandLine.arguments[1])
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ja-JP", "en-US"]
    // 型番を普通の単語へ自動修正しない。
    request.usesLanguageCorrection = false
    request.minimumTextHeight = 0.006
    let handler = VNImageRequestHandler(url: imageURL, options: [:])
    try handler.perform([request])
    let lines = (request.results ?? []).compactMap { observation -> Line? in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let b = observation.boundingBox
        return Line(text: candidate.string, confidence: candidate.confidence,
                    x: b.minX, y: 1 - b.maxY, width: b.width, height: b.height)
    }.sorted { a, b in abs(a.y - b.y) > 0.012 ? a.y < b.y : a.x < b.x }
    let result = Output(engine: "Apple Vision / accurate / ja-JP,en-US", lines: lines)
    FileHandle.standardOutput.write(try JSONEncoder().encode(result))
} catch {
    // 画像のパスや文字内容をログに含めない。
    FileHandle.standardError.write(Data("Screenshot recognition failed\n".utf8))
    exit(1)
}
