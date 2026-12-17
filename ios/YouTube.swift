// Zsound iOS: YouTube Music (InnerTube) search, browse, radio, and direct audio stream resolution.
// Foundation-only so ios/check compiles and verifies parsers on macOS before cross-compiling for iOS.
import Foundation

actor VisitorStore {
    private var visitorData: String?
    func get() -> String? { visitorData }
    func set(_ value: String?) {
        if let value, !value.isEmpty { visitorData = value }
    }
    func clear() {
        visitorData = nil
    }
}

actor ResponseCache {
    private var homeCache: (value: [Shelf], exp: Date)?
    private var moodsCache: (value: [MoodGroup], exp: Date)?
    private var moodShelves: [String: (value: [Shelf], exp: Date)] = [:]
    private var collections: [String: (value: CollectionPage, exp: Date)] = [:]
    private var artists: [String: (value: ArtistPage, exp: Date)] = [:]
    private var radios: [String: (value: [Track], exp: Date)] = [:]

    func getHome() -> [Shelf]? {
        guard let hit = homeCache, hit.exp > Date() else { return nil }
        return hit.value
    }
    func setHome(_ value: [Shelf]) {
        homeCache = (value, Date().addingTimeInterval(900))
    }

    func getMoods() -> [MoodGroup]? {
        guard let hit = moodsCache, hit.exp > Date() else { return nil }
        return hit.value
    }
    func setMoods(_ value: [MoodGroup]) {
        moodsCache = (value, Date().addingTimeInterval(21600))
    }

    func getMood(_ params: String) -> [Shelf]? {
        guard let hit = moodShelves[params], hit.exp > Date() else { return nil }
        return hit.value
    }
    func setMood(_ params: String, _ value: [Shelf]) {
        if moodShelves.count > 60 { moodShelves.removeAll(keepingCapacity: true) }
        moodShelves[params] = (value, Date().addingTimeInterval(1200))
    }

    func getCollection(_ id: String) -> CollectionPage? {
        guard let hit = collections[id], hit.exp > Date() else { return nil }
        return hit.value
    }
    func setCollection(_ id: String, _ value: CollectionPage) {
        if collections.count > 80 { collections.removeAll(keepingCapacity: true) }
        collections[id] = (value, Date().addingTimeInterval(1200))
    }

    func getArtist(_ id: String) -> ArtistPage? {
        guard let hit = artists[id], hit.exp > Date() else { return nil }
        return hit.value
    }
    func setArtist(_ id: String, _ value: ArtistPage) {
        if artists.count > 80 { artists.removeAll(keepingCapacity: true) }
        artists[id] = (value, Date().addingTimeInterval(1200))
    }

    func getRadio(_ key: String) -> [Track]? {
        guard let hit = radios[key], hit.exp > Date() else { return nil }
        return hit.value
    }
    func setRadio(_ key: String, _ value: [Track]) {
        if radios.count > 120 { radios.removeAll(keepingCapacity: true) }
        radios[key] = (value, Date().addingTimeInterval(600))
    }

    func clearAll() {
        homeCache = nil
        moodsCache = nil
        moodShelves.removeAll()
        collections.removeAll()
        artists.removeAll()
        radios.removeAll()
    }
}

enum YouTube {
    static let producerUserAgent = "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"
    static let webUserAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"

    private static let musicBase = "https://music.youtube.com/youtubei/v1/"
    private static let songsOnlyParams = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"
    private static let webClient: [String: Any] = [
        "clientName": "WEB_REMIX",
        "clientVersion": "1.20260707.12.00",
        "hl": "fr",
        "gl": "FR",
    ]
    private static let visitor = VisitorStore()
    private static let responseCache = ResponseCache()

    static func clearCache() async {
        await responseCache.clearAll()
    }

    private static let session: URLSession = {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 12
        cfg.timeoutIntervalForResource = 20
        return URLSession(configuration: cfg)
    }()

    // MARK: - Public API

    static func search(_ query: String) async throws -> [Track] {
        let body: [String: Any] = [
            "context": ["client": webClient],
            "query": query,
            "params": songsOnlyParams,
        ]
        let json = try await post("\(musicBase)search", body, [
            "Origin": "https://music.youtube.com",
            "User-Agent": webUserAgent,
        ])
        return parseSearch(json)
    }

    static func searchAll(_ query: String) async throws -> SearchResults {
        async let songsTask = search(query)
        async let unfilteredTask = post("\(musicBase)search", [
            "context": ["client": webClient],
            "query": query,
        ], [
            "Origin": "https://music.youtube.com",
            "User-Agent": webUserAgent,
        ])

        let songs = (try? await songsTask) ?? []
        let unfiltered = try? await unfilteredTask
        if songs.isEmpty, unfiltered == nil {
            throw Failure("Impossible d'effectuer la recherche.")
        }
        let parsed = unfiltered.map(parseSearchAll) ?? (top: nil, artists: [], albums: [], playlists: [])
        return SearchResults(
            top: parsed.top,
            songs: songs,
            artists: parsed.artists,
            albums: parsed.albums,
            playlists: parsed.playlists
        )
    }

    static func suggestions(_ input: String) async throws -> [String] {
        let body: [String: Any] = [
            "context": ["client": webClient],
            "input": input,
        ]
        let json = try await post("\(musicBase)music/get_search_suggestions", body, [
            "Origin": "https://music.youtube.com",
            "User-Agent": webUserAgent,
        ]) as? [String: Any]
        let contents = (json?["contents"] as? [[String: Any]]) ?? []
        let section = contents.first?["searchSuggestionsSectionRenderer"] as? [String: Any]
        let items = (section?["contents"] as? [[String: Any]]) ?? []
        let out = items.compactMap { item -> String? in
            let sugg = item["searchSuggestionRenderer"] as? [String: Any]
            let nav = sugg?["navigationEndpoint"] as? [String: Any]
            let ep = nav?["searchEndpoint"] as? [String: Any]
            return ep?["query"] as? String
        }
        return Array(out.prefix(6))
    }

