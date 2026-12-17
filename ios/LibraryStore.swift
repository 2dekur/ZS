// Zsound iOS: persistent user library, play log, skip profile, home cache, smart playlists & ZS algorithm settings.
import Foundation

private struct LibraryPayload: Codable {
    var likes: [Track] = []
    var recents: [Track] = []
    var recentCols: [CollectionItem] = []
    var playlists: [LocalPlaylist] = []
    var saved: [CollectionItem] = []
    var searches: [String] = []
    var playCounts: [String: Int] = [:]
    var artistPlayCounts: [String: Int] = [:]
    var totalListeningSeconds: Int = 0
    var moodCovers: [String: String] = [:]
    var playLog: [PlayRecord] = []
    var skippedTracks: [String: Int] = [:]
    var skippedArtists: [String: Int] = [:]
    var cachedHomeShelves: [Shelf] = []
    var cachedHomeAt: Date? = nil
    var dislikedTrackIds: [String] = []
    var discoverWeeklyWeek: Int? = nil
    var discoverWeeklyTracks: [Track] = []

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        likes = try c.decodeIfPresent([Track].self, forKey: .likes) ?? []
        recents = try c.decodeIfPresent([Track].self, forKey: .recents) ?? []
        recentCols = try c.decodeIfPresent([CollectionItem].self, forKey: .recentCols) ?? []
        playlists = try c.decodeIfPresent([LocalPlaylist].self, forKey: .playlists) ?? []
        saved = try c.decodeIfPresent([CollectionItem].self, forKey: .saved) ?? []
        searches = try c.decodeIfPresent([String].self, forKey: .searches) ?? []
        playCounts = try c.decodeIfPresent([String: Int].self, forKey: .playCounts) ?? [:]
        artistPlayCounts = try c.decodeIfPresent([String: Int].self, forKey: .artistPlayCounts) ?? [:]
        totalListeningSeconds = try c.decodeIfPresent(Int.self, forKey: .totalListeningSeconds) ?? 0
        moodCovers = try c.decodeIfPresent([String: String].self, forKey: .moodCovers) ?? [:]
        playLog = try c.decodeIfPresent([PlayRecord].self, forKey: .playLog) ?? []
        skippedTracks = try c.decodeIfPresent([String: Int].self, forKey: .skippedTracks) ?? [:]
        skippedArtists = try c.decodeIfPresent([String: Int].self, forKey: .skippedArtists) ?? [:]
        cachedHomeShelves = try c.decodeIfPresent([Shelf].self, forKey: .cachedHomeShelves) ?? []
        cachedHomeAt = try c.decodeIfPresent(Date.self, forKey: .cachedHomeAt)
        dislikedTrackIds = try c.decodeIfPresent([String].self, forKey: .dislikedTrackIds) ?? []
        discoverWeeklyWeek = try c.decodeIfPresent(Int.self, forKey: .discoverWeeklyWeek)
        discoverWeeklyTracks = try c.decodeIfPresent([Track].self, forKey: .discoverWeeklyTracks) ?? []
    }
}

@MainActor
final class LibraryStore: ObservableObject {
    @Published var likes: [Track] = []
    @Published var recents: [Track] = []
    @Published var recentCols: [CollectionItem] = []
    @Published var playlists: [LocalPlaylist] = []
    @Published var saved: [CollectionItem] = []
    @Published var searches: [String] = []
    @Published var playCounts: [String: Int] = [:]
    @Published var artistPlayCounts: [String: Int] = [:]
    var totalListeningSeconds: Int = 0
    var moodCovers: [String: String] = [:]
    @Published var playLog: [PlayRecord] = []
    @Published var skippedTracks: [String: Int] = [:]
    @Published var skippedArtists: [String: Int] = [:]
    @Published var cachedHomeShelves: [Shelf] = []
    @Published var cachedHomeAt: Date?
    @Published var dislikedTrackIds: [String] = []
    @Published var discoverWeeklyWeek: Int?
    @Published var discoverWeeklyTracks: [Track] = []

