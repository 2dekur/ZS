// Zsound iOS: Instagram-style Liquid Glass Tab Bar, Floating Mini Player, Full Player (Artwork/Lyrics, Scrubber, AirPlay), Queue & Sleep Timer.
import AVKit
import SwiftUI

// MARK: - Instagram-style Floating Liquid Glass Tab Bar

struct FloatingLiquidTabBar: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var isDragging = false
    @State private var dragCenterX: CGFloat? = nil
    @State private var hoveredTab: AppTab? = nil

    private let barHeight: CGFloat = 58
    private let insetH: CGFloat = 5

    var body: some View {
        let p = theme.palette
        let tabs = AppTab.allCases

        GeometryReader { geo in
            let width = max(1, geo.size.width)
            let slotWidth = (width - insetH * 2) / CGFloat(tabs.count)
            let activeTab = hoveredTab ?? nav.tab
            let restingX = insetH + slotWidth * (CGFloat(activeTab.rawValue) + 0.5)
            let minX = insetH + slotWidth * 0.5
            let maxX = width - insetH - slotWidth * 0.5
            let lensX = dragCenterX.map { rubberClamp($0, min: minX, max: maxX) } ?? restingX

            ZStack {
                // Resting glass capsule + live inflating iOS 26 Liquid Glass lens droplet
                let lensW = isDragging ? slotWidth * 1.18 : slotWidth
                let lensH: CGFloat = isDragging ? 62 : 48

                Capsule(style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(
                        Capsule(style: .continuous)
                            .fill(
                                LinearGradient(
                                    colors: isDragging
                                        ? [Color.white.opacity(0.22), p.accent.opacity(0.16), Color.white.opacity(0.06)]
                                        : [Color.white.opacity(p.isOLED ? 0.14 : 0.13), Color.white.opacity(0.05)],
                                    startPoint: .top,
                                    endPoint: .bottom
                                )
                            )
                    )
                    .overlay(
                        Capsule(style: .continuous)
                            .strokeBorder(
                                LinearGradient(
                                    colors: isDragging
                                        ? [
                                            Color.white.opacity(0.75),
                                            p.accentLight.opacity(0.65),
                                            p.violet.opacity(0.45),
                                            Color.white.opacity(0.45),
                                        ]
                                        : [
                                            Color.white.opacity(0.22),
                                            Color.white.opacity(0.05),
                                        ],
                                    startPoint: .topLeading,
                                    endPoint: .bottomTrailing
                                ),
                                lineWidth: isDragging ? 1.4 : 0.7
                            )
                    )
                    .shadow(
                        color: isDragging ? p.accent.opacity(0.28) : Color.black.opacity(0.22),
                        radius: isDragging ? 14 : 6,
                        y: isDragging ? 4 : 2
                    )
                    .frame(width: lensW, height: lensH)
                    .position(x: lensX, y: barHeight / 2)
                    .animation(isDragging ? nil : .spring(response: 0.28, dampingFraction: 0.78), value: lensX)
                    .animation(.spring(response: 0.24, dampingFraction: 0.74), value: isDragging)

                // Tab icons & labels with live proximity magnification under the glass lens
                HStack(spacing: 0) {
                    ForEach(tabs, id: \.self) { t in
                        let slotCenter = insetH + slotWidth * (CGFloat(t.rawValue) + 0.5)
                        let dist = abs(lensX - slotCenter)
                        let prox = max(0, 1 - dist / max(1, slotWidth))
                        let isSelected = activeTab == t
                        let iconScale: CGFloat = isDragging ? (1.0 + 0.15 * prox) : 1.0

                        VStack(spacing: 2) {
                            Image(systemName: isSelected ? t.activeIcon : t.icon)
                                .font(.system(size: 18, weight: isSelected ? .semibold : .medium))
                            Text(t.title)
                                .font(.system(size: 10, weight: isSelected ? .bold : .medium))
                                .lineLimit(1)
                        }
                        .foregroundColor(
                            isDragging
                                ? (prox > 0.45 ? p.accentLight : p.textMuted)
                                : (isSelected ? p.textPrimary : p.textMuted)
                        )
                        .scaleEffect(iconScale)
                        .frame(width: slotWidth, height: barHeight)
                        .contentShape(Rectangle())
                    }
                }
                .padding(.horizontal, insetH)
            }
            .contentShape(Capsule())
            .gesture(
                DragGesture(minimumDistance: 0, coordinateSpace: .local)
                    .onChanged { value in
                        if !isDragging {
                            isDragging = true
                        }
                        dragCenterX = value.location.x
                        let idx = tabIndex(at: value.location.x, slotWidth: slotWidth, count: tabs.count)
                        let candidate = tabs[idx]
                        if hoveredTab != candidate {
                            hoveredTab = candidate
                            Haptics.selection()
                        }
                    }
                    .onEnded { value in
                        let idx = tabIndex(at: value.location.x, slotWidth: slotWidth, count: tabs.count)
                        let target = tabs[idx]
                        let wasTap = abs(value.translation.width) < 8 && abs(value.translation.height) < 8
                        if wasTap {
                            nav.selectTab(target)
                        } else {
                            nav.selectTab(target)
                        }
                        isDragging = false
                        dragCenterX = nil
                        hoveredTab = nil
                    }
            )
        }
        .frame(height: barHeight)
        .frame(maxWidth: 420)
        .background(LiquidGlassSurface(cornerRadius: 29, isElevated: true))
    }

    private func tabIndex(at x: CGFloat, slotWidth: CGFloat, count: Int) -> Int {
        let raw = Int(floor((x - insetH) / max(1, slotWidth)))
        return min(max(0, raw), count - 1)
    }

    private func rubberClamp(_ x: CGFloat, min minVal: CGFloat, max maxVal: CGFloat) -> CGFloat {
        if x < minVal { return minVal - (minVal - x) * 0.22 }
        if x > maxVal { return maxVal + (x - maxVal) * 0.22 }
        return x
    }
}

