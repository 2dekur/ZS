// Zsound iOS: playback engine with AVPlayer, network-adaptive quality, lock-screen controls, prefetch, radio & sleep timer.
import AVFoundation
import Combine
import MediaPlayer
import Network
import UIKit

private struct SavedSession: Codable {
    let queue: [Track]
    let index: Int
    let time: Double
    let source: PlaySource?
}

@MainActor
final class PlaybackClock: ObservableObject {
    @Published var currentTime: Double = 0
    @Published var duration: Double = 0
}

@MainActor
final class PlayerEngine: ObservableObject {
    let clock = PlaybackClock()

    @Published var queue: [Track] = []
    @Published var index: Int = -1
    @Published var current: Track?
    @Published var source: PlaySource?
    @Published var isPlaying: Bool = false
    @Published var isLoading: Bool = false
    @Published var isBuildingMix: Bool = false

    var currentTime: Double {
        get { clock.currentTime }
        set { clock.currentTime = newValue }
    }
    var duration: Double {
        get { clock.duration }
        set { clock.duration = newValue }
    }
    @Published var shuffle: Bool {
        didSet { UserDefaults.standard.set(shuffle, forKey: "zs.shuffle") }
    }
    @Published var repeatMode: RepeatMode {
        didSet { UserDefaults.standard.set(repeatMode.rawValue, forKey: "zs.repeat") }
    }
    @Published var streamMeta: StreamMeta?
    @Published var toastMessage: String?
    @Published var sleepTimerEnd: Date?
    @Published var sleepAtEndOfTrack: Bool = false
    @Published var sleepRemainingText: String?

    @Published private(set) var isCellular: Bool = false
    @Published private(set) var isConstrained: Bool = false
    @Published private(set) var networkLabel: String = "Wi-Fi"

    private let library: LibraryStore
    private let audio = AVPlayer()
    private let monitor = NWPathMonitor()
    private var originalOrder: [Track]?
    private var streamCache: [String: ResolvedStream] = [:]
    private var inflightResolves: [String: Task<ResolvedStream, Error>] = [:]
    private var prefetchedId: String?
    private var radioSeededId: String?
    private var radioLoading = false
    private var statusWatch: AnyCancellable?
    private var timeObserver: Any?
    private var toastTask: Task<Void, Never>?
    private var mixBuildTask: Task<[Track], Never>?
    private var sleepTimer: Timer?
    private var lastSecondCounted: Int = -1
    private var listenedTrack: Track?
    private var listenedSeconds: Int = 0
    private var resumeAtOnFirstPlay: Double = 0
    private var currentArtworkImage: UIImage?
    private var loadedTrackId: String?
    private var rateLimitedUntil: Date?
    private var session = SessionContext()

    init(library: LibraryStore) {
        self.library = library
        self.shuffle = UserDefaults.standard.bool(forKey: "zs.shuffle")
        let repRaw = UserDefaults.standard.string(forKey: "zs.repeat") ?? RepeatMode.off.rawValue
        self.repeatMode = RepeatMode(rawValue: repRaw) ?? .off

        configureAudioSession()
        configureRemoteCommands()
        configureObservers()
        startNetworkMonitor()
        restoreSession()
    }

    deinit {
        if let obs = timeObserver {
            audio.removeTimeObserver(obs)
        }
        monitor.cancel()
    }

