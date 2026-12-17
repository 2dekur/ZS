// Zsound iOS: ZS recommendation algorithm & listening insights, ported directly from Zsound PC (algo.ts & insights.ts).
// Foundation-only so ios/check compiles and verifies it on macOS before cross-compiling for iOS.
import Foundation

enum AlgoMode: String, CaseIterable, Codable, Identifiable, Sendable {
    case style
    case balanced
    case discover

    var id: String { rawValue }

    var title: String {
        switch self {
        case .style: return "Même style"
        case .balanced: return "Équilibré"
        case .discover: return "Découverte"
        }
    }

    var description: String {
        switch self {
        case .style: return "Reste proche de l'artiste et de tes favoris"
        case .balanced: return "Mélange tes goûts et de nouvelles pépites"
        case .discover: return "Privilégie les artistes que tu ne connais pas"
        }
    }
}

struct PlayRecord: Codable, Hashable, Sendable {
    let track: Track
    let at: Date
    let secs: Int

    var countsAsPlay: Bool {
        secs >= 30 || (track.seconds > 0 && Double(secs) >= Double(track.seconds) * 0.5)
    }
}

struct ListenerProfile: Sendable {
    let likedArtists: Set<String>
    let knownArtists: Set<String>
    let recentIds: Set<String>
    let skippedTracks: [String: Int]
    let skippedArtists: [String: Int]
}

struct WrappedArtistStat: Identifiable, Hashable, Sendable {
    var id: String { name }
    let name: String
    let artistId: String?
    let thumbnail: String
    let minutes: Int
    let plays: Int
}

struct WrappedTrackStat: Identifiable, Hashable, Sendable {
    var id: String { track.id }
    let track: Track
    let plays: Int
    let minutes: Int
}

struct WrappedSummary: Hashable, Sendable {
    let minutes: Int
    let plays: Int
    let distinctArtists: Int
    let artists: [WrappedArtistStat]
    let tracks: [WrappedTrackStat]
    let topHour: Int?
}

enum DayMoment: String, Sendable {
    case morning
    case afternoon
    case evening
    case night

    var titleFR: String {
        switch self {
        case .morning: return "Mix du matin"
        case .afternoon: return "Mix de l'après-midi"
        case .evening: return "Mix de soirée"
        case .night: return "Mix de nuit"
        }
    }

    static func current(for date: Date = Date()) -> DayMoment {
        let h = Calendar.current.component(.hour, from: date)
        if h >= 5 && h < 12 { return .morning }
        if h >= 12 && h < 17 { return .afternoon }
        if h >= 17 && h < 22 { return .evening }
        return .night
    }
}

enum ZSAlgorithm {
    private struct ModeConfig {
        let likedBonus: Double
        let novelty: Double
        let seedArtistMax: Int
        let gap: Int
        let consensus: Double
    }

    private static let configs: [AlgoMode: ModeConfig] = [
        .style: ModeConfig(likedBonus: 0.6, novelty: -0.2, seedArtistMax: 3, gap: 1, consensus: 0.25),
        .balanced: ModeConfig(likedBonus: 0.4, novelty: 0.15, seedArtistMax: 2, gap: 2, consensus: 0.30),
        .discover: ModeConfig(likedBonus: 0.0, novelty: 0.70, seedArtistMax: 1, gap: 4, consensus: 0.15),
    ]