    static func home(forceRefresh: Bool = false) async throws -> [Shelf] {
        if !forceRefresh, let hit = await responseCache.getHome() {
            return hit
        }
        let first = try await browse(browseId: "FEmusic_home")
        let tabContent = first["contents"] as? [String: Any]
        let single = tabContent?["singleColumnBrowseResultsRenderer"] as? [String: Any]
        let tabs = (single?["tabs"] as? [[String: Any]]) ?? []
        let tab = tabs.first?["tabRenderer"] as? [String: Any]
        let content = tab?["content"] as? [String: Any]
        var section = content?["sectionListRenderer"] as? [String: Any]
        var contents = (section?["contents"] as? [[String: Any]]) ?? []

        for _ in 0..<2 {
            let conts = (section?["continuations"] as? [[String: Any]]) ?? []
            let nextData = conts.first?["nextContinuationData"] as? [String: Any]
            guard let token = nextData?["continuation"] as? String, !token.isEmpty else { break }
            let encoded = token.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? token
            let more = try? await post(
                "\(musicBase)browse?ctoken=\(encoded)&continuation=\(encoded)&type=next",
                ["context": ["client": webClient]],
                ["Origin": "https://music.youtube.com", "User-Agent": webUserAgent]
            ) as? [String: Any]
            let contContents = more?["continuationContents"] as? [String: Any]
            section = contContents?["sectionListContinuation"] as? [String: Any]
            contents.append(contentsOf: (section?["contents"] as? [[String: Any]]) ?? [])
        }
        let out = contents.compactMap { parseShelf($0["musicCarouselShelfRenderer"]) }
        if !out.isEmpty { await responseCache.setHome(out) }
        return out
    }

    static func moods() async throws -> [MoodGroup] {
        if let hit = await responseCache.getMoods() { return hit }
        let json = try await browse(browseId: "FEmusic_moods_and_genres")
        let out = parseMoods(json)
        if !out.isEmpty { await responseCache.setMoods(out) }
        return out
    }

    static func mood(params: String) async throws -> [Shelf] {
        if let hit = await responseCache.getMood(params) { return hit }
        let json = try await browse(browseId: "FEmusic_moods_and_genres_category", params: params)
        let out: [Shelf] = sectionsOf(json).compactMap { section -> Shelf? in
            if let shelf = section["musicCarouselShelfRenderer"] {
                return parseShelf(shelf)
            }
            if let grid = section["gridRenderer"] as? [String: Any] {
                let header = (grid["header"] as? [String: Any])?["gridHeaderRenderer"] as? [String: Any]
                let title = text(header?["title"])
                let wrapped: [String: Any] = [
                    "header": ["musicCarouselShelfBasicHeaderRenderer": ["title": ["runs": [["text": title]]]]],
                    "contents": grid["items"] ?? [],
                ]
                return parseShelf(wrapped)
            }
            return nil
        }
        if !out.isEmpty { await responseCache.setMood(params, out) }
        return out
    }

    static func moodCover(params: String) async throws -> String? {
        let shelves = try await mood(params: params)
        for s in shelves {
            if let url = s.collections.first(where: { !$0.thumbnail.isEmpty })?.thumbnail {
                return url
            }
            if let url = s.tracks.first(where: { !$0.thumbnail.isEmpty })?.thumbnail {
                return url
            }
        }
        return nil
    }

    static func collection(id: String, pages: Int = 2) async throws -> CollectionPage {
        if let hit = await responseCache.getCollection(id) { return hit }
        let json = try await browse(browseId: id)
        let two = (json["contents"] as? [String: Any])?["twoColumnBrowseResultsRenderer"] as? [String: Any]
        let tabs = (two?["tabs"] as? [[String: Any]]) ?? []
        let tabContent = (tabs.first?["tabRenderer"] as? [String: Any])?["content"] as? [String: Any]
        let headSections = (tabContent?["sectionListRenderer"] as? [String: Any])?["contents"] as? [[String: Any]] ?? []
        let head = headSections.first?["musicResponsiveHeaderRenderer"] as? [String: Any]

        let title = text(head?["title"])
        let strap = head?["straplineTextOne"]
        let artist = text(strap)
        let artistId = browseId(runs(strap).first)
        let headThumbs = ((head?["thumbnail"] as? [String: Any])?["musicThumbnailRenderer"] as? [String: Any])?["thumbnail"] as? [String: Any]
        let thumbnail = hiRes(headThumbs?["thumbnails"] as? [[String: Any]])

        let secondary = (two?["secondaryContents"] as? [String: Any])?["sectionListRenderer"] as? [String: Any]
        let shelf = ((secondary?["contents"] as? [[String: Any]]) ?? []).first
        let shelfBody = (shelf?["musicShelfRenderer"] as? [String: Any]) ?? (shelf?["musicPlaylistShelfRenderer"] as? [String: Any])
        var items = (shelfBody?["contents"] as? [[String: Any]]) ?? []

        for _ in 0..<pages {
            let cont = items.last?["continuationItemRenderer"] as? [String: Any]
            let endpoint = cont?["continuationEndpoint"] as? [String: Any]
            let token = (endpoint?["continuationCommand"] as? [String: Any])?["token"] as? String
            guard let token, !token.isEmpty else { break }
            items.removeLast()
            guard let more = try? await post("\(musicBase)browse", [
                "context": ["client": webClient],
                "continuation": token,
            ], [
                "Origin": "https://music.youtube.com",
                "User-Agent": webUserAgent,
            ]) as? [String: Any] else { break }
            let actions = (more["onResponseReceivedActions"] as? [[String: Any]]) ?? []
            let append = actions.first?["appendContinuationItemsAction"] as? [String: Any]
            items.append(contentsOf: (append?["continuationItems"] as? [[String: Any]]) ?? [])
        }

        let isAlbum = id.hasPrefix("MPRE")
        let tracks = items.compactMap { item in
            parseListItem(
                item["musicResponsiveListItemRenderer"] as? [String: Any],
                fallbackArtist: artist.isEmpty ? nil : artist,
                fallbackArtistId: artistId,
                fallbackAlbum: isAlbum ? title : nil,
                fallbackAlbumId: isAlbum ? id : nil,
                fallbackThumb: thumbnail
            )
        }

        let page = CollectionPage(
            id: id,
            kind: kindOf(id) ?? .playlist,
            title: title,
            artist: artist,
            artistId: artistId,
            subtitle: text(head?["subtitle"]),
            thumbnail: thumbnail,
            tracks: tracks
        )
        await responseCache.setCollection(id, page)
        return page
    }

