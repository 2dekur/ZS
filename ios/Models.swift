// Zsound iOS: shared Foundation-only data models and formatting helpers.
import Foundation

enum CollectionKind: String, Codable, Hashable, Sendable {
    case album
    case playlist
    case artist
    case mood
    case local
    case liked
    case recent
    case mix
    case search
    case radio
    case shelf

    var labelFR: String {
        switch self {
        case .album: return "Album"
        case .playlist: return "Playlist"
        case .artist: return "Artiste"
        case .mood: return "Genre"
        case .local: return "Ta playlist"
        case .liked: return "Titres likés"
        case .recent: return "Récents"
        case .mix: return "ZS Mix"
        case .search: return "Recherche"
        case .radio: return "Radio"
        case .shelf: return "Sélection"
        }
    }
}

struct Track: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let title: String
    let artist: String
    let artistId: String?
    let album: String
    let albumId: String?
    let seconds: Int
    let thumbnail: String

    init(
        id: String,
        title: String,
        artist: String,
        artistId: String? = nil,
        album: String = "",
        albumId: String? = nil,
        seconds: Int = 0,
        thumbnail: String = ""
    ) {
        self.id = id
        self.title = title
        self.artist = artist
        self.artistId = artistId
        self.album = album
        self.albumId = albumId
        self.seconds = seconds
        self.thumbnail = thumbnail
    }
}

struct CollectionItem: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let kind: CollectionKind
    let title: String
    let subtitle: String
    let thumbnail: String
    let params: String?
    let colorHex: String?

    init(
        id: String,
        kind: CollectionKind,
        title: String,
        subtitle: String = "",
        thumbnail: String = "",
        params: String? = nil,
        colorHex: String? = nil
    ) {
        self.id = id
        self.kind = kind
        self.title = title
        self.subtitle = subtitle
        self.thumbnail = thumbnail
        self.params = params
        self.colorHex = colorHex
    }

    var displaySubtitle: String {
        let label = kind.labelFR
        if subtitle.isEmpty { return label }
        if subtitle.hasPrefix(label) { return subtitle }
        if kind == .artist { return label }
        return "\(label) · \(subtitle)"
    }
}

struct Shelf: Identifiable, Codable, Hashable, Sendable {
    let id: String
    let title: String
    let tracks: [Track]
    let collections: [CollectionItem]

    init(id: String? = nil, title: String, tracks: [Track] = [], collections: [CollectionItem] = []) {
        self.id = id ?? title
        self.title = title
        self.tracks = tracks
        self.collections = collections
    }
}

struct CollectionPage: Identifiable, Hashable, Sendable {
    let id: String
    let kind: CollectionKind
    let title: String
    let artist: String
    let artistId: String?
    let subtitle: String
    let thumbnail: String
    let tracks: [Track]
}

struct ArtistPage: Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    let subtitle: String
    let thumbnail: String
    let radioVideoId: String?
    let radioPlaylistId: String?
    let topSongs: [Track]
    let shelves: [Shelf]
}

struct MoodItem: Identifiable, Codable, Hashable, Sendable {
    var id: String { params.isEmpty ? title : params }
    let title: String
    let params: String
    let colorHex: String
}

struct MoodGroup: Identifiable, Hashable, Sendable {
    var id: String { title }
    let title: String
    let items: [MoodItem]
}

struct SearchResults: Hashable, Sendable {
    let top: CollectionItem?
    let songs: [Track]
    let artists: [CollectionItem]
    let albums: [CollectionItem]
    let playlists: [CollectionItem]
}

struct LyricLine: Identifiable, Hashable, Sendable {
    let id: Int
    let time: Double
    let text: String
}

struct LyricsResult: Hashable, Sendable {
    let synced: [LyricLine]?
    let plain: String?
}

enum AudioQuality: String, CaseIterable, Codable, Identifiable, Sendable {
    case auto
    case low
    case normal
    case zs

    var id: String { rawValue }

    var title: String {
        switch self {
        case .auto: return "Automatique"
        case .low: return "Économie"
        case .normal: return "Normale"
        case .zs: return "ZS Quality"
        }
    }

    var shortLabel: String {
        switch self {
        case .auto: return "Auto"
        case .low: return "Éco"
        case .normal: return "Normale"
        case .zs: return "ZS Quality"
        }
    }

    var spec: String {
        switch self {
        case .auto: return "S'adapte au réseau (Wi-Fi / cellulaire)"
        case .low: return "AAC ~48 kbps · Données réduites"
        case .normal: return "AAC 128 kbps · Équilibré"
        case .zs: return "AAC max 128–256 kbps · Meilleur flux"
        }
    }
}

