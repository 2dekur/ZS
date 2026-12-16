// Prototype: search, play, and keep playing (next song included) with the screen locked.
import AVFoundation
import Combine
import MediaPlayer
import SwiftUI
import UIKit

@MainActor
final class Player: ObservableObject {
    @Published var results: [Track] = []
    @Published var current: Track?
    @Published var playing = false
    @Published var message = ""
    private let audio = AVPlayer()
    private var queue: [Track] = []
    private var index = 0
    private var statusWatch: AnyCancellable?

    init() {
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.skip(1) }
        }
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.addTarget { [weak self] _ in Task { @MainActor in self?.setPlaying(true) }; return .success }
        center.pauseCommand.addTarget { [weak self] _ in Task { @MainActor in self?.setPlaying(false) }; return .success }
        center.nextTrackCommand.addTarget { [weak self] _ in Task { @MainActor in self?.skip(1) }; return .success }
        center.previousTrackCommand.addTarget { [weak self] _ in Task { @MainActor in self?.skip(-1) }; return .success }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            let time = (event as? MPChangePlaybackPositionCommandEvent)?.positionTime ?? 0
            Task { @MainActor in self?.seek(to: time) }
            return .success
        }
    }

    func search(_ query: String) async {
        message = "Recherche…"
        do {
            results = try await YouTube.search(query)
            message = results.isEmpty ? "Aucun résultat" : ""
        } catch { message = error.localizedDescription }
    }

    func play(_ list: [Track], _ i: Int) async {
        queue = list
        index = i
        let track = list[i]
        current = track
        message = "Chargement…"
        audio.pause()
        // Keeps the app awake between two songs on a locked screen, while the next address is fetched.
        let background = UIApplication.shared.beginBackgroundTask()
        defer { UIApplication.shared.endBackgroundTask(background) }
        do {
            let url = try await YouTube.audioURL(track.id)
            guard current == track else { return }
            try AVAudioSession.sharedInstance().setActive(true)
            let item = AVPlayerItem(asset: AVURLAsset(url: url, options: [AVURLAssetHTTPUserAgentKey: YouTube.userAgent]))
            // AVPlayer can read these files as twice their length: stop at the length YouTube Music gives.
            if track.seconds > 0 { item.forwardPlaybackEndTime = CMTime(seconds: Double(track.seconds) + 1, preferredTimescale: 1000) }
            statusWatch = item.publisher(for: \.status).receive(on: DispatchQueue.main).sink { [weak self, weak item] status in
                guard status == .failed else { return }
                let reason = item?.error?.localizedDescription ?? "flux illisible"
                Task { @MainActor in self?.message = reason; self?.setPlaying(false) }
            }
            audio.replaceCurrentItem(with: item)
            message = ""
            setPlaying(true)
        } catch {
            guard current == track else { return }
            message = error.localizedDescription
            setPlaying(false)
        }
    }

    func setPlaying(_ on: Bool) {
        on ? audio.play() : audio.pause()
        playing = on
        showOnLockScreen()
    }

    private func skip(_ step: Int) {
        let i = index + step
        guard queue.indices.contains(i) else { return setPlaying(false) }
        Task { await play(queue, i) }
    }

    private func seek(to seconds: Double) {
        audio.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000)) { [weak self] _ in
            Task { @MainActor in self?.showOnLockScreen() }
        }
    }

    private func showOnLockScreen() {
        guard let track = current else { return }
        let elapsed = audio.currentTime().seconds
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: track.artist,
            MPMediaItemPropertyPlaybackDuration: Double(track.seconds),
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed.isFinite ? elapsed : 0,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0,
        ]
    }
}

struct ContentView: View {
    @StateObject private var player = Player()
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(Array(player.results.enumerated()), id: \.offset) { i, track in
                Button {
                    Task { await player.play(player.results, i) }
                } label: {
                    VStack(alignment: .leading) {
                        Text(track.title).foregroundStyle(player.current == track ? Color.accentColor : Color.primary)
                        Text(track.artist).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Zsound")
            .searchable(text: $query, prompt: "Titre, artiste…")
            .onSubmit(of: .search) { Task { await player.search(query) } }
            .safeAreaInset(edge: .bottom) { bar }
        }
        .tint(Color(red: 0.165, green: 0.357, blue: 0.941))
        .preferredColorScheme(.dark)
    }

    @ViewBuilder private var bar: some View {
        if player.current != nil || !player.message.isEmpty {
            HStack {
                VStack(alignment: .leading) {
                    Text(player.current?.title ?? "Zsound").lineLimit(1)
                    Text(player.message.isEmpty ? (player.current?.artist ?? "") : player.message)
                        .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
                Spacer()
                if player.current != nil {
                    Button { player.setPlaying(!player.playing) } label: {
                        Image(systemName: player.playing ? "pause.fill" : "play.fill").font(.title2).frame(width: 44, height: 44)
                    }
                    .accessibilityLabel(player.playing ? "Pause" : "Lecture")
                }
            }
            .padding()
            .background(.ultraThinMaterial)
        }
    }
}

@main
struct ZsoundApp: App {
    var body: some Scene { WindowGroup { ContentView() } }
}
