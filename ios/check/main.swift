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

print("all iOS core checks ok")
