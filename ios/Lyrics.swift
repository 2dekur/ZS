// Zsound iOS: time-synced and plain lyrics via LRCLIB (Foundation-only for parser-check).
import Foundation

actor LyricsCache {
    private var store: [String: LyricsResult] = [:]
    func get(_ id: String) -> LyricsResult? { store[id] }
    func set(_ id: String, _ value: LyricsResult) {
        if store.count > 120 { store.removeAll(keepingCapacity: true) }
        store[id] = value
    }
}

enum LyricsService {
    private static let cache = LyricsCache()
    private static let userAgent = "Zsound-iOS/0.0.2 (https://github.com/2dekur/ZS)"
    private static let session: URLSession = {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 7
        return URLSession(configuration: cfg)
    }()

    static func fetch(for track: Track) async -> LyricsResult {
        if let hit = await cache.get(track.id) { return hit }

        let artist = track.artist.split(separator: ",").first.map { String($0).trimmingCharacters(in: .whitespaces) } ?? track.artist
        let title = cleanTitle(track.title)

        var syncedRaw: String?
        var plainRaw: String?

        if var comps = URLComponents(string: "https://lrclib.net/api/get") {
            var items = [
                URLQueryItem(name: "artist_name", value: artist),
                URLQueryItem(name: "track_name", value: title),
            ]
            if track.seconds > 0 {
                items.append(URLQueryItem(name: "duration", value: String(track.seconds)))
            }
            comps.queryItems = items
            if let url = comps.url, let json = await getJSON(url) as? [String: Any] {
                syncedRaw = json["syncedLyrics"] as? String
                plainRaw = json["plainLyrics"] as? String
            }
        }

        if (syncedRaw == nil || syncedRaw?.isEmpty == true),
           var comps = URLComponents(string: "https://lrclib.net/api/search") {
            comps.queryItems = [URLQueryItem(name: "q", value: "\(artist) \(title)")]
            if let url = comps.url, let list = await getJSON(url) as? [[String: Any]] {
                let near = list.filter { item in
                    guard track.seconds > 0, let d = item["duration"] as? Double else { return true }
                    return abs(d - Double(track.seconds)) <= 4.5
                }
                syncedRaw = near.compactMap { $0["syncedLyrics"] as? String }.first { !$0.isEmpty }
                if plainRaw == nil || plainRaw?.isEmpty == true {
                    plainRaw = near.compactMap { $0["plainLyrics"] as? String }.first { !$0.isEmpty }
                }
            }
        }

        let parsed = syncedRaw.map(parseLRC).flatMap { $0.isEmpty ? nil : $0 }
        let plain = plainRaw?.trimmingCharacters(in: .whitespacesAndNewlines)
        let result = LyricsResult(
            synced: parsed,
            plain: (plain?.isEmpty == false) ? plain : nil
        )
        await cache.set(track.id, result)
        return result
    }

    static func cleanTitle(_ s: String) -> String {
        var out = s
        if let rx = try? NSRegularExpression(pattern: #"\s*[\(\[][^\)\]]*[\)\]]\s*"#) {
            out = rx.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out), withTemplate: " ")
        }
        if let rx2 = try? NSRegularExpression(pattern: #"\s+-\s+.*$"#) {
            out = rx2.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out), withTemplate: "")
        }
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func parseLRC(_ lrc: String) -> [LyricLine] {
        guard let regex = try? NSRegularExpression(pattern: #"\[(\d+):(\d+(?:\.\d+)?)\]"#),
              let stripRegex = try? NSRegularExpression(pattern: #"\[[^\]]*\]"#)
        else { return [] }

        var rawLines: [(time: Double, text: String)] = []
        let rows = lrc.components(separatedBy: .newlines)
        for row in rows {
            let ns = row as NSString
            let matches = regex.matches(in: row, range: NSRange(location: 0, length: ns.length))
            guard !matches.isEmpty else { continue }
            let cleanText = stripRegex.stringByReplacingMatches(in: row, range: NSRange(location: 0, length: ns.length), withTemplate: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanText.isEmpty else { continue }
            for m in matches {
                let minStr = ns.substring(with: m.range(at: 1))
                let secStr = ns.substring(with: m.range(at: 2))
                if let mins = Double(minStr), let secs = Double(secStr) {
                    rawLines.append((mins * 60.0 + secs, cleanText))
                }
            }
        }
        rawLines.sort { $0.time < $1.time }
        return rawLines.enumerated().map { LyricLine(id: $0.offset, time: $0.element.time, text: $0.element.text) }
    }

    private static func getJSON(_ url: URL) async -> Any? {
        var req = URLRequest(url: url)
        req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        guard let (data, resp) = try? await session.data(for: req),
              (resp as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }
}