    // Audio, playback & ZS algorithm preferences
    @Published var wifiQuality: AudioQuality {
        didSet { UserDefaults.standard.set(wifiQuality.rawValue, forKey: "zs.wifiQuality") }
    }
    @Published var cellularQuality: AudioQuality {
        didSet { UserDefaults.standard.set(cellularQuality.rawValue, forKey: "zs.cellularQuality") }
    }
    @Published var normalizeVolume: Bool {
        didSet { UserDefaults.standard.set(normalizeVolume, forKey: "zs.normalizeVolume") }
    }
    @Published var autoplay: Bool {
        didSet { UserDefaults.standard.set(autoplay, forKey: "zs.autoplay") }
    }
    @Published var preloadNext: Bool {
        didSet { UserDefaults.standard.set(preloadNext, forKey: "zs.preloadNext") }
    }
    @Published var algoMode: AlgoMode {
        didSet { UserDefaults.standard.set(algoMode.rawValue, forKey: "zs.algoMode") }
    }
    @Published var smartShuffle: Bool {
        didSet { UserDefaults.standard.set(smartShuffle, forKey: "zs.smartShuffle") }
    }

    private let fileURL: URL
    private var saveWorkItem: DispatchWorkItem?
    private var dataVersion: Int = 0
    private var dayClusterCache: (day: Int, sig: Int, clusters: [MixCluster])?
    private var cachedDefaultProfile: (ver: Int, profile: ListenerProfile)?
    private var cachedTopAffinities: (ver: Int, limit: Int, stats: [ArtistAffinityStat])?
    private var cachedOnRepeat: (ver: Int, tracks: [Track])?
    private var cachedMoment: (ver: Int, moment: DayMoment, tracks: [Track])?
    private var cachedForgotten: (ver: Int, tracks: [Track])?

    init() {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let dir = appSupport.appendingPathComponent("Zsound", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        self.fileURL = dir.appendingPathComponent("library.json")

        let wifiRaw = UserDefaults.standard.string(forKey: "zs.wifiQuality") ?? AudioQuality.zs.rawValue
        self.wifiQuality = AudioQuality(rawValue: wifiRaw) ?? .zs
        let cellRaw = UserDefaults.standard.string(forKey: "zs.cellularQuality") ?? AudioQuality.auto.rawValue
        self.cellularQuality = AudioQuality(rawValue: cellRaw) ?? .auto
        self.normalizeVolume = UserDefaults.standard.object(forKey: "zs.normalizeVolume") as? Bool ?? true
        self.autoplay = UserDefaults.standard.object(forKey: "zs.autoplay") as? Bool ?? true
        self.preloadNext = UserDefaults.standard.object(forKey: "zs.preloadNext") as? Bool ?? true
        let algoRaw = UserDefaults.standard.string(forKey: "zs.algoMode") ?? AlgoMode.balanced.rawValue
        self.algoMode = AlgoMode(rawValue: algoRaw) ?? .balanced
        self.smartShuffle = UserDefaults.standard.object(forKey: "zs.smartShuffle") as? Bool ?? false

        loadFromDisk()
    }

    // MARK: - Persistence

    private func loadFromDisk() {
        guard let data = try? Data(contentsOf: fileURL),
              let payload = try? JSONDecoder().decode(LibraryPayload.self, from: data)
        else { return }
        likes = payload.likes
        recents = payload.recents
        recentCols = payload.recentCols
        playlists = payload.playlists
        saved = payload.saved
        searches = payload.searches
        playCounts = payload.playCounts
        artistPlayCounts = payload.artistPlayCounts
        totalListeningSeconds = payload.totalListeningSeconds
        moodCovers = payload.moodCovers
        playLog = payload.playLog
        skippedTracks = payload.skippedTracks
        skippedArtists = payload.skippedArtists
        cachedHomeShelves = payload.cachedHomeShelves
        cachedHomeAt = payload.cachedHomeAt
        dislikedTrackIds = payload.dislikedTrackIds
        discoverWeeklyWeek = payload.discoverWeeklyWeek
        discoverWeeklyTracks = payload.discoverWeeklyTracks
        dataVersion += 1
    }

    private func scheduleSave() {
        saveWorkItem?.cancel()
        var payload = LibraryPayload()
        payload.likes = likes
        payload.recents = recents
        payload.recentCols = recentCols
        payload.playlists = playlists
        payload.saved = saved
        payload.searches = searches
        payload.playCounts = playCounts
        payload.artistPlayCounts = artistPlayCounts
        payload.totalListeningSeconds = totalListeningSeconds
        payload.moodCovers = moodCovers
        payload.playLog = playLog
        payload.skippedTracks = skippedTracks
        payload.skippedArtists = skippedArtists
        payload.cachedHomeShelves = cachedHomeShelves
        payload.cachedHomeAt = cachedHomeAt
        payload.dislikedTrackIds = dislikedTrackIds
        payload.discoverWeeklyWeek = discoverWeeklyWeek
        payload.discoverWeeklyTracks = discoverWeeklyTracks

        let url = fileURL
        let work = DispatchWorkItem {
            guard let data = try? JSONEncoder().encode(payload) else { return }
            try? data.write(to: url, options: .atomic)
        }
        saveWorkItem = work
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 0.35, execute: work)
    }

