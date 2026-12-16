// Zsound iOS: shared navigation routes, track/collection components, detail screens & action sheets.
import SwiftUI

enum AppTab: Int, CaseIterable, Hashable {
    case home
    case search
    case library
    case settings

    var title: String {
        switch self {
        case .home: return "Accueil"
        case .search: return "Recherche"
        case .library: return "Bibliothèque"
        case .settings: return "Réglages"
        }
    }

    var icon: String {
        switch self {
        case .home: return "house"
        case .search: return "magnifyingglass"
        case .library: return "square.stack"
        case .settings: return "gearshape"
        }
    }

    var activeIcon: String {
        switch self {
        case .home: return "house.fill"
        case .search: return "magnifyingglass"
        case .library: return "square.stack.fill"
        case .settings: return "gearshape.fill"
        }
    }
}

enum NavigationRoute: Hashable {
    case collection(CollectionItem)
    case artist(id: String, name: String)
    case mood(MoodItem)
    case localPlaylist(id: String)
    case liked
    case recents
    case zsMix(ZSMix)
}

enum ActiveSheet: Identifiable {
    case trackMenu(Track, playlistId: String?)
    case playlistPicker(Track)
    case queue
    case sleepTimer
    case wrapped

    var id: String {
        switch self {
        case .trackMenu(let t, let pl): return "menu-\(t.id)-\(pl ?? "")"
        case .playlistPicker(let t): return "pick-\(t.id)"
        case .queue: return "queue"
        case .sleepTimer: return "sleep"
        case .wrapped: return "wrapped"
        }
    }
}

@MainActor
final class NavigationCoordinator: ObservableObject {
    @Published var tab: AppTab = .home
    @Published var homePath = NavigationPath()
    @Published var searchPath = NavigationPath()
    @Published var libraryPath = NavigationPath()
    @Published var settingsPath = NavigationPath()
    @Published var fullPlayerPresented = false
    @Published var activeSheet: ActiveSheet?

    func push(_ route: NavigationRoute) {
        switch tab {
        case .home: homePath.append(route)
        case .search: searchPath.append(route)
        case .library: libraryPath.append(route)
        case .settings: settingsPath.append(route)
        }
    }

    func selectTab(_ target: AppTab) {
        Haptics.light()
        if tab == target {
            switch target {
            case .home: homePath = NavigationPath()
            case .search: searchPath = NavigationPath()
            case .library: libraryPath = NavigationPath()
            case .settings: settingsPath = NavigationPath()
            }
        } else {
            tab = target
        }
    }

    func openTrackMenu(_ track: Track, playlistId: String? = nil) {
        Haptics.medium()
        activeSheet = .trackMenu(track, playlistId: playlistId)
    }

    func openArtist(id: String, name: String) {
        fullPlayerPresented = false
        activeSheet = nil
        push(.artist(id: id, name: name))
    }

    func openAlbum(id: String, title: String) {
        fullPlayerPresented = false
        activeSheet = nil
        push(.collection(CollectionItem(id: id, kind: .album, title: title)))
    }
}

// MARK: - Reusable Rows & Cards

struct TrackRowView: View {
    let track: Track
    let index: Int?
    var showNumber: Bool = false
    var playlistId: String? = nil
    let onPlay: () -> Void

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    private var isCurrent: Bool { player.current?.id == track.id }

