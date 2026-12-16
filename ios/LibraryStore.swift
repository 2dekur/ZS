// Zsound iOS: persistent user library (likes, playlists, recents, saved artists/albums, ZS Mix & Wrapped stats) + audio preferences.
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
    @Published var totalListeningSeconds: Int = 0
    @Published var moodCovers: [String: String] = [:]

    // Spotify-grade audio & playback settings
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

    private let fileURL: URL
    private var saveWorkItem: DispatchWorkItem?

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
    }

    private func scheduleSave() {
        saveWorkItem?.cancel()
        let payload = LibraryPayload(
            likes: likes,
            recents: recents,
            recentCols: recentCols,
            playlists: playlists,
            saved: saved,
            searches: searches,
            playCounts: playCounts,
            artistPlayCounts: artistPlayCounts,
            totalListeningSeconds: totalListeningSeconds,
            moodCovers: moodCovers
        )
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
            scheduleSave()
            return false
        } else {
            likes.insert(track, at: 0)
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
            scheduleSave()
            return false
        } else {
            saved.insert(item, at: 0)
            scheduleSave()
            return true
        }
    }

    // MARK: - History & Stats

    func recordTrackPlay(_ track: Track) {
        recents.removeAll { $0.id == track.id }
        recents.insert(track, at: 0)
        if recents.count > 120 { recents = Array(recents.prefix(120)) }
        playCounts[track.id, default: 0] += 1
        let primaryArtist = track.artist.split(separator: ",").first.map { String($0).trimmingCharacters(in: .whitespaces) } ?? track.artist
        if !primaryArtist.isEmpty {
            artistPlayCounts[primaryArtist, default: 0] += 1
        }
        scheduleSave()
    }

    func addListeningSeconds(_ seconds: Int) {
        guard seconds > 0 else { return }
        totalListeningSeconds += seconds
        if totalListeningSeconds % 15 == 0 {
            scheduleSave()
        }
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

    func removeSearch(_ query: String) {
        searches.removeAll { $0 == query }
        scheduleSave()
    }

    func clearSearches() {
        searches = []
        scheduleSave()
    }

    func clearHistory() {
        recents = []
        recentCols = []
        scheduleSave()
    }

    func cacheMoodCover(params: String, url: String) {
        guard !params.isEmpty, !url.isEmpty else { return }
        moodCovers[params] = url
        scheduleSave()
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
        scheduleSave()
    }

    @discardableResult
    func addTrack(_ track: Track, to playlistId: String) -> Bool {
        guard let idx = playlists.firstIndex(where: { $0.id == playlistId }) else { return false }
        if playlists[idx].tracks.contains(where: { $0.id == track.id }) { return false }
        playlists[idx].tracks.append(track)
        scheduleSave()
        return true
    }

    func removeTrack(_ trackId: String, from playlistId: String) {
        guard let idx = playlists.firstIndex(where: { $0.id == playlistId }) else { return }
        playlists[idx].tracks.removeAll { $0.id == trackId }
        scheduleSave()
    }

    // MARK: - ZS Mix & ZS Wrapped

    func zsMixes() -> [ZSMix] {
        var pool: [Track] = []
        var seen = Set<String>()
        for t in (likes + recents) where !seen.contains(t.id) {
            seen.insert(t.id)
            pool.append(t)
        }
        guard pool.count >= 2 else { return [] }

        var byArtist: [String: [Track]] = [:]
        for t in pool {
            let main = t.artist.split(separator: ",").first.map { String($0).trimmingCharacters(in: .whitespaces) } ?? t.artist
            byArtist[main, default: []].append(t)
        }
        let sortedArtists = byArtist.sorted { $0.value.count > $1.value.count }.map { $0.key }
        let colors = ["2A5BF0", "4B78FF", "5E4AE3", "1E40AF"]

        var mixes: [ZSMix] = []
        let chunkCount = min(4, max(1, (pool.count + 2) / 3))
        for i in 0..<chunkCount {
            let slice = pool.enumerated().compactMap { $0.offset % chunkCount == i ? $0.element : nil }
            guard !slice.isEmpty else { continue }
            let mainArtist = sortedArtists.indices.contains(i) ? sortedArtists[i] : slice[0].artist
            let cover = slice.first(where: { !$0.thumbnail.isEmpty })?.thumbnail ?? ""
            mixes.append(ZSMix(
                id: "zs-mix-\(i + 1)",
                index: i + 1,
                title: "ZS Mix \(i + 1)",
                subtitle: "\(mainArtist) et plus",
                thumbnail: cover,
                tracks: slice,
                accentHex: colors[i % colors.count]
            ))
        }
        return mixes
    }

    func topTracks(limit: Int = 5) -> [(track: Track, plays: Int)] {
        let map = Dictionary((likes + recents).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return playCounts
            .sorted { $0.value > $1.value }
            .compactMap { id, count in map[id].map { ($0, count) } }
            .prefix(limit)
            .map { $0 }
    }

    func topArtists(limit: Int = 5) -> [(name: String, plays: Int)] {
        artistPlayCounts
            .sorted { $0.value > $1.value }
            .prefix(limit)
            .map { ($0.key, $0.value) }
    }
}
