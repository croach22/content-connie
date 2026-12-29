// Face boxes, eye centres and mouth opening for every JPEG in a folder, via macOS Vision.
// Used by reframe.py; prints one JSON object per image. Coordinates are fractions of the
// image with the origin at the TOP-left (Vision's bottom-left origin is flipped here).
import Foundation
import Vision
import AppKit

let dir = CommandLine.arguments[1]
let files = try! FileManager.default.contentsOfDirectory(atPath: dir).filter { $0.hasSuffix(".jpg") && !$0.hasPrefix("._") }.sorted()
func mean(_ pts: [CGPoint]) -> CGPoint {
  CGPoint(x: pts.map { $0.x }.reduce(0, +) / CGFloat(pts.count), y: pts.map { $0.y }.reduce(0, +) / CGFloat(pts.count))
}
for f in files {
  let url = URL(fileURLWithPath: dir).appendingPathComponent(f)
  guard let img = NSImage(contentsOf: url), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
  let req = VNDetectFaceLandmarksRequest()
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
  var faces: [[String: Any]] = []
  for o in req.results ?? [] {
    let b = o.boundingBox
    var face: [String: Any] = ["x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height, "conf": o.confidence]
    if let lm = o.landmarks {
      // landmark points are relative to the box, bottom-left origin
      func abs(_ p: CGPoint) -> [CGFloat] { [b.minX + p.x * b.width, 1 - (b.minY + p.y * b.height)] }
      if let l = lm.leftEye?.normalizedPoints, let r = lm.rightEye?.normalizedPoints, !l.isEmpty, !r.isEmpty {
        face["eye"] = abs(mean(l + r))
      }
      if let lips = lm.innerLips?.normalizedPoints, !lips.isEmpty {
        let ys = lips.map { $0.y }
        face["mouth"] = (ys.max()! - ys.min()!)  // opening as a fraction of face height
      }
    }
    faces.append(face)
  }
  let line: [String: Any] = ["file": f, "faces": faces]
  let data = try! JSONSerialization.data(withJSONObject: line)
  print(String(data: data, encoding: .utf8)!)
}