// MARK: - Floating Mini Player Bar

struct MiniPlayerBar: View {
    let track: Track

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var dragX: CGFloat = 0

    var body: some View {
        let p = theme.palette
        let liked = library.isLiked(track.id)

        ZStack(alignment: .top) {
            HStack(spacing: 11) {
                Button {
                    Haptics.light()
                    nav.fullPlayerPresented = true
                } label: {
                    HStack(spacing: 10) {
                        CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 140), cornerRadius: 8)
                            .frame(width: 42, height: 42)

                        VStack(alignment: .leading, spacing: 2) {
                            Text(track.title)
                                .font(.system(size: 14.5, weight: .semibold))
                                .foregroundColor(p.textPrimary)
                                .lineLimit(1)
                            HStack(spacing: 4) {
                                Text(track.artist)
                                    .font(.system(size: 12))
                                    .foregroundColor(p.textMuted)
                                    .lineLimit(1)
                                if let meta = player.streamMeta {
                                    Text("· \(meta.effectiveQuality.shortLabel)")
                                        .font(.system(size: 11.5, weight: .semibold))
                                        .foregroundColor(p.accentLight)
                                        .lineLimit(1)
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .frame(maxWidth: .infinity)

                Button {
                    let nowLiked = library.toggleLike(track)
                    if nowLiked { player.notifyLiked(track) }
                    player.showToast(nowLiked ? "Ajouté aux titres likés" : "Retiré des titres likés")
                } label: {
                    Image(systemName: liked ? "heart.fill" : "heart")
                        .font(.system(size: 19, weight: .medium))
                        .foregroundColor(liked ? p.accentLight : p.textSecondary)
                        .frame(width: 40, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PressScaleStyle(scale: 0.88))

                Button {
                    player.togglePlayPause()
                } label: {
                    Group {
                        if player.isLoading {
                            ProgressView()
                                .progressViewStyle(.circular)
                                .tint(p.textPrimary)
                        } else {
                            Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                                .font(.system(size: 20, weight: .bold))
                                .foregroundColor(p.textPrimary)
                        }
                    }
                    .frame(width: 42, height: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressScaleStyle(scale: 0.88))
            }
            .padding(.horizontal, 10)
            .frame(height: 56)

            // Top razor progress indicator (isolated so only this 2pt bar re-renders on clock ticks)
            MiniPlayerProgressBar(accentColor: p.accentLight)
                .frame(height: 2)
                .allowsHitTesting(false)
        }
        .frame(maxWidth: 420)
        .background(LiquidGlassSurface(cornerRadius: 16, isElevated: true))
        .offset(x: dragX)
        .gesture(
            DragGesture(minimumDistance: 20)
                .onChanged { value in
                    if abs(value.translation.width) > abs(value.translation.height) {
                        dragX = value.translation.width * 0.35
                    }
                }
                .onEnded { value in
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) {
                        dragX = 0
                    }
                    if value.translation.width < -65 {
                        player.next()
                    } else if value.translation.width > 65 {
                        player.previous()
                    }
                }
        )
    }
}

// MARK: - Full-Screen Player

struct FullPlayerView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var showLyrics = false
    @State private var lyrics: LyricsResult?
    @State private var lyricsLoading = false
    @State private var dismissOffsetY: CGFloat = 0

    private var track: Track? { player.current }

    var body: some View {
        let p = theme.palette
        GeometryReader { geo in
            let artSide = min(geo.size.width - 48, max(180, geo.size.height * 0.36))
            Group {
                if let track {
                    VStack(spacing: 0) {
                        Capsule()
                            .fill(Color.white.opacity(0.28))
                            .frame(width: 36, height: 4)
                            .padding(.top, 8)

                        // Top Bar
                        HStack(spacing: 8) {
                            Button {
                                nav.fullPlayerPresented = false
                            } label: {
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 20, weight: .semibold))
                                    .foregroundColor(p.textPrimary)
                                    .frame(width: 44, height: 44)
                            }

                            VStack(spacing: 1) {
                                Text("LECTURE DEPUIS")
                                    .font(.system(size: 10, weight: .bold))
                                    .foregroundColor(p.textMuted)
                                Text(player.source?.title ?? "Zsound")
                                    .font(.system(size: 13.5, weight: .bold))
                                    .foregroundColor(p.textPrimary)
                                    .lineLimit(1)
                            }
                            .frame(maxWidth: .infinity)

                            Button {
                                nav.openTrackMenu(track)
                            } label: {
                                Image(systemName: "ellipsis")
                                    .font(.system(size: 20, weight: .semibold))
                                    .foregroundColor(p.textPrimary)
                                    .frame(width: 44, height: 44)
                            }
                        }
                        .padding(.horizontal, 12)

                        Spacer(minLength: 8)

                        // Center Stage: Cover Art <-> Synced Lyrics
                        ZStack {
                            if showLyrics {
                                FullPlayerLyricsContainer(
                                    lyrics: lyrics,
                                    isLoading: lyricsLoading,
                                    onSeek: { player.seek(to: $0) }
                                )
                                .transition(.opacity)
                            } else {
                                CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 720), cornerRadius: 16)
                                    .frame(width: artSide, height: artSide)
                                    .scaleEffect(player.isPlaying ? 1.0 : 0.89)
                                    .shadow(color: .black.opacity(0.55), radius: 26, y: 14)
                                    .animation(.spring(response: 0.45, dampingFraction: 0.75), value: player.isPlaying)
                                    .transition(.opacity)
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: max(artSide + 12, 210))
                        .padding(.horizontal, 20)

                        Spacer(minLength: 10)

                        // Metadata + Like + Audio Quality Pill
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .center, spacing: 10) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(track.title)
                                        .font(.system(size: 21, weight: .heavy))
                                        .foregroundColor(p.textPrimary)
                                        .lineLimit(1)

                                    if let artistId = track.artistId, !artistId.isEmpty {
                                        Button {
                                            nav.openArtist(id: artistId, name: track.artist)
                                        } label: {
                                            Text(track.artist)
                                                .font(.system(size: 16, weight: .medium))
                                                .foregroundColor(p.textSecondary)
                                                .lineLimit(1)
                                        }
                                    } else {
                                        Text(track.artist)
                                            .font(.system(size: 16, weight: .medium))
                                            .foregroundColor(p.textSecondary)
                                            .lineLimit(1)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)

                                Button {
                                    let liked = library.toggleLike(track)
                                    if liked { player.notifyLiked(track) }
                                    player.showToast(liked ? "Ajouté aux titres likés" : "Retiré des titres likés")
                                } label: {
                                    Image(systemName: library.isLiked(track.id) ? "heart.fill" : "heart")
                                        .font(.system(size: 24))
                                        .foregroundColor(library.isLiked(track.id) ? p.accentLight : p.textSecondary)
                                        .frame(width: 44, height: 44)
                                }
                                .buttonStyle(PressScaleStyle(scale: 0.85))
                            }

                            if let meta = player.streamMeta {
                                HStack(spacing: 6) {
                                    Image(systemName: meta.effectiveQuality == .zs ? "sparkles" : "waveform")
                                        .font(.system(size: 11, weight: .bold))
                                    Text("\(meta.effectiveQuality.title) · \(meta.codec) \(meta.kbps) kbps")
                                        .font(.system(size: 11.5, weight: .semibold))
                                        .lineLimit(1)
                                }
                                .foregroundColor(p.accentLight)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(p.accent.opacity(0.18))
                                .clipShape(Capsule())
                                .overlay(Capsule().strokeBorder(p.accentLight.opacity(0.28), lineWidth: 0.7))
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 20)

                        // Seek Scrubber (isolated on PlaybackClock so 0.25s ticks never redraw cover/backdrop)
                        FullPlayerSeekSection { targetTime in
                            player.seek(to: targetTime)
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 12)

                        // Main Transport Controls
                        HStack {
                            Button {
                                player.toggleShuffle()
                            } label: {
                                VStack(spacing: 4) {
                                    Image(systemName: "shuffle")
                                        .font(.system(size: 20, weight: .semibold))
                                        .foregroundColor(player.shuffle ? p.accentLight : p.textMuted)
                                    Circle()
                                        .fill(p.accentLight)
                                        .frame(width: 4, height: 4)
                                        .opacity(player.shuffle ? 1 : 0)
                                }
                                .frame(width: 44, height: 44)
                            }

                            Spacer()

                            Button {
                                player.previous()
                            } label: {
                                Image(systemName: "backward.fill")
                                    .font(.system(size: 28))
                                    .foregroundColor(p.textPrimary)
                                    .frame(width: 52, height: 52)
                            }
                            .buttonStyle(PressScaleStyle(scale: 0.90))

                            Spacer()

                            Button {
                                player.togglePlayPause()
                            } label: {
                                ZStack {
                                    Circle()
                                        .fill(p.textPrimary)
                                        .frame(width: 68, height: 68)
                                        .shadow(color: .black.opacity(0.35), radius: 14, y: 6)
                                    if player.isLoading {
                                        ProgressView()
                                            .progressViewStyle(.circular)
                                            .tint(p.bg)
                                    } else {
                                        Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                                            .font(.system(size: 26, weight: .bold))
                                            .foregroundColor(p.bg)
                                            .offset(x: player.isPlaying ? 0 : 2)
                                    }
                                }
                            }
                            .buttonStyle(PressScaleStyle(scale: 0.92))

                            Spacer()

                            Button {
                                player.next()
                            } label: {
                                Image(systemName: "forward.fill")
                                    .font(.system(size: 28))
                                    .foregroundColor(p.textPrimary)
                                    .frame(width: 52, height: 52)
                            }
                            .buttonStyle(PressScaleStyle(scale: 0.90))

                            Spacer()

                            Button {
                                player.cycleRepeat()
                            } label: {
                                VStack(spacing: 4) {
                                    Image(systemName: player.repeatMode == .one ? "repeat.1" : "repeat")
                                        .font(.system(size: 20, weight: .semibold))
                                        .foregroundColor(player.repeatMode != .off ? p.accentLight : p.textMuted)
                                    Circle()
                                        .fill(p.accentLight)
                                        .frame(width: 4, height: 4)
                                        .opacity(player.repeatMode != .off ? 1 : 0)
                                }
                                .frame(width: 44, height: 44)
                            }
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 10)

                        // Bottom Action Bar: Lyrics, AirPlay, Sleep Timer, Queue
                        HStack {
                            Button {
                                Haptics.light()
                                withAnimation(.easeInOut(duration: 0.22)) {
                                    showLyrics.toggle()
                                }
                                if showLyrics { Task { await loadLyrics(for: track) } }
                            } label: {
                                Image(systemName: showLyrics ? "quote.bubble.fill" : "quote.bubble")
                                    .font(.system(size: 20))
                                    .foregroundColor(showLyrics ? p.accentLight : p.textMuted)
                                    .frame(width: 44, height: 44)
                                    .background(showLyrics ? p.cardFillStrong : Color.clear)
                                    .clipShape(Circle())
                            }

                            Spacer()

                            AirPlayRouteButton(tintColor: UIColor(p.textMuted))
                                .frame(width: 44, height: 44)

                            Spacer()

                            Button {
                                Haptics.light()
                                nav.activeSheet = .sleepTimer
                            } label: {
                                ZStack(alignment: .topTrailing) {
                                    Image(systemName: "moon.zzz.fill")
                                        .font(.system(size: 19))
                                        .foregroundColor((player.sleepTimerEnd != nil || player.sleepAtEndOfTrack) ? p.accentLight : p.textMuted)
                                        .frame(width: 44, height: 44)
                                    if let rem = player.sleepRemainingText {
                                        Text(rem)
                                            .font(.system(size: 9, weight: .bold))
                                            .foregroundColor(.white)
                                            .padding(.horizontal, 4)
                                            .background(p.accent)
                                            .clipShape(Capsule())
                                    }
                                }
                            }

                            Spacer()

                            Button {
                                Haptics.light()
                                nav.activeSheet = .queue
                            } label: {
                                Image(systemName: "list.bullet")
                                    .font(.system(size: 20, weight: .semibold))
                                    .foregroundColor(p.textMuted)
                                    .frame(width: 44, height: 44)
                            }
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 10)
                        .padding(.bottom, 10)
                    }
                    .frame(width: geo.size.width, height: geo.size.height)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .background {
                ZStack {
                    p.bg
                    if theme.dynamicGlow, let thumb = track?.thumbnail, !thumb.isEmpty {
                        CachedAsyncImage(urlString: sizedThumb(thumb, px: 160), cornerRadius: 0)
                            .frame(width: geo.size.width, height: geo.size.height)
                            .blur(radius: 72)
                            .opacity(p.isOLED ? 0.16 : 0.44)
                            .clipped()
                        LinearGradient(
                            colors: [p.bg.opacity(0.25), p.bg.opacity(0.88), p.bg],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    }
                }
                .ignoresSafeArea()
            }
        }
        .offset(y: dismissOffsetY)
        .gesture(
            DragGesture(minimumDistance: 24)
                .onChanged { value in
                    if value.translation.height > 0 && abs(value.translation.height) > abs(value.translation.width) {
                        dismissOffsetY = value.translation.height
                    }
                }
                .onEnded { value in
                    if value.translation.height > 130 {
                        nav.fullPlayerPresented = false
                        dismissOffsetY = 0
                    } else {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) {
                            dismissOffsetY = 0
                        }
                    }
                }
        )
        .onChange(of: track?.id) { _ in
            if showLyrics, let t = track {
                Task { await loadLyrics(for: t) }
            } else {
                lyrics = nil
            }
        }
        .sheet(item: Binding(
            get: { nav.fullPlayerPresented ? nav.activeSheet : nil },
            set: { nav.activeSheet = $0 }
        )) { sheet in
            SheetPresenter(sheet: sheet)
        }
    }