    // MARK: - Setup

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default)
    }

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.pauseCommand.isEnabled = true
        center.togglePlayPauseCommand.isEnabled = true
        center.nextTrackCommand.isEnabled = true
        center.previousTrackCommand.isEnabled = true
        center.changePlaybackPositionCommand.isEnabled = true
        center.seekBackwardCommand.isEnabled = false
        center.seekForwardCommand.isEnabled = false

        center.playCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.setPlaying(true) }
            return .success
        }
        center.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.setPlaying(false) }
            return .success
        }
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.togglePlayPause() }
            return .success
        }
        center.nextTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.next() }
            return .success
        }
        center.previousTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.previous() }
            return .success
        }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            let pos = (event as? MPChangePlaybackPositionCommandEvent)?.positionTime ?? 0
            Task { @MainActor in self?.seek(to: pos) }
            return .success
        }
    }

    private func configureObservers() {
        NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.handleTrackEnded() }
        }

        NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            let reasonRaw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 0
            if reasonRaw == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                Task { @MainActor in self?.setPlaying(false) }
            }
        }

        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            let typeRaw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 0
            if typeRaw == AVAudioSession.InterruptionType.began.rawValue {
                Task { @MainActor in self?.setPlaying(false) }
            } else if typeRaw == AVAudioSession.InterruptionType.ended.rawValue {
                let optRaw = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
                if AVAudioSession.InterruptionOptions(rawValue: optRaw).contains(.shouldResume) {
                    Task { @MainActor in self?.setPlaying(true) }
                }
            }
        }

        let interval = CMTime(seconds: 0.25, preferredTimescale: 600)
        timeObserver = audio.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            Task { @MainActor in self?.tickTime(time.seconds) }
        }
    }

    private func startNetworkMonitor() {
        monitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in
                guard let self else { return }
                self.isCellular = path.usesInterfaceType(.cellular) && !path.usesInterfaceType(.wifi)
                self.isConstrained = path.isConstrained || path.isExpensive
                if path.status != .satisfied {
                    self.networkLabel = "Hors ligne"
                } else if path.usesInterfaceType(.wifi) {
                    self.networkLabel = "Wi-Fi"
                } else if path.usesInterfaceType(.cellular) {
                    self.networkLabel = "Cellulaire"
                } else {
                    self.networkLabel = "Réseau"
                }
            }
        }
        monitor.start(queue: DispatchQueue(label: "app.zsound.net"))
    }

    // MARK: - Playback API

    func playList(_ tracks: [Track], startAt: Int = 0, source: PlaySource? = nil, shuffle overrideShuffle: Bool? = nil) {
        guard !tracks.isEmpty else { return }
        Haptics.light()
        mixBuildTask?.cancel()
        mixBuildTask = nil
        isBuildingMix = false
        self.source = source
        if let overrideShuffle { self.shuffle = overrideShuffle }
        let safeIndex = tracks.indices.contains(startAt) ? startAt : 0

        if shuffle {
            originalOrder = tracks
            let chosen = tracks[safeIndex]
            let rest = tracks.enumerated().filter { $0.offset != safeIndex }.map { $0.element }.shuffled()
            queue = [chosen] + rest
            playAt(0)
            if library.smartShuffle {
                applySmartShuffle(seed: chosen)
            }
        } else {
            originalOrder = nil
            queue = tracks
            playAt(safeIndex)
        }
    }

    /// Plays `seed` immediately, then builds a full 30-track ZS Algorithm mix around it in the background.
    func playMix(from seed: Track, title: String? = nil) {
        Haptics.light()
        mixBuildTask?.cancel()
        isBuildingMix = true
        self.source = PlaySource(title: title ?? "Mix \(seed.title)", kind: .radio, id: seed.id)
        self.shuffle = false
        self.originalOrder = nil
        self.queue = [seed]
        playAt(0)
        mixBuildTask = Task { [weak self] in
            guard let self else { return [] }
            defer { self.isBuildingMix = false }
            let profile = library.listenerProfile(session: session)
            let mix = await YouTube.buildMix(
                seed: seed,
                profile: profile,
                liked: library.likes,
                recent: library.recents,
                mode: library.algoMode,
                limit: 30
            )
            guard !Task.isCancelled, current?.id == seed.id, !mix.isEmpty else { return [] }
            let existing = Set(queue.map(\.id))
            let added = mix.filter { !existing.contains($0.id) }
            if !added.isEmpty {
                queue.append(contentsOf: added)
            }
            return added
        }
    }

    func playAt(_ i: Int, autoplay: Bool = true, resumeAt: Double = 0) {
        guard queue.indices.contains(i) else { return }
        commitListen()
        index = i
        let track = queue[i]
        current = track
        listenedTrack = track
        listenedSeconds = 0
        currentTime = resumeAt
        duration = Double(track.seconds)
        lastSecondCounted = -1
        resumeAtOnFirstPlay = 0
        currentArtworkImage = nil
        session.playedIds.insert(track.id)
        let pa = ZSAlgorithm.primaryArtist(track)
        if !pa.isEmpty {
            session.seedArtists = ([pa] + session.seedArtists.filter { $0 != pa }).prefix(4).map { $0 }
        }

        audio.pause()
        audio.replaceCurrentItem(with: nil)
        loadedTrackId = nil
        isLoading = autoplay
        isPlaying = false
        streamMeta = nil
        updateLockScreen()

        if !autoplay {
            saveSession()
            return
        }

        library.recordTrackPlay(track)
        saveSession()
        if !isBuildingMix {
            topUpRadioIfNeeded()
        }

        Task {
            await loadAndPlay(track: track, resumeAt: resumeAt)
        }
    }

    private func loadAndPlay(track: Track, resumeAt: Double) async {
        let bgTask = UIApplication.shared.beginBackgroundTask(withName: "ZsoundResolve")
        defer { UIApplication.shared.endBackgroundTask(bgTask) }

        do {
            let resolved = try await resolveCached(videoId: track.id)
            guard current?.id == track.id else { return }

            let requested = isCellular ? library.cellularQuality : library.wifiQuality
            guard let (format, effective) = YouTube.pickFormat(
                from: resolved,
                quality: requested,
                isCellular: isCellular,
                isConstrained: isConstrained
            ) else {
                throw Failure("Aucun flux audio disponible")
            }

            try AVAudioSession.sharedInstance().setActive(true)
            let ua = format.userAgent.isEmpty ? YouTube.producerUserAgent : format.userAgent
            let asset = AVURLAsset(url: format.url, options: [AVURLAssetHTTPUserAgentKey: ua])
            let item = AVPlayerItem(asset: asset)
            if track.seconds > 0 {
                item.forwardPlaybackEndTime = CMTime(seconds: Double(track.seconds) + 1.0, preferredTimescale: 1000)
            }

            statusWatch = item.publisher(for: \.status)
                .receive(on: DispatchQueue.main)
                .sink { [weak self, weak item] status in
                    guard let self, self.current?.id == track.id else { return }
                    if status == .readyToPlay {
                        self.isLoading = false
                        if resumeAt > 1 {
                            self.seek(to: resumeAt)
                        }
                        self.updateLockScreen()
                    } else if status == .failed {
                        self.isLoading = false
                        self.isPlaying = false
                        let msg = item?.error?.localizedDescription ?? "Flux audio illisible"
                        self.showToast(msg)
                        self.updateLockScreen()
                    }
                }

            applyLoudnessNormalization(resolved.loudnessDb)
            loadedTrackId = track.id
            rateLimitedUntil = nil
            audio.replaceCurrentItem(with: item)
            streamMeta = StreamMeta(
                requestedQuality: requested,
                effectiveQuality: effective,
                codec: format.codec,
                kbps: format.kbps,
                sampleRate: format.sampleRate,
                itag: format.itag,
                loudnessDb: resolved.loudnessDb,
                networkLabel: networkLabel
            )
            setPlaying(true)
            fetchLockScreenArtwork(for: track)
        } catch {
            guard current?.id == track.id else { return }
            isLoading = false
            isPlaying = false
            let msg = error.localizedDescription
            if msg.localizedCaseInsensitiveContains("anti-bot") || msg.localizedCaseInsensitiveContains("Connectez-vous") {
                rateLimitedUntil = Date().addingTimeInterval(30)
            }
            showToast(msg)
            updateLockScreen()
        }
    }

    func applyLoudnessNormalization(_ loudnessDb: Double? = nil) {
        let db = loudnessDb ?? streamMeta?.loudnessDb
        if library.normalizeVolume, let db, db > 0 {
            let gain = min(1.0, max(0.25, pow(10.0, -db / 20.0)))
            audio.volume = Float(gain)
        } else {
            audio.volume = 1.0
        }
    }

    func togglePlayPause() {
        guard let cur = current else { return }
        Haptics.light()
        if audio.currentItem == nil || loadedTrackId != cur.id {
            let at = resumeAtOnFirstPlay
            resumeAtOnFirstPlay = 0
            playAt(index, autoplay: true, resumeAt: at)
            return
        }
        if audio.currentItem?.status == .failed {
            playAt(index, autoplay: true, resumeAt: currentTime)
            return
        }
        setPlaying(!isPlaying)
        if isPlaying && currentArtworkImage == nil {
            fetchLockScreenArtwork(for: cur)
        }
    }

    func setPlaying(_ on: Bool) {
        if on {
            try? AVAudioSession.sharedInstance().setActive(true)
            audio.play()
        } else {
            audio.pause()
        }
        if !on { commitListen() }
        isPlaying = on
        updateLockScreen()
        saveSession()
    }

    func next(manual: Bool = true) {
        if manual { Haptics.light() }
        if manual, let cur = current, (isPlaying || listenedSeconds > 0), currentTime < max(20.0, duration * 0.25) {
            library.recordSkip(track: cur)
            let artist = ZSAlgorithm.primaryArtist(cur)
            if !artist.isEmpty {
                session.penalizedArtists.insert(artist)
                session.boostedArtists.remove(artist)
            }
            if source?.kind == .radio || source?.kind == .mix {
                rerankUpcomingQueue()
            }
        }
        if queue.indices.contains(index + 1) {
            playAt(index + 1)
        } else if repeatMode == .all, !queue.isEmpty {
            playAt(0)
        } else if library.autoplay, repeatMode == .off, let cur = current {
            Task { await loadRadioAndContinue(from: cur) }
        } else {
            setPlaying(false)
            seek(to: 0)
        }
    }

    func previous() {
        Haptics.light()
        if currentTime > 3 || index <= 0 {
            seek(to: 0)
        } else {
            playAt(index - 1)
        }
    }

    func seek(to seconds: Double) {
        let clamped = max(0, min(seconds, max(duration, seconds)))
        currentTime = clamped
        let target = CMTime(seconds: clamped, preferredTimescale: 1000)
        audio.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor in self?.updateLockScreen() }
        }
    }

    func toggleShuffle() {
        Haptics.selection()
        shuffle.toggle()
        guard let cur = current else { return }
        if shuffle {
            originalOrder = queue
            let upcoming = queue.enumerated().filter { $0.offset > index }.map { $0.element }.shuffled()
            queue = Array(queue.prefix(index + 1)) + upcoming
            if library.smartShuffle {
                applySmartShuffle(seed: cur)
            }
        } else if let original = originalOrder {
            queue = original
            originalOrder = nil
            index = queue.firstIndex(where: { $0.id == cur.id }) ?? 0
        }
        showToast(shuffle ? (library.smartShuffle ? "Smart Shuffle activé" : "Lecture aléatoire activée") : "Lecture aléatoire désactivée")
    }

    func cycleRepeat() {
        Haptics.selection()
        repeatMode = repeatMode.next
        showToast(repeatMode.toastFR)
    }

    func playNext(_ track: Track) {
        Haptics.light()
        if current == nil {
            playList([track], startAt: 0, source: PlaySource(title: track.title, kind: .shelf))
            return
        }
        queue.insert(track, at: min(index + 1, queue.count))
        showToast("Sera lu ensuite")
    }

    func addToQueue(_ track: Track) {
        Haptics.light()
        if current == nil {
            playList([track], startAt: 0, source: PlaySource(title: track.title, kind: .shelf))
            return
        }
        queue.append(track)
        showToast("Ajouté à la file d'attente")
    }

    func removeFromQueue(at idx: Int) {
        guard queue.indices.contains(idx), idx != index else { return }
        queue.remove(at: idx)
        if idx < index { index -= 1 }
    }

    func startRadio(for track: Track, playlistId: String? = nil, title: String? = nil) async {
        showToast("Préparation de la radio…")
        do {
            let tracks = try await YouTube.radio(videoId: track.id, playlistId: playlistId)
            let finalList = playlistId != nil ? tracks : ([track] + tracks)
            guard !finalList.isEmpty else {
                showToast("Radio indisponible")
                return
            }
            playList(
                finalList,
                startAt: 0,
                source: PlaySource(title: title ?? "Radio · \(track.title)", kind: .radio, id: track.id),
                shuffle: false
            )
        } catch {
            showToast("Radio indisponible")
        }
    }

    // MARK: - Sleep Timer

    func setSleepTimer(minutes: Int?) {
        sleepTimer?.invalidate()
        sleepTimer = nil
        sleepAtEndOfTrack = false
        guard let minutes, minutes > 0 else {
            sleepTimerEnd = nil
            sleepRemainingText = nil
            showToast("Minuteur désactivé")
            return
        }
        let end = Date().addingTimeInterval(TimeInterval(minutes * 60))
        sleepTimerEnd = end
        updateSleepText()
        sleepTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.checkSleepTimer() }
        }
        showToast("Arrêt dans \(minutes) min")
    }

    func setSleepAtEndOfTrack(_ on: Bool) {
        sleepTimer?.invalidate()
        sleepTimer = nil
        sleepTimerEnd = nil
        sleepRemainingText = nil
        sleepAtEndOfTrack = on
        showToast(on ? "Arrêt à la fin du titre" : "Minuteur désactivé")
    }

    private func updateSleepText() {
        guard let end = sleepTimerEnd else {
            sleepRemainingText = nil
            return
        }
        let left = Int(ceil(end.timeIntervalSinceNow / 60.0))
        if left <= 0 {
            sleepRemainingText = nil
        } else {
            sleepRemainingText = "\(left) min"
        }
    }

    private func checkSleepTimer() {
        guard let end = sleepTimerEnd else { return }
        if Date() >= end {
            sleepTimer?.invalidate()
            sleepTimer = nil
            sleepTimerEnd = nil
            sleepRemainingText = nil
            setPlaying(false)
            showToast("Minuteur de veille atteint")
        } else {
            updateSleepText()
        }
    }

    // MARK: - Cache & Toast

    func clearStreamCache() {
        streamCache.removeAll()
    }

    func showToast(_ msg: String) {
        toastTask?.cancel()
        toastMessage = msg
        toastTask = Task {
            try? await Task.sleep(nanoseconds: 2_400_000_000)
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }

    // MARK: - Internal Playback Mechanics

    private func handleTrackEnded() {
        if sleepAtEndOfTrack {
            sleepAtEndOfTrack = false
            setPlaying(false)
            seek(to: 0)
            showToast("Lecture arrêtée en fin de titre")
            return
        }
        if repeatMode == .one {
            commitListen()
            listenedTrack = current
            listenedSeconds = 0
            seek(to: 0)
            setPlaying(true)
            return
        }
        next(manual: false)
    }

    private func commitListen() {
        if let t = listenedTrack, listenedSeconds >= 1 {
            library.recordListen(track: t, seconds: listenedSeconds)
            if listenedSeconds >= 45 || (t.seconds > 0 && Double(listenedSeconds) >= Double(t.seconds) * 0.60) {
                let artist = ZSAlgorithm.primaryArtist(t)
                if !artist.isEmpty {
                    session.boostedArtists.insert(artist)
                    session.penalizedArtists.remove(artist)
                }
            }
        }
        listenedTrack = current
        listenedSeconds = 0
    }

    func notifyLiked(_ track: Track) {
        let artist = ZSAlgorithm.primaryArtist(track)
        if !artist.isEmpty {
            session.boostedArtists.insert(artist)
            session.penalizedArtists.remove(artist)
        }
    }

    func dislikeAndSkip(_ track: Track) {
        let hidden = library.toggleDislike(track)
        if hidden {
            let artist = ZSAlgorithm.primaryArtist(track)
            if !artist.isEmpty {
                session.penalizedArtists.insert(artist)
                session.boostedArtists.remove(artist)
            }
            if index + 1 < queue.count {
                let tail = queue.dropFirst(index + 1).filter { $0.id != track.id }
                queue = Array(queue.prefix(index + 1)) + tail
                rerankUpcomingQueue()
            }
            showToast("Ne sera plus recommandé")
            if current?.id == track.id {
                next(manual: false)
            }
        } else {
            let artist = ZSAlgorithm.primaryArtist(track)
            session.penalizedArtists.remove(artist)
            showToast("Titre réautorisé")
        }
    }

    private func rerankUpcomingQueue() {
        guard index + 1 < queue.count else { return }
        let upcoming = Array(queue.dropFirst(index + 1))
        let reranked = ZSAlgorithm.rerankRemainingQueue(upcoming, profile: library.listenerProfile(session: session))
        queue = Array(queue.prefix(index + 1)) + reranked
    }

    private func tickTime(_ seconds: Double) {
        guard seconds.isFinite && seconds >= 0 else { return }
        currentTime = seconds
        if let itemDur = audio.currentItem?.duration.seconds, itemDur.isFinite, itemDur > 0 {
            let cap = Double(current?.seconds ?? 0)
            duration = cap > 0 ? min(itemDur, cap) : itemDur
        }
        if isPlaying {
            let whole = Int(seconds)
            if whole != lastSecondCounted {
                lastSecondCounted = whole
                listenedSeconds += 1
                library.addListeningSeconds(1)
            }
        }
        if library.preloadNext, duration > 15, seconds > duration * 0.75 {
            if rateLimitedUntil == nil || Date() >= rateLimitedUntil! {
                prefetchNextTrack()
            }
        }
    }

    private func resolveCached(videoId: String) async throws -> ResolvedStream {
        if let hit = streamCache[videoId], hit.expiresAt > Date() {
            return hit
        }
        if let running = inflightResolves[videoId] {
            return try await running.value
        }
        let task = Task<ResolvedStream, Error> {
            try await YouTube.resolveAudio(videoId)
        }
        inflightResolves[videoId] = task
        defer { inflightResolves.removeValue(forKey: videoId) }
        let res = try await task.value
        if streamCache.count > 180 { streamCache.removeAll(keepingCapacity: true) }
        streamCache[videoId] = res
        return res
    }

    private func prefetchUpcoming(count: Int) {
        guard count > 0 else { return }
        for offset in 1...count {
            let idx = index + offset
            guard queue.indices.contains(idx) else { break }
            let upcoming = queue[idx]
            Task {
                _ = try? await resolveCached(videoId: upcoming.id)
            }
        }
    }

    private func prefetchNextTrack() {
        guard let cur = current, prefetchedId != cur.id else { return }
        prefetchedId = cur.id
        if !queue.indices.contains(index + 1) {
            topUpRadioIfNeeded()
            return
        }
        prefetchUpcoming(count: 1)
    }

    private func applySmartShuffle(seed: Track) {
        let baseUpcoming = Array(queue.dropFirst(index + 1))
        guard !baseUpcoming.isEmpty else { return }
        let existing = Set(queue.map(\.id))
        let seedId = seed.id
        Task {
            let recs = await YouTube.buildMix(
                seed: seed,
                profile: library.listenerProfile(session: session),
                liked: library.likes,
                recent: library.recents,
                mode: library.algoMode,
                limit: 12
            )
            guard shuffle, current?.id == seedId else { return }
            let fresh = recs.filter { !existing.contains($0.id) }
            guard !fresh.isEmpty else { return }
            let interleaved = ZSAlgorithm.interleave(baseUpcoming, with: fresh, every: 4)
            queue = Array(queue.prefix(index + 1)) + interleaved
        }
    }

    private func topUpRadioIfNeeded() {
        guard !isBuildingMix else { return }
        guard let cur = current, library.autoplay, repeatMode == .off else { return }
        guard queue.count - index <= 2 else { return }
        guard !radioLoading, radioSeededId != cur.id else { return }
        radioLoading = true
        radioSeededId = cur.id
        let profile = library.listenerProfile(session: session)
        let liked = library.likes
        let recent = library.recents
        let mode = library.algoMode
        Task {
            defer { radioLoading = false }
            let list = await YouTube.buildMix(seed: cur, profile: profile, liked: liked, recent: recent, mode: mode, limit: 25)
            let existing = Set(queue.map(\.id))
            let added = list.filter { !existing.contains($0.id) }
            if !added.isEmpty {
                queue.append(contentsOf: added)
            }
        }
    }

    private func loadRadioAndContinue(from track: Track) async {
        if let pending = mixBuildTask {
            _ = await pending.value
            if queue.indices.contains(index + 1) {
                playAt(index + 1)
                return
            }
        }
        let list = await YouTube.buildMix(
            seed: track,
            profile: library.listenerProfile(session: session),
            liked: library.likes,
            recent: library.recents,
            mode: library.algoMode,
            limit: 25
        )
        let existing = Set(queue.map(\.id))
        let added = list.filter { !existing.contains($0.id) }
        if !added.isEmpty {
            let startIdx = queue.count
            queue.append(contentsOf: added)
            playAt(startIdx)
            return
        }
        setPlaying(false)
    }

    // MARK: - Lock Screen & Session

    private func fetchLockScreenArtwork(for track: Track) {
        let thumb = sizedThumb(track.thumbnail, px: 544)
        guard !thumb.isEmpty else { return }
        Task {
            if let img = await ImageLoader.shared.load(thumb), current?.id == track.id {
                currentArtworkImage = img
                updateLockScreen()
            }
        }
    }

    private func updateLockScreen() {
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: track.artist,
            MPMediaItemPropertyPlaybackDuration: duration > 0 ? duration : Double(track.seconds),
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTime,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
        ]
        if !track.album.isEmpty {
            info[MPMediaItemPropertyAlbumTitle] = track.album
        } else if let src = source?.title {
            info[MPMediaItemPropertyAlbumTitle] = src
        }
        if let img = currentArtworkImage {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func saveSession() {
        guard !queue.isEmpty, queue.indices.contains(index) else { return }
        let payload = SavedSession(
            queue: Array(queue.prefix(150)),
            index: min(index, 149),
            time: currentTime,
            source: source
        )
        if let data = try? JSONEncoder().encode(payload) {
            UserDefaults.standard.set(data, forKey: "zs.session")
        }
    }

    private func restoreSession() {
        guard let data = UserDefaults.standard.data(forKey: "zs.session"),
              let saved = try? JSONDecoder().decode(SavedSession.self, from: data),
              saved.queue.indices.contains(saved.index)
        else { return }
        queue = saved.queue
        index = saved.index
        source = saved.source
        current = saved.queue[saved.index]
        currentTime = saved.time
        duration = Double(saved.queue[saved.index].seconds)
        resumeAtOnFirstPlay = saved.time
        updateLockScreen()
    }
}