    private static let variantRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"\b(slowed|sped ?up|reverb|nightcore|8d|karaoke|instrumental|acapella|a cappella|bass ?boost(ed)?|1 hour|10 hours)\b"#,
        options: [.caseInsensitive]
    )

    static func primaryArtist(_ track: Track) -> String {
        (track.artist.split(separator: ",").first.map(String.init) ?? track.artist)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
    }

    static func isVariantTitle(_ title: String) -> Bool {
        guard let rx = variantRegex else { return false }
        let ns = title as NSString
        return rx.firstMatch(in: title, range: NSRange(location: 0, length: ns.length)) != nil
    }

    static func trackKey(_ track: Track) -> String {
        var s = track.title
            .lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "en_US_POSIX"))

        if let parenRx = try? NSRegularExpression(pattern: #"\(.*?\)|\[.*?\]"#) {
            s = parenRx.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        if let dashRx = try? NSRegularExpression(pattern: #"\s-\s.*$"#) {
            s = dashRx.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        if let nonAlnumRx = try? NSRegularExpression(pattern: #"[^a-z0-9]+"#) {
            s = nonAlnumRx.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        let cleanTitle = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(cleanTitle)|\(primaryArtist(track))"
    }

    // MARK: - Mix Builder & Smart Shuffle (algo.ts)

    static func buildMix(
        seed: Track,
        radios: [[Track]],
        profile: ListenerProfile,
        mode: AlgoMode,
        limit: Int = 30
    ) -> [Track] {
        let cfg = configs[mode] ?? configs[.balanced]!
        let seedArtist = primaryArtist(seed)
        let seedKey = trackKey(seed)
        let allowVariants = isVariantTitle(seed.title)

        var best: [String: (track: Track, score: Double)] = [:]
        var orderedKeys: [String] = []

        for (r, list) in radios.enumerated() {
            let weight: Double = (r == 0) ? 1.0 : (mode == .style ? 0.45 : mode == .balanced ? 0.80 : 0.90)
            for (rank, t) in list.enumerated() {
                if t.id == seed.id || profile.recentIds.contains(t.id) { continue }
                if !allowVariants && isVariantTitle(t.title) { continue }
                let skipCount = profile.skippedTracks[t.id] ?? 0
                if skipCount >= 2 { continue }
                let key = trackKey(t)
                if key == seedKey { continue }

                let artist = primaryArtist(t)
                var score = weight / (1.0 + Double(rank) * 0.08)
                if profile.likedArtists.contains(artist) { score += cfg.likedBonus }
                if !profile.knownArtists.contains(artist) { score += cfg.novelty }
                score -= 0.8 * Double(skipCount)
                score -= 0.3 * Double(min(3, profile.skippedArtists[artist] ?? 0))

                if let existing = best[key] {
                    best[key] = (existing.track, existing.score + cfg.consensus)
                } else {
                    best[key] = (t, score)
                    orderedKeys.append(key)
                }
            }
        }

        var pool = orderedKeys.compactMap { best[$0] }.sorted { $0.score > $1.score }
        var out: [Track] = []
        var seedArtistCount = 0

        func allowed(_ t: Track) -> Bool {
            primaryArtist(t) != seedArtist || seedArtistCount < cfg.seedArtistMax
        }

        while out.count < limit && !pool.isEmpty {
            let recentArtists = out.suffix(cfg.gap).map(primaryArtist)
            var pickIndex = pool.firstIndex { entry in
                !recentArtists.contains(primaryArtist(entry.track)) && allowed(entry.track)
            }
            if pickIndex == nil {
                pickIndex = pool.firstIndex { allowed($0.track) }
            }
            guard let idx = pickIndex else { break }
            let chosen = pool.remove(at: idx).track
            if primaryArtist(chosen) == seedArtist { seedArtistCount += 1 }
            out.append(chosen)
        }
        return out
    }

    static func pickSeeds(current: Track, liked: [Track], recent: [Track], mode: AlgoMode) -> [Track] {
        let pool = (Array(liked.prefix(20)) + Array(recent.dropFirst().prefix(14))).filter { $0.id != current.id }
        let curArtist = primaryArtist(current)
        let sameArtist = pool.filter { primaryArtist($0) == curArtist }
        let other = pool.filter { primaryArtist($0) != curArtist }

        switch mode {
        case .style:
            return Array((sameArtist + other).prefix(1))
        case .discover:
            return Array(other.shuffled().prefix(2))
        case .balanced:
            return Array((Array(other.prefix(3)) + sameArtist).prefix(2))
        }
    }

    static func interleave<T>(_ base: [T], with extra: [T], every: Int = 4) -> [T] {
        guard every > 0 else { return base }
        var out: [T] = []
        out.reserveCapacity(base.count + extra.count)
        var k = 0
        for (i, item) in base.enumerated() {
            out.append(item)
            if (i + 1) % every == 0 && k < extra.count {
                out.append(extra[k])
                k += 1
            }
        }
        return out
    }

    // MARK: - Listening Insights & Smart Playlists (insights.ts)

    static func localDay(_ date: Date = Date()) -> Int {
        let tzOffset = TimeInterval(TimeZone.current.secondsFromGMT(for: date))
        return Int(floor((date.timeIntervalSince1970 + tzOffset) / 86_400.0))
    }

    static func summarize(log: [PlayRecord], since: Date) -> WrappedSummary {
        let filtered = log.filter { $0.at >= since && $0.countsAsPlay }
        var artistMap: [String: (artistId: String?, thumbnail: String, minutes: Double, plays: Int)] = [:]
        var trackMap: [String: (track: Track, plays: Int, minutes: Double)] = [:]
        var hours = [Int](repeating: 0, count: 24)
        var totalSecs = 0

        for p in filtered {
            totalSecs += p.secs
            let h = Calendar.current.component(.hour, from: p.at)
            if h >= 0 && h < 24 { hours[h] += p.secs }

            let artistName = (p.track.artist.split(separator: ",").first.map(String.init) ?? p.track.artist)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !artistName.isEmpty {
                var a = artistMap[artistName] ?? (p.track.artistId, p.track.thumbnail, 0, 0)
                a.minutes += Double(p.secs) / 60.0
                a.plays += 1
                if a.thumbnail.isEmpty { a.thumbnail = p.track.thumbnail }
                artistMap[artistName] = a
            }

            var t = trackMap[p.track.id] ?? (p.track, 0, 0)
            t.plays += 1
            t.minutes += Double(p.secs) / 60.0
            trackMap[p.track.id] = t
        }

        let mappedArtists: [WrappedArtistStat] = artistMap.map { entry in
            WrappedArtistStat(
                name: entry.key,
                artistId: entry.value.artistId,
                thumbnail: entry.value.thumbnail,
                minutes: Int(entry.value.minutes.rounded()),
                plays: entry.value.plays
            )
        }
        let sortedArtists = mappedArtists.sorted { a, b in
            a.minutes == b.minutes ? a.plays > b.plays : a.minutes > b.minutes
        }
        let artists = Array(sortedArtists.prefix(10))

        let mappedTracks: [WrappedTrackStat] = trackMap.values.map { v in
            WrappedTrackStat(
                track: v.track,
                plays: v.plays,
                minutes: Int(v.minutes.rounded())
            )
        }
        let sortedTracks = mappedTracks.sorted { a, b in
            a.plays == b.plays ? a.minutes > b.minutes : a.plays > b.plays
        }
        let tracks = Array(sortedTracks.prefix(20))

        let maxHourSecs = hours.max() ?? 0
        let topHour = maxHourSecs > 0 ? hours.firstIndex(of: maxHourSecs) : nil

        return WrappedSummary(
            minutes: Int((Double(totalSecs) / 60.0).rounded()),
            plays: filtered.count,
            distinctArtists: artistMap.count,
            artists: artists,
            tracks: tracks,
            topHour: topHour
        )
    }

    static func onRepeat(log: [PlayRecord], now: Date = Date(), limit: Int = 30) -> [Track] {
        let cutoff = now.addingTimeInterval(-30 * 86_400)
        var counts: [String: (track: Track, plays: Int, last: Date)] = [:]
        for p in log where p.at >= cutoff && p.countsAsPlay {
            var c = counts[p.track.id] ?? (p.track, 0, p.at)
            c.plays += 1
            if p.at > c.last { c.last = p.at }
            counts[p.track.id] = c
        }
        let frequent = counts.values.filter { $0.plays >= 3 }
        let sorted = frequent.sorted { a, b in
            a.plays == b.plays ? a.last > b.last : a.plays > b.plays
        }
        return sorted.prefix(limit).map(\.track)
    }

    static func momentTracks(log: [PlayRecord], liked: [Track], now: Date = Date(), limit: Int = 20) -> [Track] {
        let moment = DayMoment.current(for: now)
        let cutoff60 = now.addingTimeInterval(-60 * 86_400)
        let cutoff14 = now.addingTimeInterval(-14 * 86_400)

        var scores: [String: (track: Track, score: Int)] = [:]
        for p in log where p.at >= cutoff60 && p.countsAsPlay && DayMoment.current(for: p.at) == moment {
            var s = scores[p.track.id] ?? (p.track, 0)
            s.score += (p.at >= cutoff14) ? 2 : 1
            scores[p.track.id] = s
        }
        var out = scores.values.sorted { $0.score > $1.score }.prefix(limit).map(\.track)
        for t in liked where out.count < min(limit, 10) && !out.contains(where: { $0.id == t.id }) {
            out.append(t)
        }
        return out
    }

    static func forgottenFavorites(log: [PlayRecord], liked: [Track], now: Date = Date(), limit: Int = 30) -> [Track] {
        let recentCutoff = now.addingTimeInterval(-30 * 86_400)
        var recentIds = Set<String>()
        var allCounts: [String: (track: Track, plays: Int)] = [:]

        for p in log {
            if p.at >= recentCutoff { recentIds.insert(p.track.id) }
            if p.countsAsPlay {
                var c = allCounts[p.track.id] ?? (p.track, 0)
                c.plays += 1
                allCounts[p.track.id] = c
            }
        }

        var pool: [String: (track: Track, score: Int)] = [:]
        for (id, c) in allCounts where c.plays >= 3 {
            pool[id] = (c.track, c.plays)
        }
        for t in liked {
            let prev = pool[t.id]?.score ?? 0
            pool[t.id] = (t, prev + 5)
        }

        let filteredPool = pool.values.filter { !recentIds.contains($0.track.id) }
        let sortedPool = filteredPool.sorted { $0.score > $1.score }
        return sortedPool.prefix(limit).map(\.track)
    }

    static func zsMixSeeds(log: [PlayRecord], liked: [Track], recent: [Track], now: Date = Date(), count: Int = 6) -> [Track] {
        let summary = summarize(log: log, since: now.addingTimeInterval(-30 * 86_400))
        var seeds: [Track] = []
        var usedArtists = Set<String>()

        func add(_ t: Track?) {
            guard let t, seeds.count < count else { return }
            let artist = primaryArtist(t)
            guard !artist.isEmpty, !usedArtists.contains(artist) else { return }
            usedArtists.insert(artist)
            seeds.append(t)
        }

        for a in summary.artists {
            let match = summary.tracks.first {
                ($0.track.artist.split(separator: ",").first.map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) } ?? "") == a.name
            }?.track
            add(match)
        }
        for t in liked + recent {
            add(t)
        }
        return seeds
    }
}
