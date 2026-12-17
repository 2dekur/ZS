// Run by the CI build before cross-compiling for iOS: verifies search, moods, audio quality selection, and LRC lyrics parsing.
import Foundation

func row(_ id: String?, _ title: String, _ meta: String) -> String {
    let data = id.map { "\"playlistItemData\":{\"videoId\":\"\($0)\"}," } ?? ""
    let column = { (s: String) in "{\"musicResponsiveListItemFlexColumnRenderer\":{\"text\":{\"runs\":[{\"text\":\"\(s)\"}]}}}" }
    return "{\"musicResponsiveListItemRenderer\":{\(data)\"flexColumns\":[\(column(title)),\(column(meta))]}}"
}

// 1. Search parser
let searchJSON = "{\"contents\":[\(row("aaaaaaaaaaa", "Allo Doudou", "Niska • Allo Doudou • 2:51")),\(row(nil, "x", "y")),\(row("bbbbbbbbbbb", "Long", "A • B • 1:02:03"))]}"
let tracks = YouTube.parseSearch(try JSONSerialization.jsonObject(with: Data(searchJSON.utf8)))
precondition(tracks == [
    Track(id: "aaaaaaaaaaa", title: "Allo Doudou", artist: "Niska", seconds: 171),
    Track(id: "bbbbbbbbbbb", title: "Long", artist: "A", seconds: 3723),
], "search parser failed: \(tracks)")

// 2. Moods parser
let moodsJSON = """
{
  "contents": {
    "singleColumnBrowseResultsRenderer": {
      "tabs": [{
        "tabRenderer": {
          "content": {
            "sectionListRenderer": {
              "contents": [{
                "gridRenderer": {
                  "header": { "gridHeaderRenderer": { "title": { "runs": [{ "text": "Genres" }] } } },
                  "items": [{
                    "musicNavigationButtonRenderer": {
                      "buttonText": { "runs": [{ "text": "Rap français" }] },
                      "solid": { "leftStripeColor": 4280966128 },
                      "clickCommand": { "browseEndpoint": { "params": "ggMPOg1uX2x4" } }
                    }
                  }]
                }
              }]
            }
          }
        }
      }]
    }
  }
}
"""
let moodGroups = YouTube.parseMoods(try JSONSerialization.jsonObject(with: Data(moodsJSON.utf8)))
precondition(moodGroups.count == 1 && moodGroups[0].title == "Genres", "moods group failed")
precondition(moodGroups[0].items.first?.title == "Rap français" && moodGroups[0].items.first?.params == "ggMPOg1uX2x4", "mood item failed")
precondition(moodGroups[0].items.first?.colorHex == "#2a5bf0", "mood hex failed: \(moodGroups[0].items.first?.colorHex ?? "")")

// 3. Audio quality picker
let sampleStream = ResolvedStream(
    formats: [
        AudioFormat(itag: 139, url: URL(string: "https://example.com/139")!, codec: "AAC", kbps: 48, sampleRate: 22050, contentLength: 1000, isHLS: false),
        AudioFormat(itag: 140, url: URL(string: "https://example.com/140")!, codec: "AAC", kbps: 128, sampleRate: 44100, contentLength: 2000, isHLS: false),
        AudioFormat(itag: 141, url: URL(string: "https://example.com/141")!, codec: "AAC", kbps: 256, sampleRate: 44100, contentLength: 4000, isHLS: false),
    ],
    loudnessDb: -4.2,
    expiresAt: Date().addingTimeInterval(3600)
)
let lowPick = YouTube.pickFormat(from: sampleStream, quality: .low, isCellular: false, isConstrained: false)
precondition(lowPick?.0.itag == 139 && lowPick?.1 == .low, "low quality pick failed")

let normPick = YouTube.pickFormat(from: sampleStream, quality: .normal, isCellular: false, isConstrained: false)
precondition(normPick?.0.itag == 140 && normPick?.1 == .normal, "normal quality pick failed")

let zsPick = YouTube.pickFormat(from: sampleStream, quality: .zs, isCellular: false, isConstrained: false)
precondition(zsPick?.0.itag == 141 && zsPick?.1 == .zs, "zs quality pick failed")

let autoWifi = YouTube.pickFormat(from: sampleStream, quality: .auto, isCellular: false, isConstrained: false)
precondition(autoWifi?.1 == .zs && autoWifi?.0.itag == 141, "auto wifi pick failed")

let autoCell = YouTube.pickFormat(from: sampleStream, quality: .auto, isCellular: true, isConstrained: false)
precondition(autoCell?.1 == .normal && autoCell?.0.itag == 140, "auto cellular pick failed")

let autoConstrained = YouTube.pickFormat(from: sampleStream, quality: .auto, isCellular: true, isConstrained: true)
precondition(autoConstrained?.1 == .low && autoConstrained?.0.itag == 139, "auto constrained pick failed")