    // MARK: - Likes & Saved Collections

    func isLiked(_ trackId: String) -> Bool {
        likes.contains { $0.id == trackId }
    }

    @discardableResult
    func toggleLike(_ track: Track) -> Bool {
        Haptics.light()
        if isLiked(track.id) {
            likes.removeAll { $0.id == track.id }
            dataVersion += 1
            scheduleSave()
            return false
        } else {
            likes.insert(track, at: 0)
            dataVersion += 1
            scheduleSave()
            return true
        }
    }

    func isSaved(_ id: String) -> Bool {
        saved.contains { $0.id == id }
    }

    @discardableResult
    func toggleSave(_ item: CollectionItem) -> Bool {
        Haptics.light()
        if isSaved(item.id) {
            saved.removeAll { $0.id == item.id }
            dataVersion += 1
            scheduleSave()
            return false
        } else {
            saved.insert(item, at: 0)
            dataVersion += 1
            scheduleSave()
            return true
        }
    }

    // MARK: - History, Listening Log & Skip Learning

    func recordTrackPlay(_ track: Track) {
        recents.removeAll { $0.id == track.id }
        recents.insert(track, at: 0)
        if recents.count > 120 { recents = Array(recents.prefix(120)) }
        playCounts[track.id, default: 0] += 1
        let primaryArtist = track.artist.split(separator: ",").first.map { String($0).trimmingCharacters(in: .whitespaces) } ?? track.artist
        if !primaryArtist.isEmpty {
            artistPlayCounts[primaryArtist, default: 0] += 1
        }
        dataVersion += 1
        scheduleSave()
    }

    func recordListen(track: Track, seconds: Int) {
        guard seconds >= 1 else { return }
        playLog.append(PlayRecord(track: track, at: Date(), secs: seconds))
        if playLog.count > 2000 {
            playLog = Array(playLog.suffix(2000))
        }
        dataVersion += 1
        scheduleSave()
    }

    func recordSkip(track: Track) {
        skippedTracks[track.id, default: 0] += 1
        let artist = ZSAlgorithm.primaryArtist(track)
        if !artist.isEmpty {
            skippedArtists[artist, default: 0] += 1
        }
        dataVersion += 1
        scheduleSave()
    }

    func resetSkips() {
        skippedTracks = [:]
        skippedArtists = [:]
        dataVersion += 1
        scheduleSave()
    }

    func isDisliked(_ trackId: String) -> Bool {
        dislikedTrackIds.contains(trackId)
    }

    @discardableResult
    func toggleDislike(_ track: Track) -> Bool {
        Haptics.light()
        if let idx = dislikedTrackIds.firstIndex(of: track.id) {
            dislikedTrackIds.remove(at: idx)
            dataVersion += 1
            scheduleSave()
            return false
        } else {
            dislikedTrackIds.insert(track.id, at: 0)
            let artist = ZSAlgorithm.primaryArtist(track)
            if !artist.isEmpty {
                skippedArtists[artist, default: 0] += 1
            }
            dataVersion += 1
            scheduleSave()
            return true
        }
    }

    func clearDisliked() {
        dislikedTrackIds = []
        dataVersion += 1
        scheduleSave()
    }

    func addListeningSeconds(_ seconds: Int) {
        guard seconds > 0 else { return }
        totalListeningSeconds += seconds
        if totalListeningSeconds % 15 == 0 {
            scheduleSave()
        }
    }

    func listenerProfile(session: SessionContext = SessionContext()) -> ListenerProfile {
        let isEmptySession = session.boostedArtists.isEmpty
            && session.penalizedArtists.isEmpty
            && session.playedIds.isEmpty
            && session.seedArtists.isEmpty
        if isEmptySession, let cached = cachedDefaultProfile, cached.ver == dataVersion {
            return cached.profile
        }
        let built = ZSAlgorithm.buildTasteProfile(
            log: playLog,
            likes: likes,
            playlists: playlists,
            saved: saved,
            recents: recents,
            skippedTracks: skippedTracks,
            skippedArtists: skippedArtists,
            dislikedTrackIds: Set(dislikedTrackIds),
            session: session
        )
        if isEmptySession {
            cachedDefaultProfile = (dataVersion, built)
        }
        return built
    }