    private func loadLyrics(for track: Track) async {
        lyricsLoading = true
        lyrics = nil
        let res = await LyricsService.fetch(for: track)
        if player.current?.id == track.id {
            lyrics = res
        }
        lyricsLoading = false
    }
}

// MARK: - Isolated PlaybackClock Observers & Synced Lyrics Stage

private struct MiniPlayerProgressBar: View {
    @EnvironmentObject private var clock: PlaybackClock
    let accentColor: Color

    private var progress: Double {
        guard clock.duration > 0 else { return 0 }
        return min(1, max(0, clock.currentTime / clock.duration))
    }

    var body: some View {
        GeometryReader { geo in
            let barW = max(0, geo.size.width - 24)
            Capsule()
                .fill(accentColor)
                .frame(width: barW * progress, height: 2)
                .padding(.horizontal, 12)
        }
    }
}

private struct FullPlayerSeekSection: View {
    @EnvironmentObject private var clock: PlaybackClock
    @EnvironmentObject private var theme: ThemeManager
    let onSeek: (Double) -> Void

    @State private var isDraggingSeek = false
    @State private var dragProgress: Double = 0

    var body: some View {
        let p = theme.palette
        VStack(spacing: 4) {
            SeekBar(
                progress: isDraggingSeek ? dragProgress : (clock.duration > 0 ? clock.currentTime / clock.duration : 0),
                isDragging: $isDraggingSeek,
                onDrag: { dragProgress = $0 },
                onCommit: { pVal in
                    if clock.duration > 0 {
                        onSeek(pVal * clock.duration)
                    }
                }
            )
            HStack {
                let shownNow = isDraggingSeek ? dragProgress * clock.duration : clock.currentTime
                let remaining = max(0, clock.duration - shownNow)
                Text(formatTime(shownNow))
                Spacer()
                Text("-\(formatTime(remaining))")
            }
            .font(.system(size: 12, weight: .medium).monospacedDigit())
            .foregroundColor(p.textMuted)
        }
    }
}