    static func artist(id: String) async throws -> ArtistPage {
        if let hit = await responseCache.getArtist(id) { return hit }
        let json = try await browse(browseId: id)
        let header = json["header"] as? [String: Any]
        let head = (header?["musicImmersiveHeaderRenderer"] as? [String: Any])
            ?? (header?["musicVisualHeaderRenderer"] as? [String: Any])
        let name = text(head?["title"])
        let startRadio = (head?["startRadioButton"] as? [String: Any])?["buttonRenderer"] as? [String: Any]
        let watch = (startRadio?["navigationEndpoint"] as? [String: Any])?["watchEndpoint"] as? [String: Any]
        let radioVideo = watch?["videoId"] as? String
        let radioList = watch?["playlistId"] as? String

        let subBtn = (head?["subscriptionButton"] as? [String: Any])?["subscribeButtonRenderer"] as? [String: Any]
        let subtitle = text(subBtn?["subscriberCountText"])
        let headThumbs = ((head?["thumbnail"] as? [String: Any])?["musicThumbnailRenderer"] as? [String: Any])?["thumbnail"] as? [String: Any]
        let rawThumb = hiRes(headThumbs?["thumbnails"] as? [[String: Any]])
        let thumbnail = rawThumb.replacingOccurrences(of: "=w544-h544", with: "=w1080-h1080")

        let sections = sectionsOf(json)
        let songItems = sections.compactMap { ($0["musicShelfRenderer"] as? [String: Any])?["contents"] as? [[String: Any]] }.first ?? []
        let topSongs = songItems.compactMap {
            parseListItem($0["musicResponsiveListItemRenderer"] as? [String: Any], fallbackArtist: name, fallbackArtistId: id)
        }
        let shelves = sections.compactMap { parseShelf($0["musicCarouselShelfRenderer"]) }

        let page = ArtistPage(
            id: id,
            name: name,
            subtitle: subtitle,
            thumbnail: thumbnail,
            radioVideoId: radioVideo,
            radioPlaylistId: radioList,
            topSongs: topSongs,
            shelves: shelves
        )
        await responseCache.setArtist(id, page)
        return page
    }

    static func radio(videoId: String, playlistId: String? = nil) async throws -> [Track] {
        let listId = playlistId ?? "RDAMVM\(videoId)"
        let cacheKey = "\(videoId)|\(listId)"
        if let hit = await responseCache.getRadio(cacheKey) { return hit }
        let body: [String: Any] = [
            "context": ["client": webClient],
            "videoId": videoId,
            "playlistId": listId,
            "isAudioOnly": true,
        ]
        let json = try await post("\(musicBase)next", body, [
            "Origin": "https://music.youtube.com",
            "User-Agent": webUserAgent,
        ]) as? [String: Any]
        let contents = json?["contents"] as? [String: Any]
        let single = contents?["singleColumnMusicWatchNextResultsRenderer"] as? [String: Any]
        let tabbed = single?["tabbedRenderer"] as? [String: Any]
        let watchNext = tabbed?["watchNextTabbedResultsRenderer"] as? [String: Any]
        let tabs = (watchNext?["tabs"] as? [[String: Any]]) ?? []
        let tabContent = (tabs.first?["tabRenderer"] as? [String: Any])?["content"] as? [String: Any]
        let queue = tabContent?["musicQueueRenderer"] as? [String: Any]
        let panel = (queue?["content"] as? [String: Any])?["playlistPanelRenderer"] as? [String: Any]
        let items = (panel?["contents"] as? [[String: Any]]) ?? []
        let keepSeed = listId.hasPrefix("RDEM")
        let out = items
            .compactMap { parsePanelItem($0["playlistPanelVideoRenderer"] as? [String: Any]) }
            .filter { keepSeed || $0.id != videoId }
        if !out.isEmpty { await responseCache.setRadio(cacheKey, out) }
        return out
    }