    func topArtistAffinities(limit: Int = 6) -> [ArtistAffinityStat] {
        if let cached = cachedTopAffinities, cached.ver == dataVersion, cached.limit == limit {
            return cached.stats
        }
        let stats = ZSAlgorithm.topArtistAffinities(profile: listenerProfile(), log: playLog, likes: likes, recents: recents, limit: limit)
        cachedTopAffinities = (dataVersion, limit, stats)
        return stats
    }

    func topTasteSeed() -> (artistName: String, seed: Track)? {
        let stats = topArtistAffinities(limit: 4)
        let pool = likes + recents + playLog.reversed().map(\.track)
        let currentTopArtist = recents.first.map(ZSAlgorithm.primaryArtist) ?? ""
        for stat in stats {
            if stats.count > 1 && stat.key == currentTopArtist { continue }
            if let t = pool.first(where: { ZSAlgorithm.primaryArtist($0) == stat.key }) {
                return (stat.name, t)
            }
        }
        if let first = stats.first, let t = pool.first(where: { ZSAlgorithm.primaryArtist($0) == first.key }) {
            return (first.name, t)
        }
        return nil
    }

    func discoverWeeklySeeds() -> [Track] {
        let stats = topArtistAffinities(limit: 6)
        let pool = likes + recents + playLog.reversed().map(\.track)
        var seeds: [Track] = []
        var usedArtists = Set<String>()
        for stat in stats {
            if seeds.count >= 4 { break }
            if let t = pool.first(where: { ZSAlgorithm.primaryArtist($0) == stat.key }),
               !usedArtists.contains(stat.key) {
                usedArtists.insert(stat.key)
                seeds.append(t)
            }
        }
        for t in pool {
            if seeds.count >= 4 { break }
            let a = ZSAlgorithm.primaryArtist(t)
            if !a.isEmpty && !usedArtists.contains(a) {
                usedArtists.insert(a)
                seeds.append(t)
            }
        }
        return seeds
    }

    func saveDiscoverWeekly(_ tracks: [Track], week: Int) {
        discoverWeeklyWeek = week
        discoverWeeklyTracks = tracks
        scheduleSave()
    }

    func isDiscoverWeeklyFresh() -> Bool {
        discoverWeeklyWeek == ZSAlgorithm.localWeek() && !discoverWeeklyTracks.isEmpty
    }

    func rememberCollection(_ col: CollectionItem?) {
        guard let col, !col.id.isEmpty, col.kind == .album || col.kind == .playlist || col.kind == .artist else { return }
        recentCols.removeAll { $0.id == col.id }
        recentCols.insert(col, at: 0)
        if recentCols.count > 12 { recentCols = Array(recentCols.prefix(12)) }
        scheduleSave()
    }

    func addSearch(_ query: String) {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        searches.removeAll { $0.caseInsensitiveCompare(q) == .orderedSame }
        searches.insert(q, at: 0)
        if searches.count > 10 { searches = Array(searches.prefix(10)) }
        scheduleSave()
    }

    func clearSearches() {
        searches = []
        scheduleSave()
    }

    func clearHistory() {
        recents = []
        recentCols = []
        playLog = []
        dataVersion += 1
        scheduleSave()
    }

    func cacheMoodCover(params: String, url: String) {
        guard !params.isEmpty, !url.isEmpty else { return }
        moodCovers[params] = url
        scheduleSave()
    }

    // MARK: - Home Disk Cache (Stale-While-Revalidate like PC)

    func saveHomeCache(_ shelves: [Shelf]) {
        guard !shelves.isEmpty else { return }
        cachedHomeShelves = shelves
        cachedHomeAt = Date()
        scheduleSave()
    }

    func isHomeCacheFresh() -> Bool {
        guard !cachedHomeShelves.isEmpty, let at = cachedHomeAt else { return false }
        return Date().timeIntervalSince(at) < 20 * 60
    }

    // MARK: - Local Playlists

    @discardableResult
    func createPlaylist(title: String, initialTrack: Track? = nil) -> LocalPlaylist {
        let clean = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalTitle = clean.isEmpty ? "Ma playlist n° \(playlists.count + 1)" : clean
        let pl = LocalPlaylist(
            id: "zs-\(UUID().uuidString.prefix(8))",
            title: finalTitle,
            tracks: initialTrack.map { [$0] } ?? [],
            createdAt: Date()
        )
        playlists.insert(pl, at: 0)
        dataVersion += 1
        scheduleSave()
        return pl
    }

    func renamePlaylist(id: String, to newTitle: String) {
        let clean = newTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, let idx = playlists.firstIndex(where: { $0.id == id }) else { return }
        playlists[idx].title = clean
        scheduleSave()
    }