private struct FullPlayerLyricsContainer: View {
    @EnvironmentObject private var clock: PlaybackClock
    let lyrics: LyricsResult?
    let isLoading: Bool
    let onSeek: (Double) -> Void

    var body: some View {
        LyricsStageView(
            lyrics: lyrics,
            isLoading: isLoading,
            currentTime: clock.currentTime,
            onSeek: onSeek
        )
    }
}

private struct LyricsStageView: View {
    let lyrics: LyricsResult?
    let isLoading: Bool
    let currentTime: Double
    let onSeek: (Double) -> Void

    @EnvironmentObject private var theme: ThemeManager

    private var activeIndex: Int? {
        guard let lines = lyrics?.synced, !lines.isEmpty else { return nil }
        let t = currentTime + 0.25
        var last: Int?
        for (i, line) in lines.enumerated() {
            if line.time <= t { last = i } else { break }
        }
        return last
    }

    var body: some View {
        let p = theme.palette
        if isLoading {
            VStack(spacing: 12) {
                ProgressView().tint(p.accentLight)
                Text("Chargement des paroles…")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundColor(p.textMuted)
            }
        } else if let synced = lyrics?.synced, !synced.isEmpty {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 18) {
                        Spacer().frame(height: 60)
                        ForEach(Array(synced.enumerated()), id: \.element.id) { idx, line in
                            let isOn = idx == activeIndex
                            Button {
                                Haptics.selection()
                                onSeek(line.time)
                            } label: {
                                Text(line.text)
                                    .font(.system(size: 23, weight: .bold))
                                    .foregroundColor(isOn ? p.textPrimary : Color.white.opacity(0.32))
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .scaleEffect(isOn ? 1.02 : 1.0, anchor: .leading)
                                    .animation(.easeOut(duration: 0.22), value: isOn)
                            }
                            .buttonStyle(.plain)
                            .id(idx)
                        }
                        Spacer().frame(height: 80)
                    }
                    .padding(.horizontal, 4)
                }
                .scrollIndicators(.hidden)
                .mask(
                    LinearGradient(
                        stops: [
                            .init(color: .clear, location: 0.0),
                            .init(color: .black, location: 0.14),
                            .init(color: .black, location: 0.86),
                            .init(color: .clear, location: 1.0),
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )
                .onChange(of: activeIndex) { idx in
                    guard let idx else { return }
                    withAnimation(.easeInOut(duration: 0.35)) {
                        proxy.scrollTo(idx, anchor: .center)
                    }
                }
            }
        } else if let plain = lyrics?.plain, !plain.isEmpty {
            ScrollView {
                Text(plain)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundColor(p.textSecondary)
                    .lineSpacing(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 24)
            }
            .scrollIndicators(.hidden)
        } else {
            Text("Paroles indisponibles pour ce titre.")
                .font(.system(size: 15, weight: .medium))
                .foregroundColor(p.textMuted)
                .multilineTextAlignment(.center)
        }
    }
}

