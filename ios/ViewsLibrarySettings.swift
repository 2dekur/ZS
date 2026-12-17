// Zsound iOS: LibraryView & Spotify-grade SettingsView (Theme Zsound Bleu / Noir pur OLED, Audio Quality, Sleep Timer, Cache, Version).
import SwiftUI
import UIKit

private enum LibraryFilter: String, CaseIterable, Identifiable {
    case all = "Tout"
    case playlists = "Playlists"
    case albums = "Albums"
    case artists = "Artistes"
    var id: String { rawValue }
}

struct LibraryView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var filter: LibraryFilter = .all
    @State private var showNewPlaylist = false
    @State private var newPlaylistName = ""

    private var filteredSaved: [CollectionItem] {
        library.saved.filter { col in
            switch filter {
            case .all: return true
            case .playlists: return col.kind == .playlist
            case .albums: return col.kind == .album
            case .artists: return col.kind == .artist
            }
        }
    }

    var body: some View {
        let p = theme.palette
        let repeatTracks = library.onRepeatTracks()
        let momentTracks = library.momentMixTracks()
        let forgottenTracks = library.forgottenTracks()

        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("Bibliothèque")
                        .font(.system(size: 31, weight: .heavy))
                        .foregroundColor(p.textPrimary)
                    Spacer()
                    Button {
                        newPlaylistName = "Ma playlist n° \(library.playlists.count + 1)"
                        showNewPlaylist = true
                    } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundColor(p.textPrimary)
                            .frame(width: 40, height: 40)
                            .background(p.cardFill)
                            .clipShape(Circle())
                            .overlay(Circle().strokeBorder(p.edge, lineWidth: 1))
                    }
                    .accessibilityLabel("Nouvelle playlist")
                }
                .padding(.horizontal, 16)
                .padding(.top, 10)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(LibraryFilter.allCases) { f in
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

                VStack(spacing: 2) {
                    if filter == .all || filter == .playlists {
                        Button {
                            nav.push(.liked)
                        } label: {
                            HStack(spacing: 12) {
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(LinearGradient(colors: [p.accent, p.violet], startPoint: .topLeading, endPoint: .bottomTrailing))
                                    .frame(width: 52, height: 52)
                                    .overlay(Image(systemName: "heart.fill").font(.system(size: 20)).foregroundColor(.white))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Titres likés")
                                        .font(.system(size: 16, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                    Text("Playlist · \(pluralFR(library.likes.count, "titre"))")
                                        .font(.system(size: 13))
                                        .foregroundColor(p.textMuted)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 7)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(PressScaleStyle(scale: 0.985))
                    }

                    if filter == .all {
                        Button {
                            nav.push(.recents)
                        } label: {
                            HStack(spacing: 12) {
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(LinearGradient(colors: [Color(red: 0.11, green: 0.16, blue: 0.30), p.surface], startPoint: .topLeading, endPoint: .bottomTrailing))
                                    .frame(width: 52, height: 52)
                                    .overlay(Image(systemName: "clock.fill").font(.system(size: 20)).foregroundColor(p.accentLight))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Écoutés récemment")
                                        .font(.system(size: 16, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                    Text(pluralFR(library.recents.count, "titre"))
                                        .font(.system(size: 13))
                                        .foregroundColor(p.textMuted)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 7)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(PressScaleStyle(scale: 0.985))

                        Button {
                            nav.activeSheet = .wrapped
                        } label: {
                            HStack(spacing: 12) {
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(LinearGradient(colors: [p.accent.opacity(0.45), p.violet.opacity(0.35)], startPoint: .topLeading, endPoint: .bottomTrailing))
                                    .frame(width: 52, height: 52)
                                    .overlay(Image(systemName: "chart.bar.fill").font(.system(size: 20)).foregroundColor(.white))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("ZS Wrapped")
                                        .font(.system(size: 16, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                    Text("Tes statistiques et tops d'écoute")
                                        .font(.system(size: 13))
                                        .foregroundColor(p.textMuted)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 7)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(PressScaleStyle(scale: 0.985))
                    }

                    if filter == .all || filter == .playlists {
                        if !library.likes.isEmpty || !library.recents.isEmpty {
                            smartRow(title: "Découvertes de la semaine", sub: "Nouveautés choisies pour toi", icon: "sparkles", colors: [Color(hex: "16B8A6"), p.accent]) {
                                nav.push(.discoverWeekly)
                            }
                        }
                        if !repeatTracks.isEmpty {
                            smartRow(title: "En boucle", sub: "Tes titres du moment · \(pluralFR(repeatTracks.count, "titre"))", icon: "repeat", colors: [p.accent, Color(red: 0.09, green: 0.20, blue: 0.56)]) {
                                nav.push(.onRepeat)
                            }
                        }
                        if !momentTracks.isEmpty {
                            smartRow(title: DayMoment.current().titleFR, sub: "Adapté à cette heure · \(pluralFR(momentTracks.count, "titre"))", icon: "sparkles", colors: [Color(red: 0.28, green: 0.45, blue: 1.0), p.violet]) {
                                nav.push(.momentMix)
                            }
                        }
                        if !forgottenTracks.isEmpty {
                            smartRow(title: "Favoris oubliés", sub: "À redécouvrir · \(pluralFR(forgottenTracks.count, "titre"))", icon: "clock.arrow.circlepath", colors: [p.violet.opacity(0.85), Color(red: 0.08, green: 0.12, blue: 0.25)]) {
                                nav.push(.forgotten)
                            }
                        }

                        ForEach(library.playlists) { pl in
                            Button {
                                nav.push(.localPlaylist(id: pl.id))
                            } label: {
                                HStack(spacing: 12) {
                                    playlistThumb(pl, p: p)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(pl.title)
                                            .font(.system(size: 16, weight: .semibold))
                                            .foregroundColor(p.textPrimary)
                                            .lineLimit(1)
                                        Text("Ta playlist · \(pluralFR(pl.tracks.count, "titre"))")
                                            .font(.system(size: 13))
                                            .foregroundColor(p.textMuted)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 7)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(PressScaleStyle(scale: 0.985))
                        }
                    }

                    ForEach(filteredSaved) { col in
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
                                .frame(width: 52, height: 52)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(col.title)
                                        .font(.system(size: 16, weight: .semibold))
                                        .foregroundColor(p.textPrimary)
                                        .lineLimit(1)
                                    Text(col.displaySubtitle)
                                        .font(.system(size: 13))
                                        .foregroundColor(p.textMuted)
                                        .lineLimit(1)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 7)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(PressScaleStyle(scale: 0.985))
                    }
                }

                if library.playlists.isEmpty && library.saved.isEmpty {
                    Text("Crée une playlist avec + ou suis des artistes et albums pour les retrouver ici.")
                        .font(.system(size: 14))
                        .foregroundColor(p.textMuted)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                        .padding(.horizontal, 32)
                        .padding(.top, 24)
                }
            }
            .padding(.bottom, player.current != nil ? 142 : 84)
        }
        .scrollIndicators(.hidden)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(ZSBackgroundView())
        .toolbar(.hidden, for: .navigationBar)
        .alert("Nouvelle playlist", isPresented: $showNewPlaylist) {
            TextField("Nom de la playlist", text: $newPlaylistName)
            Button("Annuler", role: .cancel) {}
            Button("Créer") {
                let pl = library.createPlaylist(title: newPlaylistName)
                player.showToast("Playlist « \(pl.title) » créée")
                nav.push(.localPlaylist(id: pl.id))
            }
        }
    }

    private func smartRow(title: String, sub: String, icon: String, colors: [Color], action: @escaping () -> Void) -> some View {
        let p = theme.palette
        return Button(action: action) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
                    .frame(width: 52, height: 52)
                    .overlay(Image(systemName: icon).font(.system(size: 19, weight: .semibold)).foregroundColor(.white))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(p.textPrimary)
                    Text(sub)
                        .font(.system(size: 13))
                        .foregroundColor(p.textMuted)
                }
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(p.textMuted)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 7)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScaleStyle(scale: 0.985))
    }

    @ViewBuilder
    private func playlistThumb(_ pl: LocalPlaylist, p: ZSPalette) -> some View {
        if pl.tracks.count >= 4 {
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    CachedAsyncImage(urlString: sizedThumb(pl.tracks[0].thumbnail, px: 100), cornerRadius: 0)
                    CachedAsyncImage(urlString: sizedThumb(pl.tracks[1].thumbnail, px: 100), cornerRadius: 0)
                }
                HStack(spacing: 0) {
                    CachedAsyncImage(urlString: sizedThumb(pl.tracks[2].thumbnail, px: 100), cornerRadius: 0)
                    CachedAsyncImage(urlString: sizedThumb(pl.tracks[3].thumbnail, px: 100), cornerRadius: 0)
                }
            }
            .frame(width: 52, height: 52)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        } else if let first = pl.tracks.first {
            CachedAsyncImage(urlString: sizedThumb(first.thumbnail, px: 140), cornerRadius: 8)
                .frame(width: 52, height: 52)
        } else {
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(p.cardFill)
                .frame(width: 52, height: 52)
                .overlay(Image(systemName: "music.note.list").foregroundColor(p.accentLight))
        }
    }
}

// MARK: - Settings View (Theme Switcher + Audio Quality + Playback + Storage + Version)

struct SettingsView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var nav: NavigationCoordinator

    @State private var cacheBytes: Int = 0
    @State private var confirmClearHistory = false
    @State private var confirmClearSearches = false
    @State private var updateStatus: String = "Vérification…"
    @State private var latestRemoteVersion: String? = nil
    @State private var latestRemoteBuild: String? = nil
    @State private var latestDownloadURL: String? = nil
    @State private var isCheckingUpdate = false
    @State private var updateAvailable = false

    private let sourceURLString = "https://raw.githubusercontent.com/2dekur/ZS/ios-app/source.json"

    private var appVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.0.2"
    }

    private var appBuild: String {
        (Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "2"
    }

    private var cacheFormatted: String {
        let mb = Double(cacheBytes) / (1024.0 * 1024.0)
        return String(format: "%.1f Mo", mb)
    }

    var body: some View {
        let p = theme.palette
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Réglages")
                    .font(.system(size: 31, weight: .heavy))
                    .foregroundColor(p.textPrimary)
                    .padding(.horizontal, 16)
                    .padding(.top, 10)

                    // 1. Apparence (Zsound Bleu vs Noir pur OLED)
                    settingsGroup(title: "Apparence", p: p) {
                        HStack(spacing: 12) {
                            themePreviewCard(.zsound, p: p)
                            themePreviewCard(.oled, p: p)
                        }
                        .padding(14)

                        Divider().background(p.edge)

                        Toggle(isOn: $theme.dynamicGlow) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Lueur dynamique")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Reflet subtil de la pochette dans le lecteur")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        Divider().background(p.edge)

                        Toggle(isOn: $theme.hapticsEnabled) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Retours haptiques")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Vibrations légères sur les contrôles")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                    }

                    // 2. Qualité audio (Spotify-style)
                    settingsGroup(title: "Qualité audio", p: p) {
                        qualitySelector(
                            title: "Streaming en Wi-Fi",
                            selection: $library.wifiQuality,
                            p: p
                        )

                        Divider().background(p.edge)

                        qualitySelector(
                            title: "Streaming sur données mobiles",
                            selection: $library.cellularQuality,
                            p: p
                        )

                        Divider().background(p.edge)

                        Toggle(isOn: $library.normalizeVolume) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Normaliser le volume")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Équilibre le niveau sonore entre chaque titre")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .onChange(of: library.normalizeVolume) { _ in
                            player.applyLoudnessNormalization()
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        Divider().background(p.edge)

                        // Live Stream Telemetry
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 6) {
                                Image(systemName: "waveform")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundColor(p.accentLight)
                                Text("Flux en cours")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundColor(p.textSecondary)
                                Spacer()
                                Text(player.networkLabel)
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundColor(p.accentLight)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(p.accent.opacity(0.20))
                                    .clipShape(Capsule())
                            }
                            if let meta = player.streamMeta {
                                Text(meta.summaryLine)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(p.accentLight)
                                HStack(spacing: 12) {
                                    Text("itag \(meta.itag)")
                                    if let db = meta.loudnessDb {
                                        Text(String(format: "Loudness %.1f dB", db))
                                    }
                                }
                                .font(.system(size: 12).monospacedDigit())
                                .foregroundColor(p.textMuted)
                            } else {
                                Text("Aucune lecture en cours")
                                    .font(.system(size: 13))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                    }

                    // 3. Algorithme ZS (porté de Zsound PC)
                    settingsGroup(title: "Algorithme ZS", p: p) {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Style de recommandations")
                                .font(.system(size: 15.5, weight: .semibold))
                                .foregroundColor(p.textPrimary)
                            ForEach(AlgoMode.allCases) { m in
                                let isOn = library.algoMode == m
                                Button {
                                    Haptics.selection()
                                    library.algoMode = m
                                } label: {
                                    HStack(spacing: 10) {
                                        Image(systemName: isOn ? "largecircle.fill.circle" : "circle")
                                            .font(.system(size: 16))
                                            .foregroundColor(isOn ? p.accentLight : p.textMuted)
                                        VStack(alignment: .leading, spacing: 1) {
                                            Text(m.title)
                                                .font(.system(size: 14.5, weight: isOn ? .bold : .medium))
                                                .foregroundColor(isOn ? p.textPrimary : p.textSecondary)
                                            Text(m.description)
                                                .font(.system(size: 11.5))
                                                .foregroundColor(p.textMuted)
                                        }
                                        Spacer()
                                    }
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 9)
                                    .background(isOn ? p.accent.opacity(0.18) : Color.white.opacity(0.03))
                                    .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
                                }
                                .buttonStyle(PressScaleStyle(scale: 0.98))
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        Divider().background(p.edge)

                        Toggle(isOn: $library.smartShuffle) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Smart Shuffle")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Intercale 1 découverte ZS tous les 4 titres en lecture aléatoire")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        if !library.skippedTracks.isEmpty {
                            Divider().background(p.edge)
                            Button {
                                library.resetSkips()
                                player.showToast("Préférences de skip réinitialisées")
                            } label: {
                                HStack {
                                    Text("Réinitialiser les skips appris (\(library.skippedTracks.count))")
                                        .font(.system(size: 14.5, weight: .medium))
                                        .foregroundColor(p.accentLight)
                                    Spacer()
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                            }
                        }

                        if !library.dislikedTrackIds.isEmpty {
                            Divider().background(p.edge)
                            Button {
                                library.clearDisliked()
                                player.showToast("Titres masqués réautorisés")
                            } label: {
                                HStack {
                                    Text("Réautoriser les titres masqués (\(library.dislikedTrackIds.count))")
                                        .font(.system(size: 14.5, weight: .medium))
                                        .foregroundColor(p.accentLight)
                                    Spacer()
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                            }
                        }

                        tasteAffinityBlock(p: p)
                    }

                    // 4. Lecture & Minuteur
                    settingsGroup(title: "Lecture", p: p) {
                        Toggle(isOn: $library.autoplay) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Lecture automatique")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Enchaîne avec une radio de titres proches en fin de file")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        Divider().background(p.edge)

                        Toggle(isOn: $library.preloadNext) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Préchargement intelligent")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(p.textPrimary)
                                Text("Prépare le titre suivant à 70 % pour zéro coupure écran verrouillé")
                                    .font(.system(size: 12.5))
                                    .foregroundColor(p.textMuted)
                            }
                        }
                        .tint(p.accent)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)

                        Divider().background(p.edge)

                        Button {
                            Haptics.light()
                            nav.activeSheet = .sleepTimer
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Minuteur de veille")
                                        .font(.system(size: 15.5, weight: .medium))
                                        .foregroundColor(p.textPrimary)
                                    Text(player.sleepAtEndOfTrack ? "Arrêt à la fin du titre" : (player.sleepRemainingText ?? "Désactivé"))
                                        .font(.system(size: 12.5))
                                        .foregroundColor(player.sleepTimerEnd != nil || player.sleepAtEndOfTrack ? p.accentLight : p.textMuted)
                                }
                                Spacer()
                                Image(systemName: "moon.zzz.fill")
                                    .foregroundColor(p.accentLight)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .contentShape(Rectangle())
                        }
                    }

                    // 4. Stockage & Données
                    settingsGroup(title: "Stockage & Données", p: p) {
                        Button {
                            Task {
                                await ImageLoader.shared.clear()
                                await YouTube.clearCache()
                                player.clearStreamCache()
                                cacheBytes = await ImageLoader.shared.diskUsageBytes()
                                player.showToast("Cache vidé")
                            }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Vider le cache (pochettes & flux)")
                                        .font(.system(size: 15.5, weight: .medium))
                                        .foregroundColor(p.textPrimary)
                                    Text("Espace utilisé : \(cacheFormatted)")
                                        .font(.system(size: 12.5))
                                        .foregroundColor(p.textMuted)
                                }
                                Spacer()
                                Image(systemName: "trash")
                                    .foregroundColor(p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .contentShape(Rectangle())
                        }

                        Divider().background(p.edge)

                        Button {
                            confirmClearHistory = true
                        } label: {
                            HStack {
                                Text("Effacer l'historique d'écoute")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(Color.red.opacity(0.9))
                                Spacer()
                                Image(systemName: "clock.arrow.circlepath")
                                    .foregroundColor(Color.red.opacity(0.8))
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .contentShape(Rectangle())
                        }

                        Divider().background(p.edge)

                        Button {
                            confirmClearSearches = true
                        } label: {
                            HStack {
                                Text("Effacer les recherches récentes")
                                    .font(.system(size: 15.5, weight: .medium))
                                    .foregroundColor(Color.red.opacity(0.9))
                                Spacer()
                                Image(systemName: "magnifyingglass")
                                    .foregroundColor(Color.red.opacity(0.8))
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .contentShape(Rectangle())
                        }
                    }

                    // 5. Mises à jour automatiques (SideStore / AltStore)
                    updatesGroup(p: p)

                    // 6. À propos & Version
                    settingsGroup(title: "À propos", p: p) {
                        HStack(spacing: 14) {
                            ZsoundLogoMark(size: 46)
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Zsound iOS")
                                    .font(.system(size: 17, weight: .bold))
                                    .foregroundColor(p.textPrimary)
                                Text("Version \(appVersion) (build \(appBuild)) · AltStore")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundColor(p.accentLight)
                                Text("Audio direct YouTube Music · Paroles LRCLIB")
                                    .font(.system(size: 12))
                                    .foregroundColor(p.textMuted)
                            }
                            Spacer()
                        }
                        .padding(16)

                        Divider().background(p.edge)

                        if let url = URL(string: "https://github.com/2dekur/ZS") {
                            Link(destination: url) {
                                HStack {
                                    Text("Code source sur GitHub")
                                        .font(.system(size: 15, weight: .medium))
                                        .foregroundColor(p.textPrimary)
                                    Spacer()
                                    Text("2dekur/ZS")
                                        .font(.system(size: 13))
                                        .foregroundColor(p.accentLight)
                                    Image(systemName: "arrow.up.right")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(p.textMuted)
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                            }
                        }
                    }
                }
                .padding(.bottom, player.current != nil ? 142 : 84)
            }
            .scrollIndicators(.hidden)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(ZSBackgroundView())
            .toolbar(.hidden, for: .navigationBar)
        .task {
            cacheBytes = await ImageLoader.shared.diskUsageBytes()
            await checkForUpdates()
        }
        .alert("Effacer l'historique d'écoute ?", isPresented: $confirmClearHistory) {
            Button("Annuler", role: .cancel) {}
            Button("Effacer", role: .destructive) {
                library.clearHistory()
                player.showToast("Historique effacé")
            }
        }
        .alert("Effacer les recherches récentes ?", isPresented: $confirmClearSearches) {
            Button("Annuler", role: .cancel) {}
            Button("Effacer", role: .destructive) {
                library.clearSearches()
                player.showToast("Recherches effacées")
            }
        }
    }

    private func settingsGroup<Content: View>(title: String, p: ZSPalette, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased())
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(p.textMuted)
                .padding(.horizontal, 20)
            VStack(spacing: 0) {
                content()
            }
            .background(p.cardFill)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(p.edge, lineWidth: 0.8))
            .padding(.horizontal, 16)
        }
    }

    private func themePreviewCard(_ candidate: AppTheme, p: ZSPalette) -> some View {
        let selected = theme.theme == candidate
        let previewPalette = ZSPalette.forTheme(candidate)
        return Button {
            Haptics.selection()
            withAnimation(.easeInOut(duration: 0.25)) {
                theme.theme = candidate
            }
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                ZStack(alignment: .topLeading) {
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(previewPalette.bg)
                        .frame(height: 62)
                        .overlay(
                            Group {
                                if !previewPalette.isOLED {
                                    RadialGradient(colors: [previewPalette.accent.opacity(0.35), .clear], center: .topLeading, startRadius: 2, endRadius: 70)
                                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                }
                            }
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .strokeBorder(selected ? p.accentLight : Color.white.opacity(0.12), lineWidth: selected ? 1.8 : 0.8)
                        )

                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Circle().fill(previewPalette.accent).frame(width: 10, height: 10)
                            RoundedRectangle(cornerRadius: 2).fill(previewPalette.textPrimary.opacity(0.8)).frame(width: 36, height: 5)
                            Spacer()
                            if selected {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 14))
                                    .foregroundColor(p.accentLight)
                            }
                        }
                        RoundedRectangle(cornerRadius: 4).fill(previewPalette.cardFillStrong).frame(height: 18)
                    }
                    .padding(10)
                }

                Text(candidate.title)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundColor(p.textPrimary)
                Text(candidate.subtitle)
                    .font(.system(size: 11.5))
                    .foregroundColor(p.textMuted)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(PressScaleStyle())
    }

    private func qualitySelector(title: String, selection: Binding<AudioQuality>, p: ZSPalette) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title)
                    .font(.system(size: 15.5, weight: .semibold))
                    .foregroundColor(p.textPrimary)
                Spacer()
                Text(selection.wrappedValue.title)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(p.accentLight)
            }

            VStack(spacing: 6) {
                ForEach(AudioQuality.allCases) { q in
                    let isOn = selection.wrappedValue == q
                    Button {
                        Haptics.selection()
                        selection.wrappedValue = q
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: q == .zs ? "sparkles" : (isOn ? "largecircle.fill.circle" : "circle"))
                                .font(.system(size: 16))
                                .foregroundColor(isOn ? p.accentLight : p.textMuted)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(q.title)
                                    .font(.system(size: 14.5, weight: isOn ? .bold : .medium))
                                    .foregroundColor(isOn ? p.textPrimary : p.textSecondary)
                                Text(q.spec)
                                    .font(.system(size: 11.5))
                                    .foregroundColor(p.textMuted)
                            }
                            Spacer()
                            if isOn {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundColor(p.accentLight)
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(isOn ? p.accent.opacity(0.18) : Color.white.opacity(0.03))
                        .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 11, style: .continuous)
                                .strokeBorder(isOn ? p.accentLight.opacity(0.45) : Color.clear, lineWidth: 1)
                        )
                    }
                    .buttonStyle(PressScaleStyle(scale: 0.98))
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    @ViewBuilder
    private func tasteAffinityBlock(p: ZSPalette) -> some View {
        let top = library.topArtistAffinities(limit: 4)
        if !top.isEmpty {
            Divider().background(p.edge)
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Ton profil d'affinités")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(p.textSecondary)
                    Spacer()
                    Text("\(library.playLog.count) écoutes")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundColor(p.textMuted)
                }
                ForEach(top) { stat in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(stat.name)
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(p.textPrimary)
                                .lineLimit(1)
                            Spacer()
                            Text("\(stat.scorePercent)%")
                                .font(.system(size: 12, weight: .bold).monospacedDigit())
                                .foregroundColor(p.accentLight)
                        }
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                Capsule().fill(Color.white.opacity(0.08))
                                Capsule()
                                    .fill(LinearGradient(colors: [p.accent, p.accentLight], startPoint: .leading, endPoint: .trailing))
                                    .frame(width: max(6, geo.size.width * CGFloat(stat.scorePercent) / 100.0))
                            }
                        }
                        .frame(height: 5)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
    }

    private func updatesGroup(p: ZSPalette) -> some View {
        settingsGroup(title: "Mises à jour AltStore", p: p) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    Image(systemName: updateAvailable ? "arrow.down.circle.fill" : "checkmark.seal.fill")
                        .font(.system(size: 20))
                        .foregroundColor(updateAvailable ? p.accentLight : .green)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(updateAvailable ? "Mise à jour v\(latestRemoteVersion ?? "") disponible !" : "Statut des mises à jour")
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundColor(p.textPrimary)
                        Text(updateStatus)
                            .font(.system(size: 12.5))
                            .foregroundColor(updateAvailable ? p.accentLight : p.textMuted)
                    }
                    Spacer()
                    Button {
                        Task { await checkForUpdates() }
                    } label: {
                        if isCheckingUpdate {
                            ProgressView().tint(p.accentLight)
                        } else {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundColor(p.accentLight)
                                .frame(width: 34, height: 34)
                                .background(p.accent.opacity(0.16))
                                .clipShape(Circle())
                        }
                    }
                    .disabled(isCheckingUpdate)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)

            Divider().background(p.edge)

            Button {
                openSourceURL(scheme: "altstore://source?url=")
            } label: {
                HStack {
                    Label("Ajouter la source dans AltStore", systemImage: "arrow.triangle.2.circlepath.circle.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(p.accentLight)
                    Spacer()
                    Image(systemName: "arrow.up.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(p.textMuted)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }

            Divider().background(p.edge)

            Button {
                if let url = URL(string: "altstore://") {
                    UIApplication.shared.open(url)
                }
            } label: {
                HStack {
                    Label("Ouvrir AltStore", systemImage: "square.and.arrow.down")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundColor(p.textPrimary)
                    Spacer()
                    Image(systemName: "arrow.up.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(p.textMuted)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }

            Divider().background(p.edge)

            Button {
                UIPasteboard.general.string = sourceURLString
                Haptics.light()
                player.showToast("Lien source.json copié")
            } label: {
                HStack {
                    Label("Copier le lien source.json", systemImage: "doc.on.doc")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundColor(p.textPrimary)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }

            if updateAvailable, let dl = latestDownloadURL, let url = URL(string: dl) {
                Divider().background(p.edge)
                Link(destination: url) {
                    HStack {
                        Label("Télécharger Zsound.ipa v\(latestRemoteVersion ?? "")", systemImage: "arrow.down.doc.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(.green)
                        Spacer()
                        Image(systemName: "arrow.up.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(p.textMuted)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
            }
        }
    }

    private func openSourceURL(scheme: String) {
        let encoded = sourceURLString.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? sourceURLString
        if let url = URL(string: scheme + encoded) {
            UIApplication.shared.open(url)
        }
    }

    private func checkForUpdates() async {
        guard let url = URL(string: sourceURLString) else { return }
        isCheckingUpdate = true
        defer { isCheckingUpdate = false }
        do {
            var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
            req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
            let (data, _) = try await URLSession.shared.data(for: req)
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let apps = json["apps"] as? [[String: Any]],
                  let firstApp = apps.first,
                  let versions = firstApp["versions"] as? [[String: Any]],
                  let latest = versions.first,
                  let remoteVer = latest["version"] as? String
            else {
                updateStatus = "Format source.json invalide"
                return
            }
            let remoteBuild = latest["buildVersion"] as? String
            latestRemoteVersion = remoteVer
            latestRemoteBuild = remoteBuild
            latestDownloadURL = latest["downloadURL"] as? String

            let newer = isVersion(remoteVer, remoteBuild: remoteBuild, newerThan: appVersion, localBuild: appBuild)
            updateAvailable = newer
            if newer {
                updateStatus = "Ouvre AltStore pour installer la v\(remoteVer) (actuelle : v\(appVersion))"
            } else {
                updateStatus = "À jour · v\(appVersion) (build \(appBuild))"
            }
        } catch {
            updateStatus = "Impossible de vérifier (hors ligne ?)"
        }
    }

    private func isVersion(_ rVer: String, remoteBuild rBuild: String?, newerThan lVer: String, localBuild lBuild: String) -> Bool {
        let rParts = rVer.split(separator: ".").compactMap { Int($0) }
        let lParts = lVer.split(separator: ".").compactMap { Int($0) }
        let count = max(rParts.count, lParts.count)
        for i in 0..<count {
            let rv = i < rParts.count ? rParts[i] : 0
            let lv = i < lParts.count ? lParts[i] : 0
            if rv != lv { return rv > lv }
        }
        if let rb = Int(rBuild ?? ""), let lb = Int(lBuild) {
            return rb > lb
        }
        return false
    }
}
