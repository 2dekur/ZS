// Zsound iOS: application entry point, 4 persistent NavigationStacks, floating Liquid Glass chrome & toast banner.
import SwiftUI

struct RootView: View {
    @EnvironmentObject private var theme: ThemeManager
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var player: PlayerEngine
    @EnvironmentObject private var nav: NavigationCoordinator

    var body: some View {
        ZStack(alignment: .bottom) {
            // 4 persistent tab stacks so scroll position and sub-pages stay alive across tab switches.
            ZStack {
                tabStack(path: $nav.homePath, tab: .home) { HomeView() }
                tabStack(path: $nav.searchPath, tab: .search) { SearchView() }
                tabStack(path: $nav.libraryPath, tab: .library) { LibraryView() }
                tabStack(path: $nav.settingsPath, tab: .settings) { SettingsView() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            // Bottom gradient scrim so scrolling content dissolves gently behind the floating dock
            LinearGradient(
                colors: [.clear, theme.palette.bg.opacity(0.75), theme.palette.bg],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: player.current != nil ? 158 : 96)
            .ignoresSafeArea(edges: .bottom)
            .allowsHitTesting(false)

            // Floating Mini Player + Instagram-style Liquid Glass Tab Bar
            VStack(spacing: 8) {
                if let toast = player.toastMessage {
                    ToastBanner(text: toast)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if let cur = player.current {
                    MiniPlayerBar(track: cur)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                FloatingLiquidTabBar()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 2)
            .animation(.spring(response: 0.36, dampingFraction: 0.82), value: player.current != nil)
            .animation(.spring(response: 0.30, dampingFraction: 0.82), value: player.toastMessage)
        }
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .fullScreenCover(isPresented: $nav.fullPlayerPresented) {
            FullPlayerView()
                .environmentObject(theme)
                .environmentObject(library)
                .environmentObject(player)
                .environmentObject(player.clock)
                .environmentObject(nav)
        }
        .sheet(item: Binding(
            get: { nav.fullPlayerPresented ? nil : nav.activeSheet },
            set: { if !nav.fullPlayerPresented { nav.activeSheet = $0 } }
        )) { sheet in
            SheetPresenter(sheet: sheet)
                .environmentObject(theme)
                .environmentObject(library)
                .environmentObject(player)
                .environmentObject(player.clock)
                .environmentObject(nav)
        }
    }

    private func tabStack<Content: View>(
        path: Binding<NavigationPath>,
        tab: AppTab,
        @ViewBuilder root: () -> Content
    ) -> some View {
        let isActive = nav.tab == tab
        return NavigationStack(path: path) {
            root()
                .navigationDestination(for: NavigationRoute.self) { route in
                    routeDestination(route)
                }
        }
        .opacity(isActive ? 1 : 0)
        .allowsHitTesting(isActive)
        .accessibilityHidden(!isActive)
        .zIndex(isActive ? 1 : 0)
    }

    @ViewBuilder
    private func routeDestination(_ route: NavigationRoute) -> some View {
        switch route {
        case .collection(let col):
            CollectionDetailView(item: col)
        case .artist(let id, let name):
            ArtistDetailView(id: id, name: name)
        case .mood(let mood):
            MoodDetailView(mood: mood)
        case .localPlaylist(let id):
            LocalCollectionView(mode: .playlist(id: id))
        case .liked:
            LocalCollectionView(mode: .liked)
        case .recents:
            LocalCollectionView(mode: .recents)
        case .onRepeat:
            LocalCollectionView(mode: .onRepeat)
        case .momentMix:
            LocalCollectionView(mode: .momentMix)
        case .forgotten:
            LocalCollectionView(mode: .forgotten)
        case .discoverWeekly:
            LocalCollectionView(mode: .discoverWeekly)
        case .zsMix(let mix):
            LocalCollectionView(mode: .zsMix(mix))
        }
    }
}

private struct ToastBanner: View {
    let text: String
    @EnvironmentObject private var theme: ThemeManager

    var body: some View {
        Text(text)
            .font(.system(size: 13.5, weight: .semibold))
            .foregroundColor(theme.palette.textPrimary)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(LiquidGlassSurface(cornerRadius: 14, isElevated: true))
    }
}

@main
struct ZsoundApp: App {
    @StateObject private var theme: ThemeManager
    @StateObject private var library: LibraryStore
    @StateObject private var player: PlayerEngine
    @StateObject private var nav: NavigationCoordinator

    init() {
        let tm = ThemeManager()
        let lib = LibraryStore()
        let eng = PlayerEngine(library: lib)
        let coord = NavigationCoordinator()
        _theme = StateObject(wrappedValue: tm)
        _library = StateObject(wrappedValue: lib)
        _player = StateObject(wrappedValue: eng)
        _nav = StateObject(wrappedValue: coord)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(theme)
                .environmentObject(library)
                .environmentObject(player)
                .environmentObject(player.clock)
                .environmentObject(nav)
                .tint(theme.palette.accentLight)
                .preferredColorScheme(.dark)
        }
    }
}