// MARK: - Seek Bar & AirPlay

private struct SeekBar: View {
    let progress: Double
    @Binding var isDragging: Bool
    let onDrag: (Double) -> Void
    let onCommit: (Double) -> Void

    @EnvironmentObject private var theme: ThemeManager

    var body: some View {
        let p = theme.palette
        let clamped = min(1, max(0, progress))
        GeometryReader { geo in
            let width = max(1, geo.size.width)
            let thumb: CGFloat = isDragging ? 16 : 12
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Color.white.opacity(0.20))
                    .frame(height: isDragging ? 7 : 5)

                Capsule()
                    .fill(p.textPrimary)
                    .frame(width: width * clamped, height: isDragging ? 7 : 5)

                Circle()
                    .fill(p.textPrimary)
                    .frame(width: thumb, height: thumb)
                    .shadow(color: .black.opacity(0.35), radius: 4, y: 2)
                    .offset(x: (width - thumb) * clamped)
            }
            .frame(height: 28)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { val in
                        isDragging = true
                        let next = min(1, max(0, val.location.x / width))
                        onDrag(next)
                    }
                    .onEnded { val in
                        let next = min(1, max(0, val.location.x / width))
                        isDragging = false
                        onCommit(next)
                    }
            )
        }
        .frame(height: 28)
    }
}