// 4. LRC lyrics parser
let lrc = """
[00:15.50]Deuxième ligne
[00:05.00]Première ligne
[00:25.00]
[00:10.25][00:30.00]Refrain
"""
let parsedLrc = LyricsService.parseLRC(lrc)
precondition(parsedLrc.count == 4, "lrc count failed: \(parsedLrc.count)")
precondition(parsedLrc[0].text == "Première ligne" && parsedLrc[0].time == 5.0, "lrc order failed")
precondition(parsedLrc[1].text == "Refrain" && parsedLrc[1].time == 10.25, "lrc multi-stamp failed")
precondition(parsedLrc[2].text == "Deuxième ligne", "lrc line 2 failed")
precondition(parsedLrc[3].text == "Refrain" && parsedLrc[3].time == 30.0, "lrc line 3 failed")

// 5. ZSAlgorithm (PC port)
let keySample = Track(id: "k1", title: "Mélo Décalé (Live) - Remastered", artist: "Tiakola, Leto", seconds: 180)
precondition(ZSAlgorithm.trackKey(keySample) == "melo decale|tiakola", "trackKey failed: \(ZSAlgorithm.trackKey(keySample))")

let seedTrack = Track(id: "s0", title: "Canon", artist: "La Mano 1.9", seconds: 170)
let radioA = [
    Track(id: "r1", title: "Canon (Slowed + Reverb)", artist: "La Mano 1.9", seconds: 200), // variant filtered
    Track(id: "r2", title: "Track Skip", artist: "BadArtist", seconds: 160), // skipped >= 2
    Track(id: "r3", title: "Track A", artist: "Artiste A", seconds: 170),
    Track(id: "r4", title: "Track A2", artist: "Artiste A", seconds: 175),
    Track(id: "r5", title: "Track B", artist: "Artiste B", seconds: 180),
]
let radioB = [
    Track(id: "r5", title: "Track B", artist: "Artiste B", seconds: 180), // consensus boost
    Track(id: "r6", title: "Track C", artist: "Artiste C", seconds: 190),
]
let prof = ListenerProfile(
    likedArtists: ["artiste b"],
    knownArtists: ["artiste b"],
    recentIds: [],
    skippedTracks: ["r2": 2],
    skippedArtists: [:]
)
let mix = ZSAlgorithm.buildMix(seed: seedTrack, radios: [radioA, radioB], profile: prof, mode: .balanced, limit: 10)
precondition(!mix.contains(where: { $0.id == "r1" || $0.id == "r2" }), "buildMix filter failed")
precondition(mix.first?.id == "r5", "buildMix ranking/consensus failed: \(mix.map(\.id))")
// Artist gap >= 2 in balanced mode: r3 and r4 (both Artiste A) should be separated by r6 (Artiste C)
if let i3 = mix.firstIndex(where: { $0.id == "r3" }), let i4 = mix.firstIndex(where: { $0.id == "r4" }) {
    precondition(abs(i4 - i3) >= 2, "buildMix artist gap failed")
}

let interleaved = ZSAlgorithm.interleave([1, 2, 3, 4, 5], with: [99], every: 4)
precondition(interleaved == [1, 2, 3, 4, 99, 5], "interleave failed: \(interleaved)")

let now = Date()
let log = [
    PlayRecord(track: seedTrack, at: now, secs: 120),
    PlayRecord(track: seedTrack, at: now, secs: 120),
    PlayRecord(track: seedTrack, at: now, secs: 120),
    PlayRecord(track: Track(id: "short", title: "Skip", artist: "X", seconds: 200), at: now, secs: 5),
]
precondition(ZSAlgorithm.onRepeat(log: log, now: now).map(\.id) == ["s0"], "onRepeat failed")
let summary = ZSAlgorithm.summarize(log: log, since: now.addingTimeInterval(-60))
precondition(summary.plays == 3 && summary.minutes == 6, "summarize failed: \(summary)")
precondition(ZSAlgorithm.zsMixSeeds(log: log, liked: [], recent: [], now: now).map(\.id) == ["s0"], "zsMixSeeds failed")

// 6. ZSAlgorithm v2 (Spotify-grade taste profile, co-listening graph, Discover Weekly, session rerank)
let featTrack = Track(id: "ft1", title: "Collab (feat. Niska)", artist: "Tiakola, Leto & SDM", seconds: 190)
let extracted = ZSAlgorithm.allArtists(featTrack)
precondition(extracted == ["tiakola", "leto", "sdm", "niska"], "allArtists failed: \(extracted)")

let tasteRecentTrack = Track(id: "tr1", title: "Hit Recent", artist: "Artiste Recent", seconds: 200)
let tasteOldTrack = Track(id: "tr2", title: "Hit Old", artist: "Artiste Old", seconds: 200)
let tasteSkipTrack = Track(id: "tr3", title: "Skip Track", artist: "Artiste Skip", seconds: 200)
let tasteCoTrack = Track(id: "tr4", title: "Co Listen", artist: "Artiste Graph", seconds: 200)
let dislikedTrack = Track(id: "bad1", title: "Disliked", artist: "Artiste Bad", seconds: 180)

