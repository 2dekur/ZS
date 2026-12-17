// Zsound iOS: ZS Spotify-grade recommendation algorithm, taste profile, co-listening graph, Discover Weekly & listening insights.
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

struct SessionContext: Sendable {
    var boostedArtists: Set<String> = []
    var penalizedArtists: Set<String> = []
    var playedIds: Set<String> = []
    var seedArtists: [String] = []
}

struct ArtistAffinityStat: Identifiable, Hashable, Sendable {
    var id: String { name }
    let name: String
    let key: String
    let scorePercent: Int
    let plays: Int
    let completionRate: Double
}

struct MixCluster: Sendable {
    let seed: Track
    let relatedArtistNames: [String]
}

struct ListenerProfile: Sendable {
    let likedArtists: Set<String>
    let knownArtists: Set<String>
    let recentIds: Set<String>
    let skippedTracks: [String: Int]
    let skippedArtists: [String: Int]
    var artistAffinity: [String: Double] = [:]
    var artistGraph: [String: [String: Double]] = [:]
    var momentAffinity: [String: Double] = [:]
    var trackFatigue: [String: Int] = [:]
    var dislikedTrackIds: Set<String> = []
    var session: SessionContext = SessionContext()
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
        let affinityWeight: Double
        let graphWeight: Double
        let likedBonus: Double
        let novelty: Double
        let seedArtistMax: Int
        let artistMax: Int
        let gap: Int
        let consensus: Double
        let fatiguePenalty: Double
    }

    private static let configs: [AlgoMode: ModeConfig] = [
        .style: ModeConfig(
            affinityWeight: 1.0,
            graphWeight: 0.45,
            likedBonus: 0.45,
            novelty: -0.25,
            seedArtistMax: 3,
            artistMax: 3,
            gap: 2,
            consensus: 0.30,
            fatiguePenalty: 0.05
        ),
        .balanced: ModeConfig(
            affinityWeight: 0.75,
            graphWeight: 0.55,
            likedBonus: 0.30,
            novelty: 0.22,
            seedArtistMax: 2,
            artistMax: 2,
            gap: 3,
            consensus: 0.38,
            fatiguePenalty: 0.22
        ),
        .discover: ModeConfig(
            affinityWeight: 0.20,
            graphWeight: 0.70,
            likedBonus: -0.10,
            novelty: 0.85,
            seedArtistMax: 1,
            artistMax: 1,
            gap: 5,
            consensus: 0.35,
            fatiguePenalty: 0.40
        ),
    ]

    private static let variantRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"\b(slowed|sped ?up|spedup|reverb|nightcore|8d|karaoke|instrumental|acapella|a cappella|bass ?boost(ed)?|1 hour|10 hours|lyrics?|paroles|tiktok|tik ?tok|pitched)\b"#,
        options: [.caseInsensitive]
    )
    private static let artistSplitRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"\s*(?:,|&|\bx\b|\bfeat\.?\b|\bft\.?\b)\s*"#,
        options: [.caseInsensitive]
    )
    private static let featTitleRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"(?:feat\.?|ft\.?)\s+([^\)\]\-]+)"#,
        options: [.caseInsensitive]
    )
    private static let parenRegex: NSRegularExpression? = try? NSRegularExpression(pattern: #"\(.*?\)|\[.*?\]"#)
    private static let dashRegex: NSRegularExpression? = try? NSRegularExpression(pattern: #"\s-\s.*$"#)
    private static let nonAlnumRegex: NSRegularExpression? = try? NSRegularExpression(pattern: #"[^a-z0-9]+"#)

    static func primaryArtist(_ track: Track) -> String {
        allArtists(track).first ?? ""
    }

    static func primaryArtistDisplay(_ track: Track) -> String {
        let raw = track.artist
        if let rx = artistSplitRegex {
            let ns = raw as NSString
            if let match = rx.firstMatch(in: raw, range: NSRange(location: 0, length: ns.length)) {
                return ns.substring(to: match.range.location).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        return (raw.split(separator: ",").first.map(String.init) ?? raw)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func allArtists(_ track: Track) -> [String] {
        var out: [String] = []
        var seen = Set<String>()

        func appendSplit(_ text: String) {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return }
            let parts: [String]
            if let rx = artistSplitRegex {
                let ns = trimmed as NSString
                let matches = rx.matches(in: trimmed, range: NSRange(location: 0, length: ns.length))
                if matches.isEmpty {
                    parts = [trimmed]
                } else {
                    var slices: [String] = []
                    var pos = 0
                    for m in matches {
                        let len = m.range.location - pos
                        if len > 0 {
                            slices.append(ns.substring(with: NSRange(location: pos, length: len)))
                        }
                        pos = m.range.location + m.range.length
                    }
                    if pos < ns.length {
                        slices.append(ns.substring(from: pos))
                    }
                    parts = slices
                }
            } else {
                parts = trimmed.split(separator: ",").map(String.init)
            }

            for p in parts {
                let key = p.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                if !key.isEmpty && !seen.contains(key) {
                    seen.insert(key)
                    out.append(key)
                }
            }
        }

        appendSplit(track.artist)

        if let rx = featTitleRegex {
            let ns = track.title as NSString
            for m in rx.matches(in: track.title, range: NSRange(location: 0, length: ns.length)) where m.numberOfRanges > 1 {
                let sub = ns.substring(with: m.range(at: 1))
                appendSplit(sub)
            }
        }

        return out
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

        if let parenRegex {
            s = parenRegex.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        if let dashRegex {
            s = dashRegex.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        if let nonAlnumRegex {
            s = nonAlnumRegex.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " ")
        }
        let cleanTitle = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(cleanTitle)|\(primaryArtist(track))"
    }

    static func localDay(_ date: Date = Date()) -> Int {
        let tzOffset = TimeInterval(TimeZone.current.secondsFromGMT(for: date))
        return Int(floor((date.timeIntervalSince1970 + tzOffset) / 86_400.0))
    }

    static func localWeek(_ date: Date = Date()) -> Int {
        let cal = Calendar(identifier: .iso8601)
        let yr = cal.component(.yearForWeekOfYear, from: date)
        let wk = cal.component(.weekOfYear, from: date)
        return yr * 100 + wk
    }

    static func stableUnitHash(_ s: String, salt: Int) -> Double {
        var h: UInt64 = 14_695_981_039_346_656_037 ^ UInt64(bitPattern: Int64(salt))
        for b in s.utf8 {
            h ^= UInt64(b)
            h &*= 1_099_511_628_211
        }
        let norm = Double(h & 0xFFFF) / 32_767.5 - 1.0
        return norm
    }

    // MARK: - Spotify-Grade Taste Profile & Co-Listening Graph

    static func buildTasteProfile(
        log: [PlayRecord],
        likes: [Track],
        playlists: [LocalPlaylist],
        saved: [CollectionItem],
        recents: [Track],
        skippedTracks: [String: Int],
        skippedArtists: [String: Int],
        dislikedTrackIds: Set<String>,
        session: SessionContext = SessionContext(),
        now: Date = Date()
    ) -> ListenerProfile {
        var rawAffinity: [String: Double] = [:]
        var artistGraph: [String: [String: Double]] = [:]
        var momentRaw: [String: Double] = [:]
        var trackFatigue: [String: Int] = [:]

        let halfLifeDays = 21.0
        let ln2 = log2(2.0) // Wait: natural log
        _ = ln2
        let natLn2 = 0.6931471805599453

        func decayFor(_ date: Date) -> Double {
            let ageDays = max(0.0, now.timeIntervalSince(date) / 86_400.0)
            return max(0.15, exp(-natLn2 * ageDays / halfLifeDays))
        }

        func addEdge(_ a: String, _ b: String, weight: Double) {
            guard !a.isEmpty, !b.isEmpty, a != b, weight > 0 else { return }
            artistGraph[a, default: [:]][b, default: 0] += weight
            artistGraph[b, default: [:]][a, default: 0] += weight
        }

        func applyArtists(_ artists: [String], primaryWeight: Double, featuredFactor: Double = 0.55) {
            guard let first = artists.first, !first.isEmpty else { return }
            rawAffinity[first, default: 0] += primaryWeight
            for feat in artists.dropFirst() where !feat.isEmpty {
                rawAffinity[feat, default: 0] += primaryWeight * featuredFactor
            }
        }

        let sortedLog = log.sorted { $0.at < $1.at }
        var lastPlayedByTrack: [String: Date] = [:]
        var prevPlayRecord: (artist: String, at: Date, decay: Double)? = nil
        let currentMoment = DayMoment.current(for: now)
        let cutoff60 = now.addingTimeInterval(-60 * 86_400)
        let cutoff14 = now.addingTimeInterval(-14 * 86_400)
        let cutoff7 = now.addingTimeInterval(-7 * 86_400)

        for rec in sortedLog {
            let decay = decayFor(rec.at)
            let artists = allArtists(rec.track)
            let completion: Double
            if rec.track.seconds > 0 {
                completion = min(1.0, max(0.0, Double(rec.secs) / Double(rec.track.seconds)))
            } else {
                completion = rec.secs >= 30 ? 0.8 : 0.2
            }

            var weight: Double
            if rec.secs < 15 && completion < 0.25 {
                weight = -1.2
            } else if rec.secs < 30 && completion < 0.5 {
                weight = -0.4
            } else if completion >= 0.85 {
                weight = 1.8
            } else {
                weight = 0.9 + 0.5 * completion
            }

            if let prevAt = lastPlayedByTrack[rec.track.id], rec.at.timeIntervalSince(prevAt) <= 15 * 60, rec.countsAsPlay {
                weight += 0.65
            }
            if rec.countsAsPlay {
                lastPlayedByTrack[rec.track.id] = rec.at
            }

            applyArtists(artists, primaryWeight: weight * decay)

            if rec.countsAsPlay, let primary = artists.first, !primary.isEmpty {
                if rec.at >= cutoff7 {
                    trackFatigue[rec.track.id, default: 0] += 1
                }
                if rec.at >= cutoff60 && DayMoment.current(for: rec.at) == currentMoment {
                    momentRaw[primary, default: 0] += (rec.at >= cutoff14) ? 2.0 : 1.0
                }
                if let prev = prevPlayRecord, rec.at.timeIntervalSince(prev.at) <= 30 * 60, prev.artist != primary {
                    addEdge(prev.artist, primary, weight: min(decay, prev.decay))
                }
                prevPlayRecord = (primary, rec.at, decay)
            }
        }

        for t in likes {
            let artists = allArtists(t)
            applyArtists(artists, primaryWeight: 2.2, featuredFactor: 0.41)
            if let primary = artists.first {
                for feat in artists.dropFirst() {
                    addEdge(primary, feat, weight: 1.4)
                }
            }
        }

        let playlistTracks = playlists.flatMap(\.tracks)
        for t in playlistTracks {
            let artists = allArtists(t)
            applyArtists(artists, primaryWeight: 1.4, featuredFactor: 0.36)
            if let primary = artists.first {
                for feat in artists.dropFirst() {
                    addEdge(primary, feat, weight: 1.4)
                }
            }
        }

        for t in recents {
            let artists = allArtists(t)
            if let primary = artists.first {
                for feat in artists.dropFirst() {
                    addEdge(primary, feat, weight: 1.4)
                }
            }
        }

        for col in saved {
            let candidate = (col.kind == .artist ? col.title : col.subtitle)
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()
            if !candidate.isEmpty {
                rawAffinity[candidate, default: 0] += 1.8
            }
        }

        for (artist, count) in skippedArtists where !artist.isEmpty {
            rawAffinity[artist, default: 0] -= 0.9 * Double(min(6, count))
        }

        if !dislikedTrackIds.isEmpty {
            var trackLookup: [String: Track] = [:]
            for t in recents + likes + playlistTracks {
                trackLookup[t.id] = t
            }
            for rec in log {
                trackLookup[rec.track.id] = rec.track
            }
            for id in dislikedTrackIds {
                if let t = trackLookup[id] {
                    let a = primaryArtist(t)
                    if !a.isEmpty { rawAffinity[a, default: 0] -= 2.5 }
                }
            }
        }

        var artistAffinity: [String: Double] = [:]
        artistAffinity.reserveCapacity(rawAffinity.count)
        for (artist, raw) in rawAffinity {
            artistAffinity[artist] = tanh(raw / 4.0)
        }

        var momentAffinity: [String: Double] = [:]
        if let maxMoment = momentRaw.values.max(), maxMoment > 0 {
            for (artist, score) in momentRaw {
                momentAffinity[artist] = min(1.0, score / maxMoment)
            }
        }

        var knownArtists = Set((likes + recents + playlistTracks).map(primaryArtist))
        for rec in log {
            let a = primaryArtist(rec.track)
            if !a.isEmpty { knownArtists.insert(a) }
        }
        knownArtists.remove("")

        return ListenerProfile(
            likedArtists: Set(likes.map(primaryArtist)).subtracting([""]),
            knownArtists: knownArtists,
            recentIds: Set(recents.prefix(35).map(\.id)),
            skippedTracks: skippedTracks,
            skippedArtists: skippedArtists,
            artistAffinity: artistAffinity,
            artistGraph: artistGraph,
            momentAffinity: momentAffinity,
            trackFatigue: trackFatigue,
            dislikedTrackIds: dislikedTrackIds,
            session: session
        )
    }

    static func graphProximity(profile: ListenerProfile, from anchors: [String], to artist: String) -> Double {
        guard !artist.isEmpty else { return 0 }
        var best = 0.0
        for anchor in anchors where !anchor.isEmpty && anchor != artist {
            if let edge = profile.artistGraph[anchor]?[artist], edge > 0 {
                let norm = min(1.0, edge / 3.0)
                if norm > best { best = norm }
            }
        }
        return best
    }

    static func topArtistAffinities(
        profile: ListenerProfile,
        log: [PlayRecord],
        likes: [Track],
        recents: [Track],
        limit: Int = 6
    ) -> [ArtistAffinityStat] {
        var displayNames: [String: String] = [:]
        var playCounts: [String: Int] = [:]
        var compSums: [String: Double] = [:]
        var compCounts: [String: Int] = [:]

        func registerName(_ t: Track) {
            let key = primaryArtist(t)
            guard !key.isEmpty else { return }
            if displayNames[key] == nil {
                let disp = primaryArtistDisplay(t)
                if !disp.isEmpty { displayNames[key] = disp }
            }
        }

        for t in likes + recents { registerName(t) }
        for rec in log {
            registerName(rec.track)
            let key = primaryArtist(rec.track)
            guard !key.isEmpty else { continue }
            if rec.countsAsPlay {
                playCounts[key, default: 0] += 1
            }
            if rec.track.seconds > 0 {
                compSums[key, default: 0] += min(1.0, Double(rec.secs) / Double(rec.track.seconds))
                compCounts[key, default: 0] += 1
            }
        }

        let sorted = profile.artistAffinity
            .filter { $0.value > 0.05 && !$0.key.isEmpty }
            .sorted { a, b in
                a.value == b.value ? (playCounts[a.key] ?? 0) > (playCounts[b.key] ?? 0) : a.value > b.value
            }
            .prefix(limit)

        return sorted.map { key, affinity in
            let name = displayNames[key] ?? key.capitalized
            let pct = Int((max(0, min(1, affinity)) * 100).rounded())
            let cCount = compCounts[key] ?? 0
            let rate = cCount > 0 ? (compSums[key] ?? 0) / Double(cCount) : 1.0
            return ArtistAffinityStat(
                name: name,
                key: key,
                scorePercent: pct,
                plays: max(playCounts[key] ?? 0, 1),
                completionRate: min(1.0, max(0.0, rate))
            )
        }
    }

    // MARK: - Mix Builder & Smart Shuffle

    static func buildMix(
        seed: Track,
        radios: [[Track]],
        profile: ListenerProfile,
        mode: AlgoMode,
        limit: Int = 30,
        diversitySeed: Int = 0
    ) -> [Track] {
        let cfg = configs[mode] ?? configs[.balanced]!
        let seedArtist = primaryArtist(seed)
        let seedKey = trackKey(seed)
        let allowVariants = isVariantTitle(seed.title)
        let anchors = [seedArtist] + profile.session.seedArtists

        var best: [String: (track: Track, score: Double, hits: Int)] = [:]
        var orderedKeys: [String] = []

        for (r, list) in radios.enumerated() {
            let weight: Double = (r == 0) ? 1.15 : (mode == .style ? 0.60 : mode == .balanced ? 0.78 : 0.90)
            var seenInRadio = Set<String>()

            for (rank, t) in list.enumerated() {
                if t.id == seed.id || profile.recentIds.contains(t.id) { continue }
                if profile.session.playedIds.contains(t.id) { continue }
                if profile.dislikedTrackIds.contains(t.id) { continue }
                if !allowVariants && isVariantTitle(t.title) { continue }
                let skipCount = profile.skippedTracks[t.id] ?? 0
                if skipCount >= 2 { continue }
                let key = trackKey(t)
                if key == seedKey { continue }

                let artists = allArtists(t)
                let artist = artists.first ?? ""
                let featMax = artists.dropFirst().compactMap { profile.artistAffinity[$0] }.max() ?? 0.0

                var score = weight / (1.0 + Double(rank) * 0.065)
                score += cfg.affinityWeight * (profile.artistAffinity[artist] ?? 0.0)
                score += 0.35 * cfg.affinityWeight * featMax
                score += cfg.graphWeight * graphProximity(profile: profile, from: anchors, to: artist)
                if profile.likedArtists.contains(artist) { score += cfg.likedBonus }
                if !profile.knownArtists.contains(artist) { score += cfg.novelty }
                score += 0.25 * (profile.momentAffinity[artist] ?? 0.0)
                if profile.session.boostedArtists.contains(artist) { score += 0.35 }
                if profile.session.penalizedArtists.contains(artist) { score -= 1.50 }
                score -= 0.85 * Double(skipCount)
                score -= 0.35 * Double(min(3, profile.skippedArtists[artist] ?? 0))
                score -= cfg.fatiguePenalty * Double(min(4, profile.trackFatigue[t.id] ?? 0))
                score += 0.07 * stableUnitHash(key, salt: diversitySeed)

                if let existing = best[key] {
                    let isNewRadio = seenInRadio.insert(key).inserted
                    let newHits = isNewRadio ? existing.hits + 1 : existing.hits
                    let bonus = isNewRadio ? (cfg.consensus / sqrt(Double(newHits))) : 0.0
                    let bestTrack = score > existing.score ? t : existing.track
                    best[key] = (bestTrack, max(existing.score, score) + bonus, newHits)
                } else {
                    seenInRadio.insert(key)
                    best[key] = (t, score, 1)
                    orderedKeys.append(key)
                }
            }
        }

        var pool = orderedKeys.compactMap { best[$0] }.sorted { $0.score > $1.score }
        var out: [Track] = []
        var artistCounts: [String: Int] = [:]

        func underCap(_ t: Track) -> Bool {
            let a = primaryArtist(t)
            let count = artistCounts[a] ?? 0
            let cap = (a == seedArtist) ? cfg.seedArtistMax : cfg.artistMax
            return count < cap
        }

        func underSeedCap(_ t: Track) -> Bool {
            let a = primaryArtist(t)
            return a != seedArtist || (artistCounts[a] ?? 0) < cfg.seedArtistMax
        }

        while out.count < limit && !pool.isEmpty {
            let recentArtists = out.suffix(cfg.gap).map(primaryArtist)
            var pickIndex = pool.firstIndex { entry in
                !recentArtists.contains(primaryArtist(entry.track)) && underCap(entry.track)
            }
            if pickIndex == nil {
                pickIndex = pool.firstIndex { underCap($0.track) }
            }
            if pickIndex == nil {
                pickIndex = pool.firstIndex { entry in
                    !recentArtists.contains(primaryArtist(entry.track)) && underSeedCap(entry.track)
                }
            }
            if pickIndex == nil {
                pickIndex = pool.firstIndex { underSeedCap($0.track) }
            }
            guard let idx = pickIndex else { break }
            let chosen = pool.remove(at: idx).track
            let a = primaryArtist(chosen)
            if !a.isEmpty { artistCounts[a, default: 0] += 1 }
            out.append(chosen)
        }
        return out
    }

    static func buildDiscoverWeekly(
        radios: [[Track]],
        profile: ListenerProfile,
        excludedIds: Set<String>,
        limit: Int = 25,
        weekSeed: Int = ZSAlgorithm.localWeek()
    ) -> [Track] {
        let anchors = Array(
            profile.artistAffinity
                .filter { $0.value > 0.1 }
                .sorted { $0.value > $1.value }
                .prefix(6)
                .map(\.key)
        )

        var best: [String: (track: Track, score: Double, hits: Int)] = [:]
        var orderedKeys: [String] = []

        for list in radios {
            var seenInRadio = Set<String>()
            for (rank, t) in list.enumerated() {
                if excludedIds.contains(t.id) || profile.dislikedTrackIds.contains(t.id) || profile.recentIds.contains(t.id) {
                    continue
                }
                if (profile.skippedTracks[t.id] ?? 0) >= 1 { continue }
                if isVariantTitle(t.title) { continue }

                let key = trackKey(t)
                let artist = primaryArtist(t)
                guard !artist.isEmpty else { continue }

                var score = 0.85 / (1.0 + Double(rank) * 0.065)
                score += 0.75 * graphProximity(profile: profile, from: anchors, to: artist)
                if !profile.knownArtists.contains(artist) { score += 0.65 }
                score += 0.35 * max(0.0, profile.artistAffinity[artist] ?? 0.0)
                score -= 0.45 * Double(min(3, profile.skippedArtists[artist] ?? 0))
                score += 0.10 * stableUnitHash(key, salt: weekSeed)

                if let existing = best[key] {
                    let isNewRadio = seenInRadio.insert(key).inserted
                    let newHits = isNewRadio ? existing.hits + 1 : existing.hits
                    let bonus = isNewRadio ? (0.42 / sqrt(Double(newHits))) : 0.0
                    let bestTrack = score > existing.score ? t : existing.track
                    best[key] = (bestTrack, max(existing.score, score) + bonus, newHits)
                } else {
                    seenInRadio.insert(key)
                    best[key] = (t, score, 1)
                    orderedKeys.append(key)
                }
            }
        }

        let sorted = orderedKeys.compactMap { best[$0] }.sorted { $0.score > $1.score }
        var out: [Track] = []
        var usedArtists = Set<String>()
        for entry in sorted {
            if out.count >= limit { break }
            let artist = primaryArtist(entry.track)
            if usedArtists.contains(artist) { continue }
            usedArtists.insert(artist)
            out.append(entry.track)
        }
        return out
    }

    static func rerankRemainingQueue(_ upcoming: [Track], profile: ListenerProfile) -> [Track] {
        let filtered = upcoming.filter { !profile.dislikedTrackIds.contains($0.id) }
        guard filtered.count > 1 else { return filtered }

        var scored = filtered.enumerated().map { idx, t -> (track: Track, score: Double) in
            let a = primaryArtist(t)
            var s = -0.04 * Double(idx)
            if profile.session.boostedArtists.contains(a) { s += 0.50 }
            if profile.session.penalizedArtists.contains(a) { s -= 2.00 }
            s += 0.35 * (profile.artistAffinity[a] ?? 0.0)
            s -= 0.80 * Double(profile.skippedTracks[t.id] ?? 0)
            return (t, s)
        }.sorted { $0.score > $1.score }

        var out: [Track] = []
        while !scored.isEmpty {
            let recentArtists = out.suffix(2).map(primaryArtist)
            let pickIdx = scored.firstIndex { !recentArtists.contains(primaryArtist($0.track)) } ?? 0
            out.append(scored.remove(at: pickIdx).track)
        }
        return out
    }

    static func pickSeeds(
        current: Track,
        liked: [Track],
        recent: [Track],
        profile: ListenerProfile? = nil,
        mode: AlgoMode
    ) -> [Track] {
        let pool = (Array(liked.prefix(24)) + Array(recent.dropFirst().prefix(16))).filter { $0.id != current.id }
        let curArtist = primaryArtist(current)

        if let profile, !profile.artistAffinity.isEmpty {
            var bestByArtist: [String: Track] = [:]
            for t in pool {
                let a = primaryArtist(t)
                if !a.isEmpty && bestByArtist[a] == nil {
                    bestByArtist[a] = t
                }
            }

            switch mode {
            case .style:
                if let same = pool.first(where: { primaryArtist($0) == curArtist }) {
                    return [same]
                }
                if let neighbor = bestByArtist
                    .filter({ $0.key != curArtist })
                    .max(by: {
                        (profile.artistGraph[curArtist]?[$0.key] ?? 0) < (profile.artistGraph[curArtist]?[$1.key] ?? 0)
                    })?.value {
                    return [neighbor]
                }
                return Array(pool.prefix(1))

            case .balanced:
                let otherRanked = bestByArtist
                    .filter { $0.key != curArtist }
                    .sorted { a, b in
                        let sa = (profile.artistAffinity[a.key] ?? 0) + 0.5 * (profile.artistGraph[curArtist]?[a.key] ?? 0)
                        let sb = (profile.artistAffinity[b.key] ?? 0) + 0.5 * (profile.artistGraph[curArtist]?[b.key] ?? 0)
                        return sa > sb
                    }
                    .map(\.value)
                var chosen = Array(otherRanked.prefix(2))
                if chosen.count < 2, let same = pool.first(where: { primaryArtist($0) == curArtist }) {
                    chosen.append(same)
                }
                return Array(chosen.prefix(2))

            case .discover:
                let candidates = bestByArtist
                    .filter { $0.key != curArtist && (profile.artistAffinity[$0.key] ?? 0) > -0.1 }
                    .map(\.value)
                if candidates.count >= 2 {
                    return Array(candidates.shuffled().prefix(2))
                }
            }
        }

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

    // MARK: - Listening Insights & Smart Playlists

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

            let artistName = primaryArtistDisplay(p.track)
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
                primaryArtistDisplay($0.track) == a.name
            }?.track
            add(match)
        }
        for t in liked + recent {
            add(t)
        }
        return seeds
    }

    static func zsMixClusters(
        profile: ListenerProfile,
        log: [PlayRecord],
        liked: [Track],
        recent: [Track],
        now: Date = Date(),
        count: Int = 6
    ) -> [MixCluster] {
        var displayByArtist: [String: String] = [:]
        var trackByArtist: [String: Track] = [:]

        for rec in log.reversed() where rec.countsAsPlay {
            let key = primaryArtist(rec.track)
            if !key.isEmpty {
                if displayByArtist[key] == nil { displayByArtist[key] = primaryArtistDisplay(rec.track) }
                if trackByArtist[key] == nil { trackByArtist[key] = rec.track }
            }
        }
        for t in liked + recent {
            let key = primaryArtist(t)
            if !key.isEmpty {
                if displayByArtist[key] == nil { displayByArtist[key] = primaryArtistDisplay(t) }
                if trackByArtist[key] == nil { trackByArtist[key] = t }
            }
        }

        let rankedArtists = profile.artistAffinity
            .filter { $0.value > 0 && trackByArtist[$0.key] != nil }
            .sorted { $0.value > $1.value }
            .map(\.key)

        var chosenSeeds: [Track] = []
        var usedArtists = Set<String>()
        var claimedNeighbors = Set<String>()

        func pickCluster(for artistKey: String) {
            guard chosenSeeds.count < count, let t = trackByArtist[artistKey], !usedArtists.contains(artistKey) else { return }
            usedArtists.insert(artistKey)
            chosenSeeds.append(t)
            if let edges = profile.artistGraph[artistKey] {
                for (nb, _) in edges.sorted(by: { $0.value > $1.value }).prefix(2) {
                    claimedNeighbors.insert(nb)
                }
            }
        }

        // First pass: prefer distinct cluster centers not already heavily represented as secondary neighbors
        for key in rankedArtists where !claimedNeighbors.contains(key) {
            pickCluster(for: key)
        }
        // Second pass: fill remaining slots from top ranked artists
        for key in rankedArtists {
            pickCluster(for: key)
        }
        // Fallback if profile has no affinity yet
        if chosenSeeds.count < count {
            for t in zsMixSeeds(log: log, liked: liked, recent: recent, now: now, count: count) {
                let key = primaryArtist(t)
                if !key.isEmpty && !usedArtists.contains(key) && chosenSeeds.count < count {
                    usedArtists.insert(key)
                    chosenSeeds.append(t)
                }
            }
        }

        return chosenSeeds.map { seed in
            let seedKey = primaryArtist(seed)
            let seedName = displayByArtist[seedKey] ?? primaryArtistDisplay(seed)
            let neighbors = (profile.artistGraph[seedKey] ?? [:])
                .sorted { $0.value > $1.value }
                .compactMap { displayByArtist[$0.key] }
                .filter { !$0.isEmpty && $0.caseInsensitiveCompare(seedName) != .orderedSame }
                .prefix(2)
            return MixCluster(seed: seed, relatedArtistNames: [seedName] + neighbors)
        }
    }
}
