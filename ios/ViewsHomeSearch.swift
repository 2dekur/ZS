// Zsound iOS: HomeView (Quick Grid, ZS Mix, Ton mix ZS via ZS Algorithm, Instant Cached Shelves) & SearchView.
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var shelves: [Shelf] = []
    @State private var tonMixTracks: [Track] = []
    @State private var tonMixKey: String = ""
    @State private var becauseYouListenTitle: String = ""
    @State private var becauseYouListenTracks: [Track] = []
    @State private var becauseKey: String = ""
    @State private var isLoading = false
    @State private var loadError: String?

    private var greeting: String {
        let h = Calendar.current.component(.hour, from: Date())
        if h < 5 { return "Bonne nuit" }
        if h < 12 { return "Bonjour" }
        if h < 18 { return "Bon après-midi" }
        return "Bonsoir"
    }

    private enum QuickEntry: Identifiable {
        case liked
        case collection(CollectionItem)
        case track(Track)

        var id: String {
            switch self {
            case .liked: return "q-liked"
            case .collection(let c): return "q-col-\(c.id)"
            case .track(let t): return "q-trk-\(t.id)"
            }
        }
    }

    private var quickEntries: [QuickEntry] {
        var out: [QuickEntry] = []
        if !library.likes.isEmpty {
            out.append(.liked)
        }
        for col in library.recentCols {
            if out.count >= 6 { break }
            out.append(.collection(col))
        }
        for t in library.recents {
            if out.count >= 6 { break }
            out.append(.track(t))
        }
        return out
    }

    var body: some View {
        let p = theme.palette
        let mixes = library.zsMixes()
        let activeShelves = shelves.isEmpty ? library.cachedHomeShelves : shelves

        ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                // Header: Zsound mark + Greeting + Wrapped shortcut
                HStack(spacing: 12) {
                    ZsoundLogoMark(size: 30)
                    Text(greeting)
                        .font(.system(size: 29, weight: .heavy))
                        .foregroundColor(p.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Spacer()
                    Button {
                        Haptics.light()
                        nav.activeSheet = .wrapped
                    } label: {
                        Image(systemName: "chart.bar.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(p.accentLight)
                            .frame(width: 38, height: 38)
                            .background(p.cardFill)
                            .clipShape(Circle())
                            .overlay(Circle().strokeBorder(p.edge, lineWidth: 1))
                    }
                    .accessibilityLabel("ZS Wrapped")
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)

                // First-run welcome card
                if library.likes.isEmpty && library.recents.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Bienvenue sur Zsound")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundColor(p.textPrimary)
                        Text("Recherche tes morceaux préférés, explore les genres et laisse l'algorithme ZS composer tes mix.")
                            .font(.system(size: 14))
                            .foregroundColor(p.textSecondary)
                        Button {
                            nav.selectTab(.search)
                        } label: {
                            Label("Rechercher un titre", systemImage: "magnifyingglass")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 18)
                                .frame(height: 38)
                                .background(p.accent)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(PressScaleStyle())
                        .padding(.top, 4)
                    }
                    .padding(18)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 18, style: .continuous)
                            .fill(LinearGradient(colors: [p.accent.opacity(0.35), p.violet.opacity(0.16)], startPoint: .topLeading, endPoint: .bottomTrailing))
                    )
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(p.edge, lineWidth: 1))
                    .padding(.horizontal, 16)
                }

                // 2-column Quick Grid (up to 6 tiles)
                if !quickEntries.isEmpty {
                    LazyVGrid(
                        columns: [
                            GridItem(.flexible(), spacing: 8),
                            GridItem(.flexible(), spacing: 8),
                        ],
                        spacing: 8
                    ) {
                        ForEach(quickEntries) { entry in
                            quickTile(entry, p: p)
                        }
                    }
                    .padding(.horizontal, 16)
                }

                // Conçu pour toi (Découvertes de la semaine, Mix du moment, En boucle, Favoris oubliés)
                if !library.likes.isEmpty || !library.recents.isEmpty {
                    forYouSection(p: p)
                }

                // ZS Mix Shelf (daily seeds + Zsound blue gradient + vector Z glyph)
                if !mixes.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("ZS Mix")
                            .font(.system(size: 20, weight: .bold))
                            .foregroundColor(p.textPrimary)
                            .padding(.horizontal, 16)

                        ScrollView(.horizontal, showsIndicators: false) {
                            LazyHStack(alignment: .top, spacing: 12) {
                                ForEach(mixes) { mix in
                                    Button {
                                        Haptics.light()
                                        nav.push(.zsMix(mix))
                                    } label: {
                                        VStack(alignment: .leading, spacing: 6) {
                                            ZStack(alignment: .bottomLeading) {
                                                CachedAsyncImage(urlString: sizedThumb(mix.thumbnail, px: 340), cornerRadius: 12)
                                                    .frame(width: 148, height: 148)

                                                LinearGradient(
                                                    colors: [.clear, Color(hex: mix.accentHex).opacity(0.92)],
                                                    startPoint: .top,
                                                    endPoint: .bottom
                                                )
                                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                                                VStack(alignment: .leading) {
                                                    ZLogoGlyph()
                                                        .stroke(.white.opacity(0.95), style: StrokeStyle(lineWidth: 3.4, lineCap: .round, lineJoin: .round))
                                                        .frame(width: 16, height: 16)
                                                    Spacer()
                                                    Text(mix.title)
                                                        .font(.system(size: 18, weight: .heavy))
                                                        .foregroundColor(.white)
                                                }
                                                .padding(11)
                                            }
                                            .frame(width: 148, height: 148)
                                            .shadow(color: .black.opacity(0.35), radius: 10, y: 5)

                                            Text(mix.subtitle)
                                                .font(.system(size: 12.5))
                                                .foregroundColor(p.textMuted)
                                                .lineLimit(1)
                                        }
                                        .frame(width: 148, alignment: .leading)
                                    }
                                    .buttonStyle(PressScaleStyle())
                                }
                            }
                            .padding(.horizontal, 16)
                        }
                    }
                }

                // "Ton mix ZS" powered by the full PC ZS Algorithm
                if !tonMixTracks.isEmpty {
                    ShelfView(
                        shelf: Shelf(id: "home-tonmix", title: "Ton mix ZS", tracks: tonMixTracks),
                        onOpenCollection: { nav.push(.collection($0)) },
                        onPlayTrack: { idx in
                            player.playList(tonMixTracks, startAt: idx, source: PlaySource(title: "Ton mix ZS", kind: .mix))
                        }
                    )
                }

                // "Parce que tu écoutes [Artiste]"
                if !becauseYouListenTracks.isEmpty, !becauseYouListenTitle.isEmpty {
                    ShelfView(
                        shelf: Shelf(id: "home-because", title: "Parce que tu écoutes \(becauseYouListenTitle)", tracks: becauseYouListenTracks),
                        onOpenCollection: { nav.push(.collection($0)) },
                        onPlayTrack: { idx in
                            player.playList(becauseYouListenTracks, startAt: idx, source: PlaySource(title: "Parce que tu écoutes \(becauseYouListenTitle)", kind: .mix))
                        }
                    )
                }

                // Recently Played Shelf
                if !library.recents.isEmpty {
                    let recents = Array(library.recents.prefix(20))
                    ShelfView(
                        shelf: Shelf(id: "home-recents", title: "Écoutés récemment", tracks: recents),
                        onOpenCollection: { nav.push(.collection($0)) },
                        onPlayTrack: { idx in
                            player.playList(recents, startAt: idx, source: PlaySource(title: "Écoutés récemment", kind: .recent, id: "recent"))
                        }
                    )
                }

                // YouTube Music Home Shelves
                if isLoading && activeShelves.isEmpty {
                    ForEach(0..<2, id: \.self) { _ in
                        VStack(alignment: .leading, spacing: 10) {
                            RoundedRectangle(cornerRadius: 6).fill(p.cardFill).frame(width: 160, height: 20).padding(.horizontal, 16)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 12) {
                                    ForEach(0..<4, id: \.self) { _ in
                                        RoundedRectangle(cornerRadius: 11).fill(p.cardFill).frame(width: 146, height: 180)
                                    }
                                }
                                .padding(.horizontal, 16)
                            }
                        }
                    }
                } else if let loadError, activeShelves.isEmpty {
                    VStack(spacing: 12) {
                        Text(loadError)
                            .font(.system(size: 14))
                            .foregroundColor(p.textMuted)
                        Button("Réessayer") {
                            Task { await loadHome(force: true) }
                        }
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 20)
                        .frame(height: 38)
                        .background(p.accent)
                        .clipShape(Capsule())
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 32)
                } else {
                    ForEach(activeShelves) { shelf in
                        ShelfView(
                            shelf: shelf,
                            onOpenCollection: { col in
                                if col.kind == .artist {
                                    nav.push(.artist(id: col.id, name: col.title))
                                } else {
                                    nav.push(.collection(col))
                                }
                            },
                            onPlayTrack: { idx in
                                player.playMix(from: shelf.tracks[idx], title: shelf.title)
                            }
                        )
                    }
                }
            }
            .padding(.bottom, player.current != nil ? 142 : 84)
        }
        .scrollIndicators(.hidden)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(ZSBackgroundView())
        .toolbar(.hidden, for: .navigationBar)
        .refreshable {
            await loadHome(force: true)
            await loadTonMix(force: true)
        }
        .task {
            if !library.isHomeCacheFresh() || shelves.isEmpty {
                await loadHome(force: false)
            }
            await loadTonMix(force: false)
        }
        .onChange(of: library.algoMode) { _ in
            Task { await loadTonMix(force: true) }
        }
    }

    @ViewBuilder
    private func quickTile(_ entry: QuickEntry, p: ZSPalette) -> some View {
        Button {
            Haptics.light()
            switch entry {
            case .liked:
                nav.push(.liked)
            case .collection(let col):
                if col.kind == .artist { nav.push(.artist(id: col.id, name: col.title)) }
                else { nav.push(.collection(col)) }
            case .track(let t):
                player.playMix(from: t)
            }
        } label: {
            HStack(spacing: 10) {
                switch entry {
                case .liked:
                    LinearGradient(colors: [p.accent, p.violet], startPoint: .topLeading, endPoint: .bottomTrailing)
                        .frame(width: 54, height: 54)
                        .overlay(Image(systemName: "heart.fill").font(.system(size: 19)).foregroundColor(.white))
                case .collection(let col):
                    CachedAsyncImage(
                        urlString: sizedThumb(col.thumbnail, px: 140),
                        cornerRadius: 0,
                        isCircle: col.kind == .artist
                    )
                    .frame(width: col.kind == .artist ? 42 : 54, height: col.kind == .artist ? 42 : 54)
                    .padding(.leading, col.kind == .artist ? 6 : 0)
                case .track(let t):
                    CachedAsyncImage(urlString: sizedThumb(t.thumbnail, px: 140), cornerRadius: 0)
                        .frame(width: 54, height: 54)
                }

                Text({
                    switch entry {
                    case .liked: return "Titres likés"
                    case .collection(let col): return col.title
                    case .track(let t): return t.title
                    }
                }())
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(p.textPrimary)
                .lineLimit(2)
                .multilineTextAlignment(.leading)

                Spacer(minLength: 4)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .frame(height: 54)
            .background(p.cardFill)
            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(p.edge, lineWidth: 0.7))
        }
        .buttonStyle(PressScaleStyle(scale: 0.97))
    }

    private func loadHome(force: Bool) async {
        if force || (shelves.isEmpty && library.cachedHomeShelves.isEmpty) {
            isLoading = true
        }
        loadError = nil
        do {
            let fresh = try await YouTube.home(forceRefresh: force)
            shelves = fresh
            library.saveHomeCache(fresh)
        } catch {
            if shelves.isEmpty && library.cachedHomeShelves.isEmpty {
                loadError = "Impossible de charger l'accueil. Vérifie ta connexion."
            }
        }
        isLoading = false
    }

    @ViewBuilder
    private func forYouSection(p: ZSPalette) -> some View {
        let repeatTracks = library.onRepeatTracks()
        let forgottenTracks = library.forgottenTracks()
        VStack(alignment: .leading, spacing: 12) {
            Text("Conçu pour toi")
                .font(.system(size: 20, weight: .bold))
                .foregroundColor(p.textPrimary)
                .padding(.horizontal, 16)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 12) {
                    forYouCard(
                        title: "Découvertes de la semaine",
                        subtitle: "Pépites personnalisées",
                        icon: "sparkles",
                        colors: [Color(hex: "16B8A6"), p.accent]
                    ) {
                        nav.push(.discoverWeekly)
                    }

                    forYouCard(
                        title: DayMoment.current().titleFR,
                        subtitle: "Adapté à cette heure",
                        icon: "sun.max.fill",
                        colors: [Color(red: 0.28, green: 0.45, blue: 1.0), p.violet]
                    ) {
                        nav.push(.momentMix)
                    }

                    if !repeatTracks.isEmpty {
                        forYouCard(
                            title: "En boucle",
                            subtitle: pluralFR(repeatTracks.count, "titre"),
                            icon: "repeat",
                            colors: [p.accent, Color(red: 0.09, green: 0.20, blue: 0.56)]
                        ) {
                            nav.push(.onRepeat)
                        }
                    }

                    if !forgottenTracks.isEmpty {
                        forYouCard(
                            title: "Favoris oubliés",
                            subtitle: pluralFR(forgottenTracks.count, "titre"),
                            icon: "clock.arrow.circlepath",
                            colors: [p.violet.opacity(0.9), Color(red: 0.08, green: 0.12, blue: 0.25)]
                        ) {
                            nav.push(.forgotten)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
        }
    }

    private func forYouCard(
        title: String,
        subtitle: String,
        icon: String,
        colors: [Color],
        action: @escaping () -> Void
    ) -> some View {
        let p = theme.palette
        return Button {
            Haptics.light()
            action()
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                ZStack(alignment: .bottomLeading) {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
                    VStack(alignment: .leading) {
                        HStack {
                            ZLogoGlyph()
                                .stroke(.white.opacity(0.95), style: StrokeStyle(lineWidth: 3.4, lineCap: .round, lineJoin: .round))
                                .frame(width: 15, height: 15)
                            Spacer()
                            Image(systemName: icon)
                                .font(.system(size: 16, weight: .bold))
                                .foregroundColor(.white.opacity(0.9))
                        }
                        Spacer()
                        Text(title)
                            .font(.system(size: 15.5, weight: .heavy))
                            .foregroundColor(.white)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                    .padding(11)
                }
                .frame(width: 148, height: 148)
                .shadow(color: .black.opacity(0.32), radius: 10, y: 5)

                Text(subtitle)
                    .font(.system(size: 12.5))
                    .foregroundColor(p.textMuted)
                    .lineLimit(1)
            }
            .frame(width: 148, alignment: .leading)
        }
        .buttonStyle(PressScaleStyle())
    }

    private func loadTonMix(force: Bool) async {
        let profile = library.listenerProfile()
        if let seed = library.recents.first ?? library.likes.first {
            let key = "\(seed.id):\(library.algoMode.rawValue)"
            if force || tonMixKey != key || tonMixTracks.isEmpty {
                let mix = await YouTube.buildMix(
                    seed: seed,
                    profile: profile,
                    liked: library.likes,
                    recent: library.recents,
                    mode: library.algoMode,
                    limit: 16
                )
                if !mix.isEmpty {
                    tonMixKey = key
                    tonMixTracks = mix
                }
            }
        }
        if let top = library.topTasteSeed() {
            let bKey = "\(top.seed.id):\(top.artistName)"
            if force || becauseKey != bKey || becauseYouListenTracks.isEmpty {
                let mix = await YouTube.buildMix(
                    seed: top.seed,
                    profile: profile,
                    liked: library.likes,
                    recent: library.recents,
                    mode: .balanced,
                    limit: 14
                )
                if !mix.isEmpty {
                    becauseKey = bKey
                    becauseYouListenTitle = top.artistName
                    becauseYouListenTracks = mix
                }
            }
        }
    }
}

// MARK: - Search View (Liquid Glass Search Bar + Spotify-style Tilted Genre Tiles)

private enum SearchFilter: String, CaseIterable, Identifiable {
    case all = "Tout"
    case songs = "Titres"
    case artists = "Artistes"
    case albums = "Albums"
    case playlists = "Playlists"
    var id: String { rawValue }
}

struct SearchView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var query = ""
    @State private var suggestions: [String] = []
    @State private var results: SearchResults?
    @State private var filter: SearchFilter = .all
    @State private var moodGroups: [MoodGroup] = []
    @State private var isSearching = false
    @State private var searchError: String?
    @State private var suggestTask: Task<Void, Never>?
    @FocusState private var isFocused: Bool

    var body: some View {
        let p = theme.palette
        VStack(spacing: 0) {
            if !isFocused && results == nil && query.isEmpty {
                HStack {
                    Text("Recherche")
                        .font(.system(size: 31, weight: .heavy))
                        .foregroundColor(p.textPrimary)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)
                .padding(.bottom, 6)
            }

            // Liquid Glass Search Field
            HStack(spacing: 10) {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(isFocused ? p.accentLight : p.textSecondary)

                    TextField("Que souhaitez-vous écouter ?", text: $query)
                        .focused($isFocused)
                        .font(.system(size: 16, weight: .medium))
                        .foregroundColor(p.textPrimary)
                        .tint(p.accentLight)
                        .autocorrectionDisabled(true)
                        .textInputAutocapitalization(.never)
                        .submitLabel(.search)
                        .onSubmit {
                            Task { await executeSearch(query) }
                        }
                        .onChange(of: query) { newVal in
                            handleQueryChange(newVal)
                        }

                    if !query.isEmpty {
                        Button {
                            query = ""
                            suggestions = []
                            results = nil
                            searchError = nil
                            isFocused = true
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 17))
                                .foregroundColor(p.textMuted)
                        }
                    }
                }
                .padding(.horizontal, 14)
                .frame(height: 46)
                .background(
                    RoundedRectangle(cornerRadius: 15, style: .continuous)
                        .fill(.ultraThinMaterial)
                        .overlay(
                            RoundedRectangle(cornerRadius: 15, style: .continuous)
                                .fill(p.accentLight.opacity(isFocused ? 0.14 : 0.08))
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 15, style: .continuous)
                                .strokeBorder(
                                    isFocused ? p.accentLight.opacity(0.65) : p.edge,
                                    lineWidth: isFocused ? 1.3 : 0.9
                                )
                        )
                )

                if isFocused || !query.isEmpty || results != nil {
                    Button("Annuler") {
                        query = ""
                        suggestions = []
                        results = nil
                        searchError = nil
                        isFocused = false
                    }
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(p.textPrimary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            ScrollView {
                if isSearching {
                    VStack(spacing: 10) {
                        ForEach(0..<8, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 10)
                                .fill(p.cardFill)
                                .frame(height: 54)
                                .padding(.horizontal, 16)
                        }
                    }
                    .padding(.top, 12)
                } else if let searchError {
                    VStack(spacing: 12) {
                        Text(searchError).foregroundColor(p.textMuted)
                        Button("Réessayer") { Task { await executeSearch(query) } }
                            .padding(.horizontal, 18).padding(.vertical, 9)
                            .background(p.accent).foregroundColor(.white).clipShape(Capsule())
                    }
                    .padding(.top, 48)
                    .frame(maxWidth: .infinity)
                } else if let results {
                    resultsView(results, p: p)
                } else if !suggestions.isEmpty && !query.trimmingCharacters(in: .whitespaces).isEmpty {
                    suggestionsView(p: p)
                } else {
                    idleGenresView(p: p)
                }
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(ZSBackgroundView())
        .toolbar(.hidden, for: .navigationBar)
        .task {
            if moodGroups.isEmpty {
                moodGroups = (try? await YouTube.moods()) ?? []
            }
        }
    }

    private func handleQueryChange(_ val: String) {
        suggestTask?.cancel()
        let trimmed = val.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty {
            suggestions = []
            results = nil
            searchError = nil
            return
        }
        suggestTask = Task {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            if let list = try? await YouTube.suggestions(trimmed) {
                var merged = [trimmed]
                for item in list where item.caseInsensitiveCompare(trimmed) != .orderedSame {
                    merged.append(item)
                }
                suggestions = Array(merged.prefix(7))
            }
        }
    }

    private func executeSearch(_ raw: String) async {
        let q = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        suggestTask?.cancel()
        query = q
        filter = .all
        isFocused = false
        isSearching = true
        searchError = nil
        library.addSearch(q)
        do {
            results = try await YouTube.searchAll(q)
        } catch {
            searchError = "Recherche impossible. Vérifie ta connexion."
        }
        isSearching = false
    }

    @ViewBuilder
    private func suggestionsView(p: ZSPalette) -> some View {
        LazyVStack(spacing: 0) {
            ForEach(suggestions, id: \.self) { s in
                Button {
                    Task { await executeSearch(s) }
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 16))
                            .foregroundColor(p.textMuted)
                        Text(s)
                            .font(.system(size: 16))
                            .foregroundColor(p.textPrimary)
                        Spacer()
                        Image(systemName: "arrow.up.left")
                            .font(.system(size: 13))
                            .foregroundColor(p.textMuted)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 13)
                    .contentShape(Rectangle())
                }
            }
        }
        .padding(.bottom, player.current != nil ? 142 : 84)
    }

    @ViewBuilder
    private func idleGenresView(p: ZSPalette) -> some View {
        LazyVStack(alignment: .leading, spacing: 22) {
            if !library.searches.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("Recherches récentes")
                            .font(.system(size: 18, weight: .bold))
                            .foregroundColor(p.textPrimary)
                        Spacer()
                        Button("Effacer") {
                            library.clearSearches()
                        }
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundColor(p.accentLight)
                    }
                    .padding(.horizontal, 16)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(library.searches, id: \.self) { item in
                                Button {
                                    Task { await executeSearch(item) }
                                } label: {
                                    Text(item)
                                        .font(.system(size: 13.5, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                        .padding(.horizontal, 14)
                                        .frame(height: 34)
                                        .background(p.cardFill)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().strokeBorder(p.edge, lineWidth: 0.8))
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
            }

            if moodGroups.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(0..<8, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: 12).fill(p.cardFill).frame(height: 92)
                    }
                }
                .padding(.horizontal, 16)
            } else {
                ForEach(moodGroups) { group in
                    VStack(alignment: .leading, spacing: 12) {
                        Text(group.title)
                            .font(.system(size: 19, weight: .bold))
                            .foregroundColor(p.textPrimary)
                            .padding(.horizontal, 16)

                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                            ForEach(group.items) { mood in
                                MoodTileCard(mood: mood) {
                                    Haptics.light()
                                    nav.push(.mood(mood))
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                    }
                }
            }
        }
        .padding(.top, 8)
        .padding(.bottom, player.current != nil ? 142 : 84)
    }

    @ViewBuilder
    private func resultsView(_ res: SearchResults, p: ZSPalette) -> some View {
        let availableFilters = SearchFilter.allCases.filter { f in
            switch f {
            case .all: return true
            case .songs: return !res.songs.isEmpty
            case .artists: return !res.artists.isEmpty
            case .albums: return !res.albums.isEmpty
            case .playlists: return !res.playlists.isEmpty
            }
        }

        LazyVStack(alignment: .leading, spacing: 18) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(availableFilters) { f in
                        Button {
                            Haptics.selection()
                            filter = f
                        } label: {
                            Text(f.rawValue)
                                .font(.system(size: 13.5, weight: .semibold))
                                .foregroundColor(filter == f ? .white : p.textSecondary)
                                .padding(.horizontal, 15)
                                .frame(height: 34)
                                .background(filter == f ? p.accent : p.cardFill)
                                .clipShape(Capsule())
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.top, 4)

            if filter == .all {
                if let top = res.top ?? res.artists.first {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Meilleur résultat")
                            .font(.system(size: 19, weight: .bold))
                            .foregroundColor(p.textPrimary)
                            .padding(.horizontal, 16)
                        Button {
                            if top.kind == .artist { nav.push(.artist(id: top.id, name: top.title)) }
                            else { nav.push(.collection(top)) }
                        } label: {
                            HStack(spacing: 14) {
                                CachedAsyncImage(
                                    urlString: sizedThumb(top.thumbnail, px: 240),
                                    cornerRadius: 10,
                                    isCircle: top.kind == .artist
                                )
                                .frame(width: 72, height: 72)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(top.title)
                                        .font(.system(size: 19, weight: .heavy))
                                        .foregroundColor(p.textPrimary)
                                        .lineLimit(1)
                                    Text(top.kind.labelFR)
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(p.accentLight)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 3)
                                        .background(p.accent.opacity(0.20))
                                        .clipShape(Capsule())
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .foregroundColor(p.textMuted)
                            }
                            .padding(14)
                            .background(p.cardFill)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(p.edge, lineWidth: 1))
                        }
                        .buttonStyle(PressScaleStyle())
                        .padding(.horizontal, 16)
                    }
                }

                if !res.songs.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("Titres")
                                .font(.system(size: 19, weight: .bold))
                                .foregroundColor(p.textPrimary)
                            Spacer()
                            if res.songs.count > 5 {
                                Button("Tout voir") { filter = .songs }
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundColor(p.accentLight)
                            }
                        }
                        .padding(.horizontal, 16)
                        ForEach(Array(res.songs.prefix(5).enumerated()), id: \.offset) { idx, track in
                            TrackRowView(track: track, index: idx) {
                                player.playList(res.songs, startAt: idx, source: PlaySource(title: "Recherche « \(query) »", kind: .search))
                            }
                        }
                    }
                }

                if !res.artists.isEmpty {
                    ShelfView(
                        shelf: Shelf(id: "s-artists", title: "Artistes", collections: res.artists),
                        onOpenCollection: { nav.push(.artist(id: $0.id, name: $0.title)) },
                        onPlayTrack: { _ in }
                    )
                }
                if !res.albums.isEmpty {
                    ShelfView(
                        shelf: Shelf(id: "s-albums", title: "Albums", collections: res.albums),
                        onOpenCollection: { nav.push(.collection($0)) },
                        onPlayTrack: { _ in }
                    )
                }
                if !res.playlists.isEmpty {
                    ShelfView(
                        shelf: Shelf(id: "s-playlists", title: "Playlists", collections: res.playlists),
                        onOpenCollection: { nav.push(.collection($0)) },
                        onPlayTrack: { _ in }
                    )
                }
            } else if filter == .songs {
                ForEach(Array(res.songs.enumerated()), id: \.offset) { idx, track in
                    TrackRowView(track: track, index: idx) {
                        player.playList(res.songs, startAt: idx, source: PlaySource(title: "Recherche « \(query) »", kind: .search))
                    }
                }
            } else {
                let items: [CollectionItem] = {
                    switch filter {
                    case .artists: return res.artists
                    case .albums: return res.albums
                    case .playlists: return res.playlists
                    default: return []
                    }
                }()
                ForEach(items) { col in
                    Button {
                        if col.kind == .artist { nav.push(.artist(id: col.id, name: col.title)) }
                        else { nav.push(.collection(col)) }
                    } label: {
                        HStack(spacing: 12) {
                            CachedAsyncImage(
                                urlString: sizedThumb(col.thumbnail, px: 140),
                                cornerRadius: 8,
                                isCircle: col.kind == .artist
                            )
                            .frame(width: 50, height: 50)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(col.title)
                                    .font(.system(size: 15.5, weight: .semibold))
                                    .foregroundColor(p.textPrimary)
                                    .lineLimit(1)
                                Text(col.displaySubtitle)
                                    .font(.system(size: 13))
                                    .foregroundColor(p.textMuted)
                                    .lineLimit(1)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(p.textMuted)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 6)
                    }
                }
            }
        }
        .padding(.bottom, player.current != nil ? 142 : 84)
    }
}