let tasteLog = [
    PlayRecord(track: tasteRecentTrack, at: now.addingTimeInterval(-2 * 86_400), secs: 190),
    PlayRecord(track: tasteCoTrack, at: now.addingTimeInterval(-2 * 86_400 + 300), secs: 185),
    PlayRecord(track: tasteOldTrack, at: now.addingTimeInterval(-60 * 86_400), secs: 120),
    PlayRecord(track: tasteSkipTrack, at: now.addingTimeInterval(-86_400), secs: 6),
]
let tasteProfile = ZSAlgorithm.buildTasteProfile(
    log: tasteLog,
    likes: [tasteRecentTrack],
    playlists: [],
    saved: [],
    recents: [],
    skippedTracks: ["tr3": 1],
    skippedArtists: ["artiste skip": 1],
    dislikedTrackIds: [dislikedTrack.id],
    now: now
)
let affRecent = tasteProfile.artistAffinity["artiste recent"] ?? 0
let affOld = tasteProfile.artistAffinity["artiste old"] ?? 0
let affSkip = tasteProfile.artistAffinity["artiste skip"] ?? 0
precondition(affRecent > affOld && affOld > affSkip, "taste time-decay/skip failed: \(affRecent) vs \(affOld) vs \(affSkip)")
precondition((tasteProfile.artistGraph["artiste recent"]?["artiste graph"] ?? 0) > 0, "artistGraph co-listening edge failed")
precondition(tasteProfile.dislikedTrackIds.contains("bad1"), "dislikedTrackIds missing")

var mixProf = tasteProfile
mixProf.session = SessionContext(boostedArtists: ["artiste graph"], penalizedArtists: ["artiste penalise"], playedIds: ["played1"], seedArtists: ["artiste recent"])
let candPlayed = Track(id: "played1", title: "Deja Lu", artist: "Artiste Graph", seconds: 180)
let candDisliked = Track(id: "bad1", title: "Non Merci", artist: "Artiste Graph", seconds: 180)
let candPenalized = Track(id: "pen1", title: "Penalized", artist: "Artiste Penalise", seconds: 180)
let candBoosted = Track(id: "bst1", title: "Boosted", artist: "Artiste Graph", seconds: 180)
let mixV2 = ZSAlgorithm.buildMix(
    seed: tasteRecentTrack,
    radios: [[candPlayed, candDisliked, candPenalized, candBoosted]],
    profile: mixProf,
    mode: .balanced,
    limit: 10
)
precondition(!mixV2.contains(where: { $0.id == "played1" || $0.id == "bad1" }), "buildMix v2 hard filter failed")
precondition(mixV2.first?.id == "bst1", "buildMix v2 session boost/penalty failed: \(mixV2.map(\.id))")

let dw = ZSAlgorithm.buildDiscoverWeekly(
    radios: [[
        tasteRecentTrack, // excluded
        Track(id: "dw1", title: "New A1", artist: "New Artist A", seconds: 180),
        Track(id: "dw2", title: "New A2", artist: "New Artist A", seconds: 180), // same artist
        Track(id: "dw3", title: "New B1", artist: "Artiste Graph", seconds: 180),
    ]],
    profile: tasteProfile,
    excludedIds: Set([tasteRecentTrack.id]),
    limit: 10,
    weekSeed: 202650
)
precondition(!dw.contains(where: { $0.id == tasteRecentTrack.id }), "discoverWeekly excluded track failed")
let dwArtists = dw.map(ZSAlgorithm.primaryArtist)
precondition(Set(dwArtists).count == dwArtists.count, "discoverWeekly unique artist rule failed")

let reranked = ZSAlgorithm.rerankRemainingQueue([candPenalized, candDisliked, candBoosted], profile: mixProf)
precondition(reranked.map(\.id) == ["bst1", "pen1"], "rerankRemainingQueue failed: \(reranked.map(\.id))")

let clusters = ZSAlgorithm.zsMixClusters(profile: tasteProfile, log: tasteLog, liked: [tasteRecentTrack], recent: [tasteCoTrack], now: now, count: 4)
precondition(clusters.first?.relatedArtistNames.contains("Artiste Graph") == true, "zsMixClusters graph pairing failed")

precondition(ZSAlgorithm.isVariantTitle("MMA (Lyrics)"), "variantRegex failed on Lyrics")
precondition(ZSAlgorithm.isVariantTitle("MMA (TikTok Version)"), "variantRegex failed on TikTok")
precondition(!ZSAlgorithm.isVariantTitle("MMA") && !ZSAlgorithm.isVariantTitle("Mélo Décalé"), "variantRegex false positive on studio title")

print("all iOS core checks ok")
