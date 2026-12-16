// Run by the build: the search parser keeps the order, reads "artist • album • m:ss", and drops rows with no song.
import Foundation

func row(_ id: String?, _ title: String, _ meta: String) -> String {
    let data = id.map { "\"playlistItemData\":{\"videoId\":\"\($0)\"}," } ?? ""
    let column = { (s: String) in "{\"musicResponsiveListItemFlexColumnRenderer\":{\"text\":{\"runs\":[{\"text\":\"\(s)\"}]}}}" }
    return "{\"musicResponsiveListItemRenderer\":{\(data)\"flexColumns\":[\(column(title)),\(column(meta))]}}"
}

let json = "{\"contents\":[\(row("aaaaaaaaaaa", "Allo Doudou", "Niska • Allo Doudou • 2:51")),\(row(nil, "x", "y")),\(row("bbbbbbbbbbb", "Long", "A • B • 1:02:03"))]}"
let tracks = YouTube.parseSearch(try JSONSerialization.jsonObject(with: Data(json.utf8)))
precondition(tracks == [
    Track(id: "aaaaaaaaaaa", title: "Allo Doudou", artist: "Niska", seconds: 171),
    Track(id: "bbbbbbbbbbb", title: "Long", artist: "A", seconds: 3723),
], "search parser: \(tracks)")
print("search parser ok")