struct AudioFormat: Hashable, Sendable {
    let itag: Int
    let url: URL
    let codec: String
    let kbps: Int
    let sampleRate: Int
    let contentLength: Int64
    let isHLS: Bool
    let userAgent: String

    init(
        itag: Int,
        url: URL,
        codec: String,
        kbps: Int,
        sampleRate: Int,
        contentLength: Int64,
        isHLS: Bool,
        userAgent: String = ""
    ) {
        self.itag = itag
        self.url = url
        self.codec = codec
        self.kbps = kbps
        self.sampleRate = sampleRate
        self.contentLength = contentLength
        self.isHLS = isHLS
        self.userAgent = userAgent
    }
}

struct ResolvedStream: Hashable, Sendable {
    let formats: [AudioFormat]
    let loudnessDb: Double?
    let expiresAt: Date
}

struct StreamMeta: Hashable, Sendable {
    let requestedQuality: AudioQuality
    let effectiveQuality: AudioQuality
    let codec: String
    let kbps: Int
    let sampleRate: Int
    let itag: Int
    let loudnessDb: Double?
    let networkLabel: String

    var summaryLine: String {
        let rate = sampleRate > 0 ? " · \(String(format: "%.1f", Double(sampleRate) / 1000.0).replacingOccurrences(of: ".0", with: "")) kHz" : ""
        let autoTag = requestedQuality == .auto ? " (Auto)" : ""
        let kb = kbps > 0 ? " \(kbps) kbps" : ""
        return "\(effectiveQuality.title)\(autoTag) · \(codec)\(kb)\(rate)"
    }
}

struct PlaySource: Codable, Hashable, Sendable {
    let title: String
    let kind: CollectionKind
    let id: String?

    init(title: String, kind: CollectionKind = .shelf, id: String? = nil) {
        self.title = title
        self.kind = kind
        self.id = id
    }
}

struct LocalPlaylist: Identifiable, Codable, Hashable, Sendable {
    let id: String
    var title: String
    var tracks: [Track]
    let createdAt: Date
}

struct ZSMix: Identifiable, Hashable, Sendable {
    let id: String
    let index: Int
    let title: String
    let subtitle: String
    let thumbnail: String
    let seed: Track
    let tracks: [Track]
    let accentHex: String
}

enum RepeatMode: String, Codable, Sendable {
    case off
    case all
    case one

    var next: RepeatMode {
        switch self {
        case .off: return .all
        case .all: return .one
        case .one: return .off
        }
    }

    var toastFR: String {
        switch self {
        case .off: return "Répétition désactivée"
        case .all: return "Répéter la file"
        case .one: return "Répéter ce titre"
        }
    }
}

enum AppTheme: String, CaseIterable, Codable, Identifiable, Sendable {
    case zsound
    case oled

    var id: String { rawValue }

    var title: String {
        switch self {
        case .zsound: return "Zsound Bleu"
        case .oled: return "Noir pur OLED"
        }
    }

    var subtitle: String {
        switch self {
        case .zsound: return "Bleu nuit signature & reflets verre"
        case .oled: return "Pixels éteints #000000 pour écran OLED"
        }
    }
}

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { self.errorDescription = message }
}

// MARK: - Formatting helpers

func formatTime(_ seconds: Double) -> String {
    guard seconds.isFinite && seconds >= 0 else { return "0:00" }
    let total = Int(seconds.rounded(.down))
    let h = total / 3600
    let m = (total % 3600) / 60
    let s = total % 60
    if h > 0 {
        return String(format: "%d:%02d:%02d", h, m, s)
    }
    return String(format: "%d:%02d", m, s)
}

func formatTotalDuration(_ tracks: [Track]) -> String {
    let totalSeconds = tracks.reduce(0) { $0 + max(0, $1.seconds) }
    let m = Int((Double(totalSeconds) / 60.0).rounded())
    if m >= 60 {
        return "\(m / 60) h \(m % 60) min"
    }
    return "\(m) min"
}

func pluralFR(_ count: Int, _ word: String) -> String {
    "\(count) \(word)\(count > 1 ? "s" : "")"
}

func sizedThumb(_ url: String, px: Int) -> String {
    guard !url.isEmpty else { return "" }
    if let range = url.range(of: #"=w\d+-h\d+"#, options: .regularExpression) {
        return url.replacingCharacters(in: range, with: "=w\(px)-h\(px)")
    }
    return url
}