    /// Zsound Spotify-grade algorithm: blends the seed's radio with taste-graph picked seeds in parallel, then ranks & spaces artists.
    static func buildMix(
        seed: Track,
        profile: ListenerProfile,
        liked: [Track],
        recent: [Track],
        mode: AlgoMode,
        limit: Int = 30
    ) async -> [Track] {
        let extra = ZSAlgorithm.pickSeeds(current: seed, liked: liked, recent: recent, profile: profile, mode: mode)
        let allSeeds = [seed] + extra
        var radios: [[Track]] = await withTaskGroup(of: (Int, [Track]).self) { group in
            for (idx, s) in allSeeds.enumerated() {
                group.addTask {
                    let tracks = (try? await radio(videoId: s.id)) ?? []
                    return (idx, tracks)
                }
            }
            var buckets = [[Track]](repeating: [], count: allSeeds.count)
            for await (idx, tracks) in group {
                buckets[idx] = tracks
            }
            return buckets
        }
        // 2-hop vibe-anchor expansion: ensure multi-seed collaborative consensus even on cold start.
        if extra.isEmpty || radios.count < 2, let seedRadio = radios.first {
            let seedArtist = ZSAlgorithm.primaryArtist(seed)
            if let peer = seedRadio.first(where: {
                $0.id != seed.id &&
                ZSAlgorithm.primaryArtist($0) != seedArtist &&
                !ZSAlgorithm.isVariantTitle($0.title)
            }),
               let peerRadio = try? await radio(videoId: peer.id),
               !peerRadio.isEmpty {
                radios.append(peerRadio)
            }
        }
        return ZSAlgorithm.buildMix(
            seed: seed,
            radios: radios,
            profile: profile,
            mode: mode,
            limit: limit,
            diversitySeed: ZSAlgorithm.localDay()
        )
    }

    /// Generates Discover Weekly from up to 4 diverse taste-profile seeds in parallel.
    static func buildDiscoverWeekly(
        seeds: [Track],
        profile: ListenerProfile,
        excludedIds: Set<String>,
        limit: Int = 25,
        weekSeed: Int = ZSAlgorithm.localWeek()
    ) async -> [Track] {
        let targetSeeds = Array(seeds.prefix(4))
        guard !targetSeeds.isEmpty else { return [] }
        let radios: [[Track]] = await withTaskGroup(of: (Int, [Track]).self) { group in
            for (idx, s) in targetSeeds.enumerated() {
                group.addTask {
                    let tracks = (try? await radio(videoId: s.id)) ?? []
                    return (idx, tracks)
                }
            }
            var buckets = [[Track]](repeating: [], count: targetSeeds.count)
            for await (idx, tracks) in group {
                buckets[idx] = tracks
            }
            return buckets
        }
        return ZSAlgorithm.buildDiscoverWeekly(
            radios: radios,
            profile: profile,
            excludedIds: excludedIds,
            limit: limit,
            weekSeed: weekSeed
        )
    }

    // MARK: - Audio Stream Resolution (from the phone itself, PC-parity multi-client fallback)

    private struct PlayerClientConfig {
        let id: String
        let name: String
        let version: String
        let userAgent: String
        let fields: [String: Any]
    }

    private static let iosProducerClient = PlayerClientConfig(
        id: "92",
        name: "IOS_PRODUCER",
        version: "0.147.945",
        userAgent: producerUserAgent,
        fields: [
            "clientName": "IOS_PRODUCER",
            "clientVersion": "0.147.945",
            "deviceMake": "Apple",
            "deviceModel": "iPhone16,2",
            "osName": "iPhone",
            "osVersion": "18.3.2.22D82",
            "hl": "fr",
            "gl": "FR",
        ]
    )

    private static let androidVRClient = PlayerClientConfig(
        id: "28",
        name: "ANDROID_VR",
        version: "1.65.10",
        userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        fields: [
            "clientName": "ANDROID_VR",
            "clientVersion": "1.65.10",
            "deviceMake": "Oculus",
            "deviceModel": "Quest 3",
            "androidSdkVersion": 32,
            "osName": "Android",
            "osVersion": "12L",
            "hl": "fr",
            "gl": "FR",
        ]
    )

    private static let visionOSClient = PlayerClientConfig(
        id: "101",
        name: "VISIONOS",
        version: "1.02",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        fields: [
            "clientName": "VISIONOS",
            "clientVersion": "1.02",
            "deviceMake": "Apple",
            "deviceModel": "RealityDevice17,1",
            "osName": "visionOS",
            "osVersion": "26.5.23O471",
            "hl": "fr",
            "gl": "FR",
        ]
    )

    private static func ensureVisitor(forceRefresh: Bool = false) async -> String? {
        if forceRefresh {
            await visitor.clear()
        } else if let cached = await visitor.get() {
            return cached
        }
        _ = try? await suggestions("a")
        return await visitor.get()
    }

    private static func fetchPlayer(
        client: PlayerClientConfig,
        videoId: String,
        visitorData: String?
    ) async throws -> [String: Any]? {
        var clientDict = client.fields
        if let visitorData, !visitorData.isEmpty {
            clientDict["visitorData"] = visitorData
        }
        let body: [String: Any] = [
            "context": ["client": clientDict],
            "videoId": videoId,
            "contentCheckOk": true,
            "racyCheckOk": true,
        ]
        var headers: [String: String] = [
            "Origin": "https://www.youtube.com",
            "User-Agent": client.userAgent,
            "X-YouTube-Client-Name": client.id,
            "X-YouTube-Client-Version": client.version,
        ]
        if let visitorData, !visitorData.isEmpty {
            headers["X-Goog-Visitor-Id"] = visitorData
        }
        return try await post("https://www.youtube.com/youtubei/v1/player", body, headers) as? [String: Any]
    }

