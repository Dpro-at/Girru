import SwiftUI
import UIKit

/// AV18 on the phone: the agent's real round face, read from the computer once per launch
/// (GET /api/agents/:id/avatar/face through the signed chat-page bridge). Agents without a
/// picture, or a picture too big to send, keep their coloured circle.
@MainActor
final class AgentFaces: ObservableObject {
    static let shared = AgentFaces()
    @Published private(set) var pictures: [String: UIImage] = [:]
    private var asked: Set<String> = []
    /// Set by the signed-in app; nil while locked or not paired.
    var send: ((String) async throws -> CommandReply)?

    func load(_ id: String) async {
        guard !asked.contains(id), let send, Self.validId(id) else { return }
        asked.insert(id)
        guard let r = try? await send(try CommandBody.apiCall(method: "GET", path: "/api/agents/\(id)/avatar/face", body: nil, ref: "face-\(id)")),
              r.ok, let answer = r.data as? [String: Any], (answer["status"] as? Int) == 200,
              let body = answer["body"] as? [String: Any], (body["type"] as? String)?.hasPrefix("image/") == true,
              let b64 = body["data"] as? String, let bytes = Data(base64Encoded: b64), let image = UIImage(data: bytes) else {
            asked.remove(id) // try again next time the screen asks
            return
        }
        pictures[id] = Self.crop(image, box: body["box"] as? [String: Any])
    }

    /// AV14 boxes are fractions of the picture: show only the head, like the computer.
    private static func crop(_ image: UIImage, box: [String: Any]?) -> UIImage {
        guard let box, let x = box["x"] as? Double, let y = box["y"] as? Double, let w = box["w"] as? Double, let h = box["h"] as? Double,
              w > 0, h > 0, let cg = image.cgImage else { return image }
        let W = Double(cg.width), H = Double(cg.height)
        let rect = CGRect(x: x * W, y: y * H, width: w * W, height: h * H).integral
        guard let part = cg.cropping(to: rect) else { return image }
        return UIImage(cgImage: part, scale: image.scale, orientation: image.imageOrientation)
    }

    private static func validId(_ id: String) -> Bool {
        id.range(of: "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$", options: .regularExpression) != nil
    }
}