private struct AirPlayRouteButton: UIViewRepresentable {
    let tintColor: UIColor

    func makeUIView(context: Context) -> AVRoutePickerView {
        let view = AVRoutePickerView()
        view.backgroundColor = .clear
        view.tintColor = tintColor
        view.activeTintColor = UIColor(red: 0.561, green: 0.690, blue: 1.0, alpha: 1.0)
        view.prioritizesVideoDevices = false
        return view
    }

    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {
        uiView.tintColor = tintColor
    }
}

// MARK: - Queue Sheet & Sleep Timer Sheet

struct QueueSheetView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore

    var body: some View {
        let p = theme.palette
        let upcoming = player.queue.indices.contains(player.index + 1)
            ? Array(player.queue[(player.index + 1)...])
            : []

        ZStack {
            p.surface.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("File d'attente")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundColor(p.textPrimary)
                        .padding(.horizontal, 20)
                        .padding(.top, 18)

                    if let cur = player.current {
                        Text("En cours")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundColor(p.textMuted)
                            .padding(.horizontal, 20)

                        HStack(spacing: 12) {
                            CachedAsyncImage(urlString: sizedThumb(cur.thumbnail, px: 120), cornerRadius: 7)
                                .frame(width: 48, height: 48)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(cur.title)
                                    .font(.system(size: 15.5, weight: .semibold))
                                    .foregroundColor(p.accentLight)
                                    .lineLimit(1)
                                Text(cur.artist)
                                    .font(.system(size: 13))
                                    .foregroundColor(p.textMuted)
                                    .lineLimit(1)
                            }
                            Spacer()
                            AnimatedEqualizer(isPlaying: player.isPlaying)
                        }
                        .padding(.horizontal, 20)
                    }

                    Text("À suivre" + (player.source?.title != nil ? " · \(player.source!.title)" : ""))
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(p.textMuted)
                        .padding(.horizontal, 20)
                        .padding(.top, 6)

                    if upcoming.isEmpty && player.isBuildingMix {
                        HStack(spacing: 10) {
                            ProgressView().tint(p.accentLight)
                            Text("L'algorithme ZS prépare la suite…")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundColor(p.accentLight)
                        }
                        .padding(.horizontal, 20)
                    } else if upcoming.isEmpty {
                        Text("Rien à suivre.")
                            .font(.system(size: 14))
                            .foregroundColor(p.textMuted)
                            .padding(.horizontal, 20)
                    } else {
                        ForEach(Array(upcoming.enumerated()), id: \.offset) { offset, track in
                            let qIndex = player.index + 1 + offset
                            HStack(spacing: 12) {
                                Button {
                                    player.playAt(qIndex)
                                } label: {
                                    HStack(spacing: 12) {
                                        CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 120), cornerRadius: 7)
                                            .frame(width: 46, height: 46)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(track.title)
                                                .font(.system(size: 15, weight: .medium))
                                                .foregroundColor(p.textPrimary)
                                                .lineLimit(1)
                                            Text(track.artist)
                                                .font(.system(size: 12.5))
                                                .foregroundColor(p.textMuted)
                                                .lineLimit(1)
                                        }
                                        Spacer()
                                    }
                                    .contentShape(Rectangle())
                                }

                                Button {
                                    player.removeFromQueue(at: qIndex)
                                } label: {
                                    Image(systemName: "xmark")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundColor(p.textMuted)
                                        .frame(width: 36, height: 36)
                                }
                            }
                            .padding(.horizontal, 20)
                            .padding(.vertical, 3)
                        }
                    }

                    if library.autoplay {
                        Label("Lecture auto : une radio continuera après le dernier titre.", systemImage: "sparkles")
                            .font(.system(size: 13))
                            .foregroundColor(p.accentLight)
                            .padding(.horizontal, 20)
                            .padding(.top, 8)
                    }
                }
                .padding(.bottom, 32)
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