    private static func parseAudioStream(
        from json: [String: Any]?,
        userAgent: String
    ) -> (stream: ResolvedStream?, status: String?, reason: String?) {
        let playability = json?["playabilityStatus"] as? [String: Any]
        let status = playability?["status"] as? String
        let reason = (playability?["reason"] as? String) ?? status

        guard status == "OK" else {
            return (nil, status, reason)
        }

        let streaming = json?["streamingData"] as? [String: Any]
        let adaptive = (streaming?["adaptiveFormats"] as? [[String: Any]]) ?? []
        var formats: [AudioFormat] = adaptive.compactMap { raw in
            guard let addr = raw["url"] as? String,
                  let url = URL(string: addr),
                  let mime = raw["mimeType"] as? String,
                  mime.hasPrefix("audio/mp4")
            else { return nil }
            let itag = raw["itag"] as? Int ?? 0
            let bitrate = (raw["averageBitrate"] as? Int) ?? (raw["bitrate"] as? Int) ?? 0
            let kbps = Int((Double(bitrate) / 1000.0).rounded())
            let sampleRate = Int((raw["audioSampleRate"] as? String) ?? "") ?? (raw["audioSampleRate"] as? Int) ?? 44100
            let length = Int64((raw["contentLength"] as? String) ?? "") ?? Int64(raw["contentLength"] as? Int ?? 0)
            return AudioFormat(
                itag: itag,
                url: url,
                codec: "AAC",
                kbps: kbps > 0 ? kbps : (itag == 139 ? 48 : itag == 141 ? 256 : 128),
                sampleRate: sampleRate,
                contentLength: length,
                isHLS: false,
                userAgent: userAgent
            )
        }

        if formats.isEmpty, let hls = streaming?["hlsManifestUrl"] as? String, let hlsURL = URL(string: hls) {
            formats.append(AudioFormat(
                itag: 0,
                url: hlsURL,
                codec: "AAC HLS",
                kbps: 128,
                sampleRate: 44100,
                contentLength: 0,
                isHLS: true,
                userAgent: userAgent
            ))
        }

        guard !formats.isEmpty else {
            return (nil, status, "Pas de flux AAC compatible pour ce titre")
        }

        let audioConfig = (json?["playerConfig"] as? [String: Any])?["audioConfig"] as? [String: Any]
        let loudnessDb = audioConfig?["loudnessDb"] as? Double

        let exp = formats.compactMap { format -> Date? in
            guard let comp = URLComponents(url: format.url, resolvingAgainstBaseURL: false),
                  let raw = comp.queryItems?.first(where: { $0.name == "expire" })?.value,
                  let ts = TimeInterval(raw)
            else { return nil }
            return Date(timeIntervalSince1970: ts)
        }.min() ?? Date().addingTimeInterval(4 * 3600)

        return (ResolvedStream(formats: formats, loudnessDb: loudnessDb, expiresAt: exp.addingTimeInterval(-600)), status, nil)
    }

    static func resolveAudio(_ videoId: String) async throws -> ResolvedStream {
        var lastStatus: String?
        var lastReason: String?

        // 1. IOS_PRODUCER without stale web visitorData
        if let json = try? await fetchPlayer(client: iosProducerClient, videoId: videoId, visitorData: nil) {
            let parsed = parseAudioStream(from: json, userAgent: iosProducerClient.userAgent)
            if let stream = parsed.stream { return stream }
            lastStatus = parsed.status
            lastReason = parsed.reason
        }

        // 2. ANDROID_VR with anonymous visitorData
        let v1 = await ensureVisitor(forceRefresh: false)
        if let json = try? await fetchPlayer(client: androidVRClient, videoId: videoId, visitorData: v1) {
            let parsed = parseAudioStream(from: json, userAgent: androidVRClient.userAgent)
            if let stream = parsed.stream { return stream }
            lastStatus = parsed.status
            lastReason = parsed.reason
        }

        // 3. Refresh visitorData and try VISIONOS
        let v2 = await ensureVisitor(forceRefresh: true)
        if let json = try? await fetchPlayer(client: visionOSClient, videoId: videoId, visitorData: v2) {
            let parsed = parseAudioStream(from: json, userAgent: visionOSClient.userAgent)
            if let stream = parsed.stream { return stream }
            lastStatus = parsed.status
            lastReason = parsed.reason
        }

        // 4. Retry ANDROID_VR with fresh visitorData
        if let json = try? await fetchPlayer(client: androidVRClient, videoId: videoId, visitorData: v2) {
            let parsed = parseAudioStream(from: json, userAgent: androidVRClient.userAgent)
            if let stream = parsed.stream { return stream }
            lastStatus = parsed.status
            lastReason = parsed.reason
        }

        if lastStatus == "LOGIN_REQUIRED" {
            throw Failure("YouTube demande une vérification anti-bot sur ce réseau (réessaie dans un instant ou en 4G/5G).")
        }
        throw Failure("YouTube refuse ce titre : \(lastReason ?? "indisponible")")
    }

    static func audioURL(_ id: String) async throws -> URL {
        let resolved = try await resolveAudio(id)
        guard let picked = pickFormat(from: resolved, quality: .zs, isCellular: false, isConstrained: false) else {
            throw Failure("Pas de flux AAC pour ce titre")
        }
        return picked.0.url
    }

