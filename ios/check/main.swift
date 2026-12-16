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

print("all iOS core checks ok")