struct SleepTimerSheet: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @Environment(\.dismiss) private var dismiss

    private let options = [15, 30, 45, 60]

    var body: some View {
        let p = theme.palette
        ZStack {
            p.surface.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 6) {
                Text("Minuteur de veille")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(p.textPrimary)
                    .padding(.horizontal, 20)
                    .padding(.top, 20)
                    .padding(.bottom, 6)

                ForEach(options, id: \.self) { mins in
                    Button {
                        player.setSleepTimer(minutes: mins)
                        dismiss()
                    } label: {
                        HStack {
                            Text(mins == 60 ? "1 heure" : "\(mins) minutes")
                                .font(.system(size: 16, weight: .medium))
                                .foregroundColor(p.textPrimary)
                            Spacer()
                        }
                        .padding(.horizontal, 20)
                        .padding(.vertical, 13)
                        .contentShape(Rectangle())
                    }
                }

                Button {
                    player.setSleepAtEndOfTrack(true)
                    dismiss()
                } label: {
                    HStack {
                        Text("Fin du titre en cours")
                            .font(.system(size: 16, weight: .medium))
                            .foregroundColor(player.sleepAtEndOfTrack ? p.accentLight : p.textPrimary)
                        Spacer()
                        if player.sleepAtEndOfTrack {
                            Image(systemName: "checkmark").foregroundColor(p.accentLight)
                        }
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 13)
                    .contentShape(Rectangle())
                }

                if player.sleepTimerEnd != nil || player.sleepAtEndOfTrack {
                    Button {
                        player.setSleepTimer(minutes: nil)
                        dismiss()
                    } label: {
                        Text("Désactiver le minuteur")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundColor(Color.red.opacity(0.9))
                            .padding(.horizontal, 20)
                            .padding(.vertical, 13)
                    }
                }
                Spacer()
            }
        }
        .presentationDetents([.medium])
        .presentationDragIndicator(.visible)
    }
}

struct SheetPresenter: View {
    let sheet: ActiveSheet

    var body: some View {
        switch sheet {
        case .trackMenu(let track, let plId):
            TrackActionSheet(track: track, playlistId: plId)
        case .playlistPicker(let track):
            PlaylistPickerSheet(track: track)
        case .queue:
            QueueSheetView()
        case .sleepTimer:
            SleepTimerSheet()
        case .wrapped:
            ZSWrappedSheet()
        }
    }
}