    /// Selects the best matching AAC stream for the requested quality & current network conditions.
    static func pickFormat(
        from resolved: ResolvedStream,
        quality: AudioQuality,
        isCellular: Bool,
        isConstrained: Bool
    ) -> (AudioFormat, AudioQuality)? {
        guard !resolved.formats.isEmpty else { return nil }
        let effective: AudioQuality
        switch quality {
        case .auto:
            if isConstrained { effective = .low }
            else if isCellular { effective = .normal }
            else { effective = .zs }
        default:
            effective = quality
        }

        let formats = resolved.formats
        switch effective {
        case .low:
            if let f = formats.first(where: { $0.itag == 139 }) { return (f, .low) }
            if let minF = formats.min(by: { $0.kbps < $1.kbps }) { return (minF, .low) }
        case .normal:
            if let f = formats.first(where: { $0.itag == 140 }) { return (f, .normal) }
            if let near = formats.min(by: { abs($0.kbps - 128) < abs($1.kbps - 128) }) { return (near, .normal) }
        case .zs, .auto:
            if let f = formats.first(where: { $0.itag == 141 }) { return (f, .zs) }
            if let maxF = formats.max(by: { $0.kbps < $1.kbps }) { return (maxF, .zs) }
        }
        return formats.first.map { ($0, effective) }
    }

    // MARK: - Parsers (tested in ios/check)

    static func parseDuration(_ s: String?) -> Int {
        guard let s, !s.isEmpty else { return 0 }
        let parts = s.split(separator: ":")
        guard parts.count == 2 || parts.count == 3 else { return 0 }
        var total = 0
        for (idx, p) in parts.enumerated() {
            guard let n = Int(p) else { return 0 }
            if idx > 0 && p.count != 2 { return 0 }
            total = total * 60 + n
        }
        return total
    }

    static func parseSearch(_ node: Any) -> [Track] {
        if let list = node as? [Any] { return list.flatMap(parseSearch) }
        guard let dict = node as? [String: Any] else { return [] }
        if let row = dict["musicResponsiveListItemRenderer"] as? [String: Any] {
            return parseListItem(row).map { [$0] } ?? []
        }
        return dict.values.flatMap(parseSearch)
    }

    static func parseSearchAll(_ node: Any) -> (top: CollectionItem?, artists: [CollectionItem], albums: [CollectionItem], playlists: [CollectionItem]) {
        guard let dict = node as? [String: Any] else { return (nil, [], [], []) }
        let contents = dict["contents"] as? [String: Any]
        let tabbed = contents?["tabbedSearchResultsRenderer"] as? [String: Any]
        let tabs = (tabbed?["tabs"] as? [[String: Any]]) ?? []
        let tabContent = (tabs.first?["tabRenderer"] as? [String: Any])?["content"] as? [String: Any]
        let sections = (tabContent?["sectionListRenderer"] as? [String: Any])?["contents"] as? [[String: Any]] ?? []

        var top: CollectionItem?
        var artists: [CollectionItem] = []
        var albums: [CollectionItem] = []
        var playlists: [CollectionItem] = []

        for s in sections {
            if let card = s["musicCardShelfRenderer"] as? [String: Any] {
                let titleRuns = runs(card["title"])
                if let cardId = browseId(titleRuns.first), let kind = kindOf(cardId) {
                    let sub = text(card["subtitle"])
                    top = CollectionItem(
                        id: cardId,
                        kind: kind,
                        title: text(card["title"]),
                        subtitle: sub,
                        thumbnail: thumbs(card)
                    )
                    continue
                }
            }
            let list = ((s["itemSectionRenderer"] as? [String: Any])?["contents"] as? [[String: Any]])
                ?? ((s["musicShelfRenderer"] as? [String: Any])?["contents"] as? [[String: Any]])
                ?? []
            for c in list {
                guard let it = c["musicResponsiveListItemRenderer"] as? [String: Any],
                      let pt = pageType(it),
                      let col = toCollection(it)
                else { continue }
                if pt == "MUSIC_PAGE_TYPE_ARTIST" { artists.append(col) }
                else if pt == "MUSIC_PAGE_TYPE_ALBUM" { albums.append(col) }
                else if pt == "MUSIC_PAGE_TYPE_PLAYLIST" { playlists.append(col) }
            }
        }
        return (top, artists, albums, playlists)
    }

    static func parseMoods(_ node: Any) -> [MoodGroup] {
        sectionsOf(node).compactMap { g in
            guard let grid = g["gridRenderer"] as? [String: Any] else { return nil }
            let header = (grid["header"] as? [String: Any])?["gridHeaderRenderer"] as? [String: Any]
            let title = text(header?["title"])
            let items = ((grid["items"] as? [[String: Any]]) ?? []).compactMap { item -> MoodItem? in
                guard let btn = item["musicNavigationButtonRenderer"] as? [String: Any] else { return nil }
                let label = text(btn["buttonText"])
                let click = btn["clickCommand"] as? [String: Any]
                let ep = click?["browseEndpoint"] as? [String: Any]
                let params = (ep?["params"] as? String) ?? ""
                let stripe = ((btn["solid"] as? [String: Any])?["leftStripeColor"] as? NSNumber)?.int64Value ?? 0x2a5bf0
                let rgb = Int(stripe & 0xffffff)
                let hex = String(format: "#%06x", rgb)
                return MoodItem(title: label, params: params, colorHex: hex)
            }
            return items.isEmpty ? nil : MoodGroup(title: title, items: items)
        }
    }