    func deletePlaylist(id: String) {
        playlists.removeAll { $0.id == id }
        dataVersion += 1
        scheduleSave()
    }

    @discardableResult
    func addTrack(_ track: Track, to playlistId: String) -> Bool {
        guard let idx = playlists.firstIndex(where: { $0.id == playlistId }) else { return false }
        if playlists[idx].tracks.contains(where: { $0.id == track.id }) { return false }
        playlists[idx].tracks.append(track)
        dataVersion += 1
        scheduleSave()
        return true
    }

    func removeTrack(_ trackId: String, from playlistId: String) {
        guard let idx = playlists.firstIndex(where: { $0.id == playlistId }) else { return }
        playlists[idx].tracks.removeAll { $0.id == trackId }
        dataVersion += 1
        scheduleSave()
    }

    // MARK: - ZS Mixes, Smart Playlists & ZS Wrapped

    func zsMixes() -> [ZSMix] {
        let day = ZSAlgorithm.localDay()
        let sig = likes.count * 31 + recents.count * 7 + playLog.count
        let clusters: [MixCluster]
        if let cached = dayClusterCache, cached.day == day, cached.sig == sig, !cached.clusters.isEmpty {
            clusters = cached.clusters
        } else {
            let profile = listenerProfile()
            let computed = ZSAlgorithm.zsMixClusters(profile: profile, log: playLog, liked: likes, recent: recents, count: 6)
            dayClusterCache = (day, sig, computed)
            clusters = computed
        }
        let colors = ["2A5BF0", "1C3FB8", "4A63E0", "2D3F8F", "3B4FC9", "1F5FB0"]
        return clusters.enumerated().map { idx, cluster in
            let names = cluster.relatedArtistNames.filter { !$0.isEmpty }
            let subtitleText: String
            if names.isEmpty {
                subtitleText = "Sélection ZS personnalisée"
            } else {
                subtitleText = "Avec \(names.prefix(3).joined(separator: ", ")) et plus"
            }
            return ZSMix(
                id: "zs-mix-\(idx + 1)",
                index: idx + 1,
                title: "ZS Mix \(idx + 1)",
                subtitle: subtitleText,
                thumbnail: cluster.seed.thumbnail,
                seed: cluster.seed,
                tracks: [cluster.seed],
                accentHex: colors[idx % colors.count]
            )
        }
    }

    func onRepeatTracks() -> [Track] {
        if let cached = cachedOnRepeat, cached.ver == dataVersion { return cached.tracks }
        let res = ZSAlgorithm.onRepeat(log: playLog, limit: 30)
        cachedOnRepeat = (dataVersion, res)
        return res
    }

    func momentMixTracks() -> [Track] {
        let curMoment = DayMoment.current()
        if let cached = cachedMoment, cached.ver == dataVersion, cached.moment == curMoment {
            return cached.tracks
        }
        let res = ZSAlgorithm.momentTracks(log: playLog, liked: likes, limit: 20)
        cachedMoment = (dataVersion, curMoment, res)
        return res
    }

    func forgottenTracks() -> [Track] {
        if let cached = cachedForgotten, cached.ver == dataVersion { return cached.tracks }
        let res = ZSAlgorithm.forgottenFavorites(log: playLog, liked: likes, limit: 30)
        cachedForgotten = (dataVersion, res)
        return res
    }

    func wrappedSummary(days: Int? = nil) -> WrappedSummary {
        let since = days.map { Date().addingTimeInterval(-Double($0) * 86_400) } ?? .distantPast
        if !playLog.isEmpty {
            return ZSAlgorithm.summarize(log: playLog, since: since)
        }
        // Fallback if user has plays from v0.0.2 before playLog existed
        let map = Dictionary((likes + recents).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let tracks = playCounts
            .sorted { $0.value > $1.value }
            .compactMap { id, count in map[id].map { WrappedTrackStat(track: $0, plays: count, minutes: 0) } }
            .prefix(10)
        let artists = artistPlayCounts
            .sorted { $0.value > $1.value }
            .prefix(10)
            .map { WrappedArtistStat(name: $0.key, artistId: nil, thumbnail: "", minutes: 0, plays: $0.value) }
        return WrappedSummary(
            minutes: totalListeningSeconds / 60,
            plays: playCounts.values.reduce(0, +),
            distinctArtists: artistPlayCounts.count,
            artists: Array(artists),
            tracks: Array(tracks),
            topHour: nil
        )
    }
}
