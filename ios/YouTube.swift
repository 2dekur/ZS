// YouTube Music search and the audio address of a song, asked from the phone itself, as the PC app does from the PC.
// Foundation only: ios/check compiles it on the build machine.
import Foundation

struct Track: Equatable {
    let id: String
    let title: String
    let artist: String
    let seconds: Int
}

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

enum YouTube {
    static let userAgent = "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"

    static func search(_ query: String) async throws -> [Track] {
        let body: [String: Any] = [
            "context": ["client": ["clientName": "WEB_REMIX", "clientVersion": "1.20260707.12.00", "hl": "fr", "gl": "FR"]],
            "query": query,
            "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D", // songs only
        ]
        return parseSearch(try await post("https://music.youtube.com/youtubei/v1/search", body, ["Origin": "https://music.youtube.com"]))
    }

    static func audioURL(_ id: String) async throws -> URL {
        let body: [String: Any] = [
            "context": ["client": [
                "clientName": "IOS_PRODUCER", "clientVersion": "0.147.945", "deviceMake": "Apple", "deviceModel": "iPhone16,2",
                "osName": "iPhone", "osVersion": "18.3.2.22D82", "hl": "fr", "gl": "FR",
            ]],
            "videoId": id, "contentCheckOk": true, "racyCheckOk": true,
        ]
        let json = try await post("https://www.youtube.com/youtubei/v1/player", body, [
            "User-Agent": userAgent, "X-YouTube-Client-Name": "92", "X-YouTube-Client-Version": "0.147.945",
        ]) as? [String: Any]
        // One client, no retry: a refusal (LOGIN_REQUIRED) is shown to the user, not worked around.
        let status = (json?["playabilityStatus"] as? [String: Any])?["status"] as? String
        guard status == "OK" else { throw Failure("YouTube refuse ce titre : \(status ?? "?")") }
        let formats = (json?["streamingData"] as? [String: Any])?["adaptiveFormats"] as? [[String: Any]] ?? []
        guard let address = formats.first(where: { $0["itag"] as? Int == 140 })?["url"] as? String, let url = URL(string: address)
        else { throw Failure("Pas de flux AAC pour ce titre") }
        return url
    }

    /// Every song row of a search answer, in order. A row is "title" / "artist • album • m:ss".
    static func parseSearch(_ node: Any) -> [Track] {
        if let list = node as? [Any] { return list.flatMap(parseSearch) }
        guard let dict = node as? [String: Any] else { return [] }
        guard let row = dict["musicResponsiveListItemRenderer"] as? [String: Any] else { return dict.values.flatMap(parseSearch) }
        let columns = (row["flexColumns"] as? [[String: Any]] ?? []).map { column -> String in
            let text = (column["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"] as? [String: Any]
            return (text?["runs"] as? [[String: Any]] ?? []).compactMap { $0["text"] as? String }.joined()
        }
        guard let id = (row["playlistItemData"] as? [String: Any])?["videoId"] as? String, columns.count > 1 else { return [] }
        let meta = columns[1].components(separatedBy: " • ")
        let seconds = meta.last!.split(separator: ":").reduce(0) { $0 * 60 + (Int($1) ?? 0) }
        return [Track(id: id, title: columns[0], artist: meta[0], seconds: seconds)]
    }

    private static func post(_ address: String, _ body: [String: Any], _ headers: [String: String]) async throws -> Any {
        var request = URLRequest(url: URL(string: address + "?prettyPrint=false")!)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw Failure("YouTube HTTP \(code)") }
        return try JSONSerialization.jsonObject(with: data)
    }
}