    var body: some View {
        let p = theme.palette
        HStack(spacing: 12) {
            Button(action: onPlay) {
                HStack(spacing: 12) {
                    if showNumber, let index {
                        Group {
                            if isCurrent {
                                AnimatedEqualizer(isPlaying: player.isPlaying)
                            } else {
                                Text("\(index + 1)")
                                    .font(.system(size: 14, weight: .medium).monospacedDigit())
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .frame(width: 26, alignment: .center)
                    } else {
                        ZStack {
                            CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 120), cornerRadius: 7)
                                .frame(width: 48, height: 48)
                            if isCurrent {
                                RoundedRectangle(cornerRadius: 7, style: .continuous)
                                    .fill(Color.black.opacity(0.45))
                                    .frame(width: 48, height: 48)
                                AnimatedEqualizer(isPlaying: player.isPlaying)
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: 2.5) {
                        Text(track.title)
                            .font(.system(size: 15.5, weight: isCurrent ? .semibold : .medium))
                            .foregroundColor(isCurrent ? p.accentLight : p.textPrimary)
                            .lineLimit(1)
                        HStack(spacing: 4) {
                            if library.isLiked(track.id) {
                                Image(systemName: "heart.fill")
                                    .font(.system(size: 10))
                                    .foregroundColor(p.accentLight)
                            }
                            Text(track.artist + (showNumber && track.seconds > 0 ? " · \(formatTime(Double(track.seconds)))" : ""))
                                .font(.system(size: 13))
                                .foregroundColor(p.textMuted)
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PressScaleStyle(scale: 0.985))

            Button {
                nav.openTrackMenu(track, playlistId: playlistId)
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundColor(p.textMuted)
                    .frame(width: 40, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Options pour \(track.title)")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .contextMenu {
            Button {
                let liked = library.toggleLike(track)
                player.showToast(liked ? "Ajouté aux titres likés" : "Retiré des titres likés")
            } label: {
                Label(library.isLiked(track.id) ? "Retirer des titres likés" : "Aimer", systemImage: library.isLiked(track.id) ? "heart.slash" : "heart")
            }
            Button { player.playNext(track) } label: {
                Label("Lire ensuite", systemImage: "text.insert")
            }
            Button { player.addToQueue(track) } label: {
                Label("Ajouter à la file", systemImage: "text.badge.plus")
            }
            Button { nav.activeSheet = .playlistPicker(track) } label: {
                Label("Ajouter à une playlist", systemImage: "plus.rectangle.on.rectangle")
            }
            Button {
                Task { await player.startRadio(for: track) }
            } label: {
                Label("Radio du titre", systemImage: "dot.radiowaves.left.and.right")
            }
        }
    }
}

struct TrackCardView: View {
    let track: Track
    let onTap: () -> Void

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine

    private var isCurrent: Bool { player.current?.id == track.id }

    var body: some View {
        let p = theme.palette
        Button(action: onTap) {
            VStack(alignment: .leading, spacing: 7) {
                ZStack(alignment: .bottomTrailing) {
                    CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 300), cornerRadius: 11)
                        .frame(width: 146, height: 146)
                        .shadow(color: .black.opacity(0.35), radius: 10, y: 5)
                    if isCurrent {
                        ZStack {
                            Circle().fill(p.accent).frame(width: 30, height: 30)
                            AnimatedEqualizer(isPlaying: player.isPlaying)
                        }
                        .padding(8)
                    }
                }
                Text(track.title)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundColor(isCurrent ? p.accentLight : p.textPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Text(track.artist)
                    .font(.system(size: 12.5))
                    .foregroundColor(p.textMuted)
                    .lineLimit(1)
            }
            .frame(width: 146, alignment: .leading)
        }
        .buttonStyle(PressScaleStyle())
    }
}

struct CollectionCardView: View {
    let item: CollectionItem
    let onTap: () -> Void

    @EnvironmentObject private var theme: ThemeManager

    var body: some View {
        let p = theme.palette
        let isArtist = item.kind == .artist
        Button(action: onTap) {
            VStack(alignment: isArtist ? .center : .leading, spacing: 7) {
                CachedAsyncImage(
                    urlString: sizedThumb(item.thumbnail, px: 300),
                    cornerRadius: 11,
                    isCircle: isArtist
                )
                .frame(width: 146, height: 146)
                .shadow(color: .black.opacity(0.35), radius: 10, y: 5)

                Text(item.title)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundColor(p.textPrimary)
                    .lineLimit(2)
                    .multilineTextAlignment(isArtist ? .center : .leading)
                Text(isArtist ? "Artiste" : (item.subtitle.isEmpty ? item.kind.labelFR : item.subtitle))
                    .font(.system(size: 12.5))
                    .foregroundColor(p.textMuted)
                    .lineLimit(1)
            }
            .frame(width: 146, alignment: isArtist ? .center : .leading)
        }
        .buttonStyle(PressScaleStyle())
    }
}

struct ShelfView: View {
    let shelf: Shelf
    let onOpenCollection: (CollectionItem) -> Void
    let onPlayTrack: (Int) -> Void

    @EnvironmentObject private var theme: ThemeManager

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(shelf.title)
                .font(.system(size: 20, weight: .bold))
                .foregroundColor(theme.palette.textPrimary)
                .padding(.horizontal, 16)

            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    ForEach(Array(shelf.tracks.enumerated()), id: \.offset) { idx, track in
                        TrackCardView(track: track) {
                            onPlayTrack(idx)
                        }
                    }
                    ForEach(shelf.collections) { col in
                        CollectionCardView(item: col) {
                            onOpenCollection(col)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
        }
    }
}

// MARK: - Collection Detail View (Album / Online Playlist)

struct CollectionDetailView: View {
    let item: CollectionItem

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var page: CollectionPage?
    @State private var isLoading = true
    @State private var error: String?

    var body: some View {
        let p = theme.palette
        ZStack {
            ZSBackgroundView()
            ScrollView {
                if isLoading {
                    VStack(spacing: 16) {
                        RoundedRectangle(cornerRadius: 12)
                            .fill(p.cardFill)
                            .frame(width: 220, height: 220)
                            .padding(.top, 24)
                        ForEach(0..<7, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 10)
                                .fill(p.cardFill)
                                .frame(height: 54)
                                .padding(.horizontal, 16)
                        }
                    }
                } else if let error {
                    VStack(spacing: 14) {
                        Text(error).foregroundColor(p.textMuted).multilineTextAlignment(.center)
                        Button("Réessayer") { Task { await load() } }
                            .padding(.horizontal, 20).padding(.vertical, 10)
                            .background(p.accent).foregroundColor(.white).clipShape(Capsule())
                    }
                    .padding(.top, 80)
                } else if let page {
                    let displayCol = CollectionItem(
                        id: page.id,
                        kind: page.kind,
                        title: page.title.isEmpty ? item.title : page.title,
                        subtitle: page.subtitle.isEmpty ? item.subtitle : page.subtitle,
                        thumbnail: page.thumbnail.isEmpty ? item.thumbnail : page.thumbnail
                    )
                    LazyVStack(spacing: 0) {
                        ZStack(alignment: .top) {
                            if !p.isOLED && !displayCol.thumbnail.isEmpty {
                                CachedAsyncImage(urlString: sizedThumb(displayCol.thumbnail, px: 120), cornerRadius: 0)
                                    .frame(height: 320)
                                    .blur(radius: 55)
                                    .opacity(0.45)
                                    .mask(LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom))
                                    .ignoresSafeArea(edges: .top)
                            }
                            VStack(spacing: 10) {
                                CachedAsyncImage(urlString: sizedThumb(displayCol.thumbnail, px: 544), cornerRadius: 12)
                                    .frame(width: 224, height: 224)
                                    .shadow(color: .black.opacity(0.5), radius: 24, y: 12)

                                Text(displayCol.title)
                                    .font(.system(size: 24, weight: .heavy))
                                    .foregroundColor(p.textPrimary)
                                    .multilineTextAlignment(.center)
                                    .padding(.top, 6)

                                if !page.artist.isEmpty {
                                    if let aId = page.artistId {
                                        Button {
                                            nav.push(.artist(id: aId, name: page.artist))
                                        } label: {
                                            Text(page.artist)
                                                .font(.system(size: 15, weight: .semibold))
                                                .foregroundColor(p.accentLight)
                                        }
                                    } else {
                                        Text(page.artist)
                                            .font(.system(size: 15, weight: .semibold))
                                            .foregroundColor(p.accentLight)
                                    }
                                }

                                Text([page.subtitle, pluralFR(page.tracks.count, "titre"), formatTotalDuration(page.tracks)]
                                    .filter { !$0.isEmpty }
                                    .joined(separator: " · "))
                                    .font(.system(size: 13))
                                    .foregroundColor(p.textMuted)

                                HStack(spacing: 12) {
                                    Button {
                                        let saved = library.toggleSave(displayCol)
                                        player.showToast(saved ? "Ajouté à ta bibliothèque" : "Retiré de ta bibliothèque")
                                    } label: {
                                        Image(systemName: library.isSaved(displayCol.id) ? "heart.fill" : "heart")
                                            .font(.system(size: 18, weight: .semibold))
                                            .foregroundColor(library.isSaved(displayCol.id) ? p.accentLight : p.textPrimary)
                                            .frame(width: 44, height: 44)
                                            .background(p.cardFill)
                                            .clipShape(Circle())
                                            .overlay(Circle().strokeBorder(p.edge, lineWidth: 1))
                                    }

                                    Spacer()

                                    Button {
                                        let rand = Int.random(in: 0..<max(1, page.tracks.count))
                                        player.playList(
                                            page.tracks,
                                            startAt: rand,
                                            source: PlaySource(title: displayCol.title, kind: displayCol.kind, id: displayCol.id),
                                            shuffle: true
                                        )
                                        library.rememberCollection(displayCol)
                                    } label: {
                                        Image(systemName: "shuffle")
                                            .font(.system(size: 18, weight: .semibold))
                                            .foregroundColor(p.textPrimary)
                                            .frame(width: 44, height: 44)
                                            .background(p.cardFill)
                                            .clipShape(Circle())
                                            .overlay(Circle().strokeBorder(p.edge, lineWidth: 1))
                                    }

                                    Button {
                                        player.playList(
                                            page.tracks,
                                            startAt: 0,
                                            source: PlaySource(title: displayCol.title, kind: displayCol.kind, id: displayCol.id),
                                            shuffle: false
                                        )
                                        library.rememberCollection(displayCol)
                                    } label: {
                                        Image(systemName: "play.fill")
                                            .font(.system(size: 22))
                                            .foregroundColor(.white)
                                            .frame(width: 56, height: 56)
                                            .background(p.accent)
                                            .clipShape(Circle())
                                            .shadow(color: p.accent.opacity(0.45), radius: 14, y: 6)
                                    }
                                    .buttonStyle(PressScaleStyle())
                                }
                                .padding(.top, 8)
                            }
                            .padding(.horizontal, 16)
                            .padding(.top, 12)
                            .padding(.bottom, 14)
                        }

                        ForEach(Array(page.tracks.enumerated()), id: \.offset) { idx, track in
                            TrackRowView(
                                track: track,
                                index: idx,
                                showNumber: page.kind == .album
                            ) {
                                player.playList(
                                    page.tracks,
                                    startAt: idx,
                                    source: PlaySource(title: displayCol.title, kind: displayCol.kind, id: displayCol.id)
                                )
                                library.rememberCollection(displayCol)
                            }
                        }
                    }
                    .padding(.bottom, 160)
                }
            }
            .scrollIndicators(.hidden)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .task(id: item.id) { await load() }
    }

    private func load() async {
        isLoading = true
        error = nil
        do {
            page = try await YouTube.collection(id: item.id)
        } catch {
            self.error = "Impossible de charger. Vérifie ta connexion."
        }
        isLoading = false
    }
}

// MARK: - Local Collection View (Likes, Recents, Local Playlist, ZS Mix)

struct LocalCollectionView: View {
    enum Mode {
        case liked
        case recents
        case playlist(id: String)
        case zsMix(ZSMix)
    }

    let mode: Mode

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @Environment(\.dismiss) private var dismiss

    @State private var showRenameAlert = false
    @State private var renameText = ""
    @State private var showDeleteConfirm = false

    private var playlist: LocalPlaylist? {
        if case .playlist(let id) = mode {
            return library.playlists.first { $0.id == id }
        }
        return nil
    }

    private var title: String {
        switch mode {
        case .liked: return "Titres likés"
        case .recents: return "Écoutés récemment"
        case .playlist: return playlist?.title ?? "Playlist"
        case .zsMix(let mix): return mix.title
        }
    }

    private var tracks: [Track] {
        switch mode {
        case .liked: return library.likes
        case .recents: return library.recents
        case .playlist: return playlist?.tracks ?? []
        case .zsMix(let mix): return mix.tracks
        }
    }

    private var source: PlaySource {
        switch mode {
        case .liked: return PlaySource(title: "Titres likés", kind: .liked, id: "liked")
        case .recents: return PlaySource(title: "Écoutés récemment", kind: .recent, id: "recent")
        case .playlist(let id): return PlaySource(title: title, kind: .local, id: id)
        case .zsMix(let mix): return PlaySource(title: mix.title, kind: .mix, id: mix.id)
        }
    }

    var body: some View {
        let p = theme.palette
        ZStack {
            ZSBackgroundView()
            ScrollView {
                LazyVStack(spacing: 0) {
                    VStack(spacing: 12) {
                        coverArt(p)
                            .frame(width: 210, height: 210)
                            .shadow(color: .black.opacity(0.48), radius: 22, y: 12)

                        Text(title)
                            .font(.system(size: 26, weight: .heavy))
                            .foregroundColor(p.textPrimary)
                            .multilineTextAlignment(.center)

                        if !tracks.isEmpty {
                            Text("\(pluralFR(tracks.count, "titre")) · \(formatTotalDuration(tracks))")
                                .font(.system(size: 13))
                                .foregroundColor(p.textMuted)
                        }

                        if !tracks.isEmpty {
                            HStack(spacing: 12) {
                                Spacer()
                                Button {
                                    let idx = Int.random(in: 0..<tracks.count)
                                    player.playList(tracks, startAt: idx, source: source, shuffle: true)
                                } label: {
                                    Image(systemName: "shuffle")
                                        .font(.system(size: 18, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                        .frame(width: 44, height: 44)
                                        .background(p.cardFill)
                                        .clipShape(Circle())
                                }

                                Button {
                                    player.playList(tracks, startAt: 0, source: source, shuffle: false)
                                } label: {
                                    Image(systemName: "play.fill")
                                        .font(.system(size: 22))
                                        .foregroundColor(.white)
                                        .frame(width: 56, height: 56)
                                        .background(p.accent)
                                        .clipShape(Circle())
                                        .shadow(color: p.accent.opacity(0.45), radius: 14, y: 6)
                                }
                                .buttonStyle(PressScaleStyle())
                            }
                            .padding(.top, 6)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 14)
                    .padding(.bottom, 16)

                    if tracks.isEmpty {
                        Text(emptyText)
                            .font(.system(size: 14.5))
                            .foregroundColor(p.textMuted)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 32)
                            .padding(.top, 28)
                    } else {
                        let plId: String? = {
                            if case .playlist(let id) = mode { return id }
                            return nil
                        }()
                        ForEach(Array(tracks.enumerated()), id: \.offset) { idx, track in
                            TrackRowView(track: track, index: idx, playlistId: plId) {
                                player.playList(tracks, startAt: idx, source: source)
                            }
                        }
                    }
                }
                .padding(.bottom, 160)
            }
            .scrollIndicators(.hidden)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                if case .playlist(let id) = mode, let pl = playlist {
                    Menu {
                        Button {
                            renameText = pl.title
                            showRenameAlert = true
                        } label: {
                            Label("Renommer", systemImage: "pencil")
                        }
                        Button(role: .destructive) {
                            showDeleteConfirm = true
                        } label: {
                            Label("Supprimer la playlist", systemImage: "trash")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .alert("Renommer la playlist", isPresented: $showRenameAlert) {
                        TextField("Nom de la playlist", text: $renameText)
                        Button("Annuler", role: .cancel) {}
                        Button("Enregistrer") { library.renamePlaylist(id: id, to: renameText) }
                    }
                    .alert("Supprimer « \(pl.title) » ?", isPresented: $showDeleteConfirm) {
                        Button("Annuler", role: .cancel) {}
                        Button("Supprimer", role: .destructive) {
                            library.deletePlaylist(id: id)
                            dismiss()
                        }
                    }
                } else if case .recents = mode, !tracks.isEmpty {
                    Button("Effacer") {
                        library.clearHistory()
                        player.showToast("Historique effacé")
                    }
                    .foregroundColor(p.accentLight)
                }
            }
        }
    }

    private var emptyText: String {
        switch mode {
        case .liked: return "Appuie sur le cœur dans le lecteur pour garder tes titres favoris ici."
        case .recents: return "Rien écouté pour l'instant."
        case .playlist: return "Ajoute des titres avec ⋯ puis « Ajouter à une playlist »."
        case .zsMix: return "Écoute quelques titres pour générer ton mix personnalisé."
        }
    }

    @ViewBuilder
    private func coverArt(_ p: ZSPalette) -> some View {
        switch mode {
        case .liked:
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(LinearGradient(colors: [p.accent, p.violet], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(Image(systemName: "heart.fill").font(.system(size: 64)).foregroundColor(.white))
        case .recents:
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(LinearGradient(colors: [Color(red: 0.10, green: 0.15, blue: 0.28), p.surface], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(Image(systemName: "clock.fill").font(.system(size: 60)).foregroundColor(p.accentLight))
        case .zsMix(let mix):
            ZStack(alignment: .bottomLeading) {
                CachedAsyncImage(urlString: sizedThumb(mix.thumbnail, px: 544), cornerRadius: 14)
                LinearGradient(colors: [.clear, Color(hex: mix.accentHex).opacity(0.88)], startPoint: .top, endPoint: .bottom)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                VStack(alignment: .leading, spacing: 2) {
                    Text(mix.title).font(.system(size: 24, weight: .heavy)).foregroundColor(.white)
                    Text(mix.subtitle).font(.system(size: 13)).foregroundColor(.white.opacity(0.85))
                }
                .padding(16)
            }
        case .playlist:
            if tracks.count >= 4 {
                VStack(spacing: 0) {
                    HStack(spacing: 0) {
                        CachedAsyncImage(urlString: sizedThumb(tracks[0].thumbnail, px: 240), cornerRadius: 0)
                        CachedAsyncImage(urlString: sizedThumb(tracks[1].thumbnail, px: 240), cornerRadius: 0)
                    }
                    HStack(spacing: 0) {
                        CachedAsyncImage(urlString: sizedThumb(tracks[2].thumbnail, px: 240), cornerRadius: 0)
                        CachedAsyncImage(urlString: sizedThumb(tracks[3].thumbnail, px: 240), cornerRadius: 0)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            } else if let first = tracks.first {
                CachedAsyncImage(urlString: sizedThumb(first.thumbnail, px: 544), cornerRadius: 14)
            } else {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(p.cardFill)
                    .overlay(Image(systemName: "music.note.list").font(.system(size: 56)).foregroundColor(p.accentLight))
            }
        }
    }
}

// MARK: - Artist Detail View

struct ArtistDetailView: View {
    let id: String
    let name: String

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var artist: ArtistPage?
    @State private var isLoading = true
    @State private var error: String?

    var body: some View {
        let p = theme.palette
        ZStack {
            ZSBackgroundView()
            ScrollView {
                if isLoading {
                    VStack(spacing: 16) {
                        Rectangle().fill(p.cardFill).frame(height: 300)
                        ForEach(0..<5, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 10).fill(p.cardFill).frame(height: 54).padding(.horizontal, 16)
                        }
                    }
                } else if let error {
                    VStack(spacing: 14) {
                        Text(error).foregroundColor(p.textMuted)
                        Button("Réessayer") { Task { await load() } }
                            .padding(.horizontal, 20).padding(.vertical, 10)
                            .background(p.accent).foregroundColor(.white).clipShape(Capsule())
                    }.padding(.top, 90)
                } else if let artist {
                    let col = CollectionItem(id: artist.id, kind: .artist, title: artist.name, thumbnail: artist.thumbnail)
                    LazyVStack(alignment: .leading, spacing: 20) {
                        ZStack(alignment: .bottomLeading) {
                            CachedAsyncImage(urlString: artist.thumbnail, cornerRadius: 0)
                                .frame(height: 330)
                                .clipped()
                            LinearGradient(
                                colors: [.clear, p.bg.opacity(0.65), p.bg],
                                startPoint: .center,
                                endPoint: .bottom
                            )
                            VStack(alignment: .leading, spacing: 4) {
                                Text(artist.name)
                                    .font(.system(size: 36, weight: .black))
                                    .foregroundColor(.white)
                                    .shadow(color: .black.opacity(0.45), radius: 12)
                                if !artist.subtitle.isEmpty {
                                    Text(artist.subtitle)
                                        .font(.system(size: 13.5, weight: .medium))
                                        .foregroundColor(p.textSecondary)
                                }
                            }
                            .padding(16)
                        }

                        HStack(spacing: 10) {
                            Button {
                                let saved = library.toggleSave(col)
                                player.showToast(saved ? "Artiste suivi" : "Artiste retiré")
                            } label: {
                                Text(library.isSaved(artist.id) ? "Suivi" : "Suivre")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(library.isSaved(artist.id) ? p.accentLight : p.textPrimary)
                                    .padding(.horizontal, 18)
                                    .frame(height: 36)
                                    .background(p.cardFill)
                                    .clipShape(Capsule())
                                    .overlay(Capsule().strokeBorder(library.isSaved(artist.id) ? p.accentLight : p.edge, lineWidth: 1))
                            }

                            if let rVid = artist.radioVideoId, let rList = artist.radioPlaylistId {
                                Button {
                                    let seed = Track(id: rVid, title: artist.name, artist: artist.name, artistId: artist.id)
                                    Task { await player.startRadio(for: seed, playlistId: rList, title: "Radio \(artist.name)") }
                                } label: {
                                    Label("Radio", systemImage: "dot.radiowaves.left.and.right")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                        .padding(.horizontal, 16)
                                        .frame(height: 36)
                                        .background(p.cardFill)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().strokeBorder(p.edge, lineWidth: 1))
                                }
                            }

                            Spacer()

                            if !artist.topSongs.isEmpty {
                                Button {
                                    player.playList(
                                        artist.topSongs,
                                        startAt: 0,
                                        source: PlaySource(title: artist.name, kind: .artist, id: artist.id)
                                    )
                                    library.rememberCollection(col)
                                } label: {
                                    Image(systemName: "play.fill")
                                        .font(.system(size: 20))
                                        .foregroundColor(.white)
                                        .frame(width: 52, height: 52)
                                        .background(p.accent)
                                        .clipShape(Circle())
                                        .shadow(color: p.accent.opacity(0.45), radius: 12, y: 5)
                                }
                                .buttonStyle(PressScaleStyle())
                            }
                        }
                        .padding(.horizontal, 16)

                        if !artist.topSongs.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Populaires")
                                    .font(.system(size: 20, weight: .bold))
                                    .foregroundColor(p.textPrimary)
                                    .padding(.horizontal, 16)
                                ForEach(Array(artist.topSongs.enumerated()), id: \.offset) { idx, track in
                                    TrackRowView(track: track, index: idx) {
                                        player.playList(
                                            artist.topSongs,
                                            startAt: idx,
                                            source: PlaySource(title: artist.name, kind: .artist, id: artist.id)
                                        )
                                        library.rememberCollection(col)
                                    }
                                }
                            }
                        }

                        ForEach(artist.shelves) { shelf in
                            ShelfView(
                                shelf: shelf,
                                onOpenCollection: { nav.push(.collection($0)) },
                                onPlayTrack: { idx in
                                    player.playList(shelf.tracks, startAt: idx, source: PlaySource(title: shelf.title, kind: .shelf))
                                }
                            )
                        }
                    }
                    .padding(.bottom, 160)
                }
            }
            .scrollIndicators(.hidden)
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .task(id: id) { await load() }
    }

    private func load() async {
        isLoading = true
        error = nil
        do {
            artist = try await YouTube.artist(id: id)
        } catch {
            self.error = "Impossible de charger l'artiste."
        }
        isLoading = false
    }
}

// MARK: - Mood / Genre Detail View

struct MoodDetailView: View {
    let mood: MoodItem

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var shelves: [Shelf] = []
    @State private var isLoading = true
    @State private var error: String?

    var body: some View {
        let p = theme.palette
        ZStack {
            ZSBackgroundView()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 24) {
                    ZStack(alignment: .bottomLeading) {
                        LinearGradient(
                            colors: [Color(hex: mood.colorHex).opacity(0.6), .clear],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                        .frame(height: 110)
                        Text(mood.title)
                            .font(.system(size: 32, weight: .black))
                            .foregroundColor(p.textPrimary)
                            .padding(.horizontal, 16)
                            .padding(.bottom, 8)
                    }

                    if isLoading {
                        ForEach(0..<3, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 12)
                                .fill(p.cardFill)
                                .frame(height: 170)
                                .padding(.horizontal, 16)
                        }
                    } else if let error {
                        Text(error).foregroundColor(p.textMuted).padding(.horizontal, 16)
                    } else {
                        ForEach(shelves) { shelf in
                            ShelfView(
                                shelf: shelf,
                                onOpenCollection: { nav.push(.collection($0)) },
                                onPlayTrack: { idx in
                                    player.playList(shelf.tracks, startAt: idx, source: PlaySource(title: shelf.title, kind: .shelf))
                                }
                            )
                        }
                    }
                }
                .padding(.bottom, 160)
            }
            .scrollIndicators(.hidden)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .task(id: mood.params) { await load() }
    }

    private func load() async {
        isLoading = true
        error = nil
        do {
            shelves = try await YouTube.mood(params: mood.params)
        } catch {
            self.error = "Impossible de charger ce genre."
        }
        isLoading = false
    }
}

// MARK: - Sheets (Track Action Menu, Playlist Picker, ZS Wrapped)

struct TrackActionSheet: View {
    let track: Track
    let playlistId: String?

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let p = theme.palette
        ZStack {
            p.surface.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 12) {
                        CachedAsyncImage(urlString: sizedThumb(track.thumbnail, px: 160), cornerRadius: 8)
                            .frame(width: 54, height: 54)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(track.title)
                                .font(.system(size: 16, weight: .bold))
                                .foregroundColor(p.textPrimary)
                                .lineLimit(1)
                            Text(track.artist)
                                .font(.system(size: 13.5))
                                .foregroundColor(p.textMuted)
                                .lineLimit(1)
                        }
                        Spacer()
                    }
                    .padding(18)

                    Divider().background(p.edge)

                    VStack(spacing: 2) {
                        sheetAction(
                            icon: library.isLiked(track.id) ? "heart.fill" : "heart",
                            tint: library.isLiked(track.id) ? p.accentLight : p.textMuted,
                            label: library.isLiked(track.id) ? "Retirer des titres likés" : "Ajouter aux titres likés"
                        ) {
                            let liked = library.toggleLike(track)
                            player.showToast(liked ? "Ajouté aux titres likés" : "Retiré des titres likés")
                            dismiss()
                        }

                        sheetAction(icon: "text.insert", tint: p.textMuted, label: "Lire ensuite") {
                            player.playNext(track)
                            dismiss()
                        }

                        sheetAction(icon: "text.badge.plus", tint: p.textMuted, label: "Ajouter à la file d'attente") {
                            player.addToQueue(track)
                            dismiss()
                        }

                        sheetAction(icon: "plus.rectangle.on.rectangle", tint: p.textMuted, label: "Ajouter à une playlist") {
                            nav.activeSheet = .playlistPicker(track)
                        }

                        if let playlistId {
                            sheetAction(icon: "trash", tint: .red.opacity(0.85), label: "Retirer de cette playlist", isDanger: true) {
                                library.removeTrack(track.id, from: playlistId)
                                player.showToast("Titre retiré")
                                dismiss()
                            }
                        }

                        sheetAction(icon: "dot.radiowaves.left.and.right", tint: p.textMuted, label: "Lancer la radio du titre") {
                            dismiss()
                            Task { await player.startRadio(for: track) }
                        }

                        if let artistId = track.artistId, !artistId.isEmpty {
                            sheetAction(icon: "person.circle", tint: p.textMuted, label: "Voir l'artiste") {
                                nav.openArtist(id: artistId, name: track.artist)
                            }
                        }

                        if let albumId = track.albumId, !albumId.isEmpty {
                            sheetAction(icon: "opticaldisc", tint: p.textMuted, label: "Voir l'album") {
                                nav.openAlbum(id: albumId, title: track.album)
                            }
                        }
                    }
                    .padding(.vertical, 8)
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func sheetAction(icon: String, tint: Color, label: String, isDanger: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 16) {
                Image(systemName: icon)
                    .font(.system(size: 19))
                    .foregroundColor(tint)
                    .frame(width: 26)
                Text(label)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(isDanger ? Color.red.opacity(0.9) : theme.palette.textPrimary)
                Spacer()
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScaleStyle(scale: 0.985))
    }
}

struct PlaylistPickerSheet: View {
    let track: Track

    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var player: PlayerEngine
    @Environment(\.dismiss) private var dismiss

    @State private var showCreate = false
    @State private var newName = ""

    var body: some View {
        let p = theme.palette
        ZStack {
            p.surface.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Ajouter à une playlist")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundColor(p.textPrimary)
                        .padding(.horizontal, 20)
                        .padding(.top, 20)

                    Button {
                        newName = "Ma playlist n° \(library.playlists.count + 1)"
                        showCreate = true
                    } label: {
                        HStack(spacing: 14) {
                            RoundedRectangle(cornerRadius: 8)
                                .fill(p.accent.opacity(0.22))
                                .frame(width: 44, height: 44)
                                .overlay(Image(systemName: "plus").font(.system(size: 18, weight: .bold)).foregroundColor(p.accentLight))
                            Text("Nouvelle playlist")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundColor(p.accentLight)
                            Spacer()
                        }
                        .padding(.horizontal, 20)
                        .padding(.vertical, 8)
                    }

                    ForEach(library.playlists) { pl in
                        Button {
                            let added = library.addTrack(track, to: pl.id)
                            player.showToast(added ? "Ajouté à « \(pl.title) »" : "Déjà dans « \(pl.title) »")
                            dismiss()
                        } label: {
                            HStack(spacing: 14) {
                                CachedAsyncImage(urlString: sizedThumb(pl.tracks.first?.thumbnail ?? "", px: 100), cornerRadius: 8)
                                    .frame(width: 44, height: 44)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(pl.title)
                                        .font(.system(size: 15.5, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                    Text(pluralFR(pl.tracks.count, "titre"))
                                        .font(.system(size: 12.5))
                                        .foregroundColor(p.textMuted)
                                }
                                Spacer()
                            }
                            .padding(.horizontal, 20)
                            .padding(.vertical, 8)
                        }
                    }
                }
            }
        }
        .alert("Nouvelle playlist", isPresented: $showCreate) {
            TextField("Nom de la playlist", text: $newName)
            Button("Annuler", role: .cancel) {}
            Button("Créer") {
                let pl = library.createPlaylist(title: newName, initialTrack: track)
                player.showToast("Ajouté à « \(pl.title) »")
                dismiss()
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

struct ZSWrappedSheet: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var player: PlayerEngine
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let p = theme.palette
        let mins = library.totalListeningSeconds / 60
        let totalPlays = library.playCounts.values.reduce(0, +)
        let topSongs = library.topTracks(limit: 5)
        let topArtists = library.topArtists(limit: 5)

        ZStack {
            ZSBackgroundView()
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    HStack {
                        ZsoundLogoMark(size: 36)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("ZS Wrapped")
                                .font(.system(size: 24, weight: .black))
                                .foregroundColor(p.textPrimary)
                            Text("Ton activité sur cet iPhone")
                                .font(.system(size: 13))
                                .foregroundColor(p.textMuted)
                        }
                        Spacer()
                    }
                    .padding(.top, 12)

                    HStack(spacing: 12) {
                        statCard(value: "\(mins)", label: "minutes d'écoute", p: p)
                        statCard(value: "\(totalPlays)", label: "écoutes lancées", p: p)
                        statCard(value: "\(library.likes.count)", label: "titres likés", p: p)
                    }

                    if !topArtists.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Top artistes")
                                .font(.system(size: 18, weight: .bold))
                                .foregroundColor(p.textPrimary)
                            ForEach(Array(topArtists.enumerated()), id: \.offset) { i, entry in
                                HStack {
                                    Text("#\(i + 1)")
                                        .font(.system(size: 15, weight: .heavy).monospacedDigit())
                                        .foregroundColor(p.accentLight)
                                        .frame(width: 30, alignment: .leading)
                                    Text(entry.name)
                                        .font(.system(size: 15.5, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                    Spacer()
                                    Text("\(entry.plays) écoutes")
                                        .font(.system(size: 12.5))
                                        .foregroundColor(p.textMuted)
                                }
                                .padding(12)
                                .background(p.cardFill)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            }
                        }
                    }

                    if !topSongs.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Titres les plus écoutés")
                                .font(.system(size: 18, weight: .bold))
                                .foregroundColor(p.textPrimary)
                            ForEach(Array(topSongs.enumerated()), id: \.offset) { i, entry in
                                Button {
                                    player.playList([entry.track], startAt: 0, source: PlaySource(title: "ZS Wrapped", kind: .shelf))
                                    dismiss()
                                } label: {
                                    HStack(spacing: 12) {
                                        Text("#\(i + 1)")
                                            .font(.system(size: 14, weight: .heavy).monospacedDigit())
                                            .foregroundColor(p.accentLight)
                                            .frame(width: 26, alignment: .leading)
                                        CachedAsyncImage(urlString: sizedThumb(entry.track.thumbnail, px: 120), cornerRadius: 6)
                                            .frame(width: 42, height: 42)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(entry.track.title)
                                                .font(.system(size: 15, weight: .semibold))
                                                .foregroundColor(p.textPrimary)
                                                .lineLimit(1)
                                            Text(entry.track.artist)
                                                .font(.system(size: 12.5))
                                                .foregroundColor(p.textMuted)
                                                .lineLimit(1)
                                        }
                                        Spacer()
                                        Text("\(entry.plays)×")
                                            .font(.system(size: 12.5, weight: .semibold).monospacedDigit())
                                            .foregroundColor(p.accentLight)
                                    }
                                    .padding(10)
                                    .background(p.cardFill)
                                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                                }
                            }
                        }
                    } else {
                        Text("Écoute quelques morceaux pour voir apparaître tes statistiques ZS Wrapped.")
                            .font(.system(size: 14))
                            .foregroundColor(p.textMuted)
                            .padding(.top, 12)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private func statCard(value: String, label: String, p: ZSPalette) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value)
                .font(.system(size: 24, weight: .black).monospacedDigit())
                .foregroundColor(p.accentLight)
            Text(label)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundColor(p.textMuted)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(p.cardFill)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(p.edge, lineWidth: 1))
    }
}