    static func parseShelf(_ node: Any?) -> Shelf? {
        guard let c = node as? [String: Any] else { return nil }
        let header = (c["header"] as? [String: Any])?["musicCarouselShelfBasicHeaderRenderer"] as? [String: Any]
        let title = text(header?["title"])
        guard !title.isEmpty else { return nil }

        var tracks: [Track] = []
        var collections: [CollectionItem] = []

        for item in (c["contents"] as? [[String: Any]]) ?? [] {
            if let listRow = item["musicResponsiveListItemRenderer"] as? [String: Any] {
                if let t = parseListItem(listRow) { tracks.append(t) }
                continue
            }
            guard let r = item["musicTwoRowItemRenderer"] as? [String: Any] else { continue }
            let thumb = thumbs(r)
            let nav = r["navigationEndpoint"] as? [String: Any]
            if let videoId = (nav?["watchEndpoint"] as? [String: Any])?["videoId"] as? String {
                let subRuns = runs(r["subtitle"])
                let a = artistOf(subRuns, fallback: text(r["subtitle"]))
                tracks.append(Track(
                    id: videoId,
                    title: text(r["title"]),
                    artist: a.artist,
                    artistId: a.artistId,
                    seconds: 0,
                    thumbnail: thumb
                ))
                continue
            }
            if let id = browseId(r), let kind = kindOf(id) {
                collections.append(CollectionItem(
                    id: id,
                    kind: kind,
                    title: text(r["title"]),
                    subtitle: text(r["subtitle"]),
                    thumbnail: thumb
                ))
            }
        }
        return (tracks.isEmpty && collections.isEmpty) ? nil : Shelf(title: title, tracks: tracks, collections: collections)
    }

    // MARK: - Private InnerTube helpers

    private static func browse(browseId: String, params: String? = nil) async throws -> [String: Any] {
        var body: [String: Any] = [
            "context": ["client": webClient],
            "browseId": browseId,
        ]
        if let params, !params.isEmpty { body["params"] = params }
        guard let json = try await post("\(musicBase)browse", body, [
            "Origin": "https://music.youtube.com",
            "User-Agent": webUserAgent,
        ]) as? [String: Any] else {
            throw Failure("Réponse invalide de YouTube Music")
        }
        return json
    }

    private static func post(_ address: String, _ body: [String: Any], _ headers: [String: String]) async throws -> Any {
        let separator = address.contains("?") ? "&" : "?"
        guard let url = URL(string: "\(address)\(separator)prettyPrint=false") else {
            throw Failure("URL invalide")
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await session.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw Failure("YouTube HTTP \(code)") }
        let json = try JSONSerialization.jsonObject(with: data)
        if let dict = json as? [String: Any],
           let rc = dict["responseContext"] as? [String: Any],
           let vd = rc["visitorData"] as? String {
            await visitor.set(vd)
        }
        return json
    }

    private static func sectionsOf(_ node: Any) -> [[String: Any]] {
        guard let j = node as? [String: Any] else { return [] }
        let contents = j["contents"] as? [String: Any]
        let single = contents?["singleColumnBrowseResultsRenderer"] as? [String: Any]
        let tabs = (single?["tabs"] as? [[String: Any]]) ?? []
        let tabContent = (tabs.first?["tabRenderer"] as? [String: Any])?["content"] as? [String: Any]
        return (tabContent?["sectionListRenderer"] as? [String: Any])?["contents"] as? [[String: Any]] ?? []
    }

    private static func runs(_ t: Any?) -> [[String: Any]] {
        (t as? [String: Any])?["runs"] as? [[String: Any]] ?? []
    }

    private static func text(_ t: Any?) -> String {
        runs(t).compactMap { $0["text"] as? String }.joined()
    }

    private static func pageType(_ r: [String: Any]?) -> String? {
        let nav = r?["navigationEndpoint"] as? [String: Any]
        let browse = nav?["browseEndpoint"] as? [String: Any]
        let cfg = browse?["browseEndpointContextSupportedConfigs"] as? [String: Any]
        let music = cfg?["browseEndpointContextMusicConfig"] as? [String: Any]
        return music?["pageType"] as? String
    }

    private static func browseId(_ r: [String: Any]?) -> String? {
        let nav = r?["navigationEndpoint"] as? [String: Any]
        let browse = nav?["browseEndpoint"] as? [String: Any]
        return browse?["browseId"] as? String
    }

    private static func kindOf(_ id: String?) -> CollectionKind? {
        guard let id else { return nil }
        if id.hasPrefix("MPRE") || id.hasPrefix("OLAK") { return .album }
        if id.hasPrefix("UC") { return .artist }
        if id.hasPrefix("VL") || id.hasPrefix("PL") || id.hasPrefix("RD") { return .playlist }
        return nil
    }

    private static func hiRes(_ list: [[String: Any]]?) -> String {
        let raw = (list?.last?["url"] as? String) ?? ""
        return sizedThumb(raw, px: 544)
    }

    private static func thumbs(_ r: [String: Any]?) -> String {
        let t1 = ((r?["thumbnail"] as? [String: Any])?["musicThumbnailRenderer"] as? [String: Any])?["thumbnail"] as? [String: Any]
        let t2 = ((r?["thumbnailRenderer"] as? [String: Any])?["musicThumbnailRenderer"] as? [String: Any])?["thumbnail"] as? [String: Any]
        return hiRes((t1?["thumbnails"] as? [[String: Any]]) ?? (t2?["thumbnails"] as? [[String: Any]]))
    }

    private static func isArtist(_ r: [String: Any]) -> Bool {
        pageType(r) == "MUSIC_PAGE_TYPE_ARTIST"
    }

    private static func isSeparator(_ s: String) -> Bool {
        let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty || trimmed == "•" || trimmed == "&" || trimmed == ","
    }