private struct MoodTileCard: View {
    let mood: MoodItem
    let onTap: () -> Void

    @EnvironmentObject private var library: LibraryStore
    @State private var coverURL: String = ""

    var body: some View {
        let baseColor = Color(hex: mood.colorHex)
        Button(action: onTap) {
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [baseColor.opacity(0.92), baseColor.opacity(0.55)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )

                if !coverURL.isEmpty {
                    HStack {
                        Spacer()
                        VStack {
                            Spacer()
                            CachedAsyncImage(urlString: sizedThumb(coverURL, px: 200), cornerRadius: 8)
                                .frame(width: 60, height: 60)
                                .shadow(color: .black.opacity(0.35), radius: 8, x: -2, y: 4)
                                .rotationEffect(.degrees(22))
                                .offset(x: 10, y: 12)
                        }
                    }
                }

                Text(mood.title)
                    .font(.system(size: 15, weight: .heavy))
                    .foregroundColor(.white)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .padding(.top, 11)
                    .padding(.leading, 12)
                    .padding(.trailing, 52)
                    .shadow(color: .black.opacity(0.25), radius: 4, y: 1)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 92)
            .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.14), lineWidth: 0.7)
            )
        }
        .buttonStyle(PressScaleStyle())
        .task(id: mood.params) {
            if let hit = library.moodCovers[mood.params] {
                coverURL = hit
                return
            }
            guard !mood.params.isEmpty else { return }
            if let url = try? await YouTube.moodCover(params: mood.params), !url.isEmpty {
                coverURL = url
                library.cacheMoodCover(params: mood.params, url: url)
            }
        }
    }
}