    static func bylineArtists(_ rs: [[String: Any]]) -> [String] {
        guard let first = rs.firstIndex(where: isArtist) else { return [] }
        var a = first
        while a > 0 && ((rs[a - 1]["text"] as? String)?.trimmingCharacters(in: .whitespaces) != "•") { a -= 1 }
        var b = first
        while b < rs.count - 1 && ((rs[b + 1]["text"] as? String)?.trimmingCharacters(in: .whitespaces) != "•") { b += 1 }
        var names: [String] = []
        for r in rs[a...b] {
            if isArtist(r) {
                if let t = (r["text"] as? String)?.trimmingCharacters(in: .whitespaces), !t.isEmpty {
                    names.append(t)
                }
                continue
            }
            let raw = (r["text"] as? String) ?? ""
            let parts = raw.replacingOccurrences(of: " feat. ", with: ",")
                .replacingOccurrences(of: " ft. ", with: ",")
                .replacingOccurrences(of: " & ", with: ",")
                .replacingOccurrences(of: " et ", with: ",")
                .replacingOccurrences(of: " × ", with: ",")
                .components(separatedBy: ",")
            for p in parts {
                let t = p.trimmingCharacters(in: .whitespaces)
                if !t.isEmpty { names.append(t) }
            }
        }
        return names
    }

    private static func artistOf(_ rs: [[String: Any]], fallback: String?) -> (artist: String, artistId: String?) {
        let names = bylineArtists(rs)
        let ids = rs.filter(isArtist).compactMap(browseId)
        let artist = names.isEmpty ? (fallback?.isEmpty == false ? fallback! : "Inconnu") : names.joined(separator: ", ")
        return (artist, ids.first)
    }

    private static func toCollection(_ it: [String: Any]) -> CollectionItem? {
        guard let id = browseId(it), let kind = kindOf(id) else { return nil }
        let cols = (it["flexColumns"] as? [[String: Any]]) ?? []
        let c0 = (cols.first?["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"]
        let c1 = cols.count > 1 ? (cols[1]["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"] : nil
        let title = text(c0).isEmpty ? text(it["title"]) : text(c0)
        let sub = text(c1).isEmpty ? text(it["subtitle"]) : text(c1)
        return CollectionItem(id: id, kind: kind, title: title, subtitle: sub, thumbnail: thumbs(it))
    }

    static func parseListItem(
        _ it: [String: Any]?,
        fallbackArtist: String? = nil,
        fallbackArtistId: String? = nil,
        fallbackAlbum: String? = nil,
        fallbackAlbumId: String? = nil,
        fallbackThumb: String? = nil
    ) -> Track? {
        guard let it else { return nil }
        let overlayWatch = ((((it["overlay"] as? [String: Any])?["musicItemThumbnailOverlayRenderer"] as? [String: Any])?["content"] as? [String: Any])?["musicPlayButtonRenderer"] as? [String: Any])?["playNavigationEndpoint"] as? [String: Any]
        let id = ((it["playlistItemData"] as? [String: Any])?["videoId"] as? String)
            ?? ((overlayWatch?["watchEndpoint"] as? [String: Any])?["videoId"] as? String)
        guard let id, !id.isEmpty else { return nil }

        let flex = (it["flexColumns"] as? [[String: Any]]) ?? []
        let cols = flex.map { ($0["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"] }
        let title = text(cols.first ?? nil)

        let metaCols = Array(cols.dropFirst())
        let metaRuns = metaCols.flatMap { runs($0) }
        let fixedCol = ((it["fixedColumns"] as? [[String: Any]])?.first?["musicResponsiveListItemFixedColumnRenderer"] as? [String: Any])?["text"]
        let fixedRuns = runs(fixedCol)

        let artistCol = metaCols.map { runs($0) }.first { rs in rs.contains(where: isArtist) } ?? []
        let firstMeta = runs(cols.count > 1 ? cols[1] : nil).first { r in
            let t = (r["text"] as? String) ?? ""
            return !isSeparator(t) && parseDuration(t) == 0
        }?["text"] as? String

        let bulletParts = (firstMeta?.contains(" • ") == true)
            ? firstMeta!.components(separatedBy: " • ").map { $0.trimmingCharacters(in: .whitespaces) }
            : []
        let resolvedFirstMeta = bulletParts.first ?? firstMeta

        let albumRun = metaRuns.first { pageType($0) == "MUSIC_PAGE_TYPE_ALBUM" }
        let durText = (metaRuns + fixedRuns).compactMap { $0["text"] as? String }.first { parseDuration($0) > 0 }
            ?? bulletParts.last(where: { parseDuration($0) > 0 })

        let a = artistOf(artistCol, fallback: resolvedFirstMeta ?? fallbackArtist)
        let thumb = thumbs(it)

        return Track(
            id: id,
            title: title.isEmpty ? "Inconnu" : title,
            artist: a.artist,
            artistId: a.artistId ?? fallbackArtistId,
            album: (albumRun?["text"] as? String) ?? fallbackAlbum ?? "",
            albumId: browseId(albumRun) ?? fallbackAlbumId,
            seconds: parseDuration(durText),
            thumbnail: thumb.isEmpty ? (fallbackThumb ?? "") : thumb
        )
    }

    private static func parsePanelItem(_ v: [String: Any]?) -> Track? {
        guard let v, let id = v["videoId"] as? String, !id.isEmpty else { return nil }
        let by = runs(v["longBylineText"])
        let albumRun = by.first { pageType($0) == "MUSIC_PAGE_TYPE_ALBUM" }
        let fb = by.first?["text"] as? String
        let a = artistOf(by, fallback: fb)
        let thumbsArr = (v["thumbnail"] as? [String: Any])?["thumbnails"] as? [[String: Any]]
        return Track(
            id: id,
            title: text(v["title"]).isEmpty ? "Inconnu" : text(v["title"]),
            artist: a.artist,
            artistId: a.artistId,
            album: (albumRun?["text"] as? String) ?? "",
            albumId: browseId(albumRun),
            seconds: parseDuration(text(v["lengthText"])),
            thumbnail: hiRes(thumbsArr)
        )
    }
}
