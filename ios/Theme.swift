// Zsound iOS: visual design system (Zsound Bleu & Noir pur OLED), Liquid Glass surfaces, image cache, haptics.
import SwiftUI
import UIKit

struct ZSPalette {
    let theme: AppTheme
    let bg: Color
    let surface: Color
    let cardFill: Color
    let cardFillStrong: Color
    let accent: Color
    let accentLight: Color
    let violet: Color
    let textPrimary: Color
    let textSecondary: Color
    let textMuted: Color
    let edge: Color
    let glassTint: Color
    let glowTopLeft: Color
    let glowTopRight: Color

    var isOLED: Bool { theme == .oled }

    static func forTheme(_ theme: AppTheme) -> ZSPalette {
        switch theme {
        case .zsound:
            return ZSPalette(
                theme: .zsound,
                bg: Color(red: 0.024, green: 0.043, blue: 0.098),          // #060B19
                surface: Color(red: 0.051, green: 0.078, blue: 0.149),     // #0D1426
                cardFill: Color.white.opacity(0.065),
                cardFillStrong: Color.white.opacity(0.11),
                accent: Color(red: 0.165, green: 0.357, blue: 0.941),      // #2A5BF0
                accentLight: Color(red: 0.561, green: 0.690, blue: 1.000), // #8FB0FF
                violet: Color(red: 0.478, green: 0.361, blue: 1.000),      // #7A5CFF
                textPrimary: Color(red: 0.957, green: 0.965, blue: 0.984), // #F4F6FB
                textSecondary: Color(red: 0.843, green: 0.871, blue: 0.925),
                textMuted: Color(red: 0.502, green: 0.537, blue: 0.627),   // #8089A0
                edge: Color.white.opacity(0.08),
                glassTint: Color(red: 0.055, green: 0.086, blue: 0.180).opacity(0.58),
                glowTopLeft: Color(red: 0.165, green: 0.357, blue: 0.941).opacity(0.22),
                glowTopRight: Color(red: 0.478, green: 0.361, blue: 1.000).opacity(0.12)
            )
        case .oled:
            return ZSPalette(
                theme: .oled,
                bg: .black,                                                // #000000 pure pixels off
                surface: Color(white: 0.04),                               // #0A0A0A
                cardFill: Color.white.opacity(0.065),
                cardFillStrong: Color.white.opacity(0.11),
                accent: Color(red: 0.165, green: 0.357, blue: 0.941),      // #2A5BF0
                accentLight: Color(red: 0.561, green: 0.690, blue: 1.000), // #8FB0FF
                violet: Color(red: 0.478, green: 0.361, blue: 1.000),
                textPrimary: .white,
                textSecondary: Color(red: 0.886, green: 0.902, blue: 0.941),
                textMuted: Color(red: 0.541, green: 0.565, blue: 0.620),
                edge: Color.white.opacity(0.10),
                glassTint: Color.black.opacity(0.66),
                glowTopLeft: .clear,
                glowTopRight: .clear
            )
        }
    }
}

@MainActor
final class ThemeManager: ObservableObject {
    @Published var theme: AppTheme {
        didSet { UserDefaults.standard.set(theme.rawValue, forKey: "zs.theme") }
    }
    @Published var dynamicGlow: Bool {
        didSet { UserDefaults.standard.set(dynamicGlow, forKey: "zs.dynamicGlow") }
    }
    @Published var hapticsEnabled: Bool {
        didSet { UserDefaults.standard.set(hapticsEnabled, forKey: "zs.haptics") }
    }

    var palette: ZSPalette { ZSPalette.forTheme(theme) }

    init() {
        let raw = UserDefaults.standard.string(forKey: "zs.theme") ?? AppTheme.zsound.rawValue
        self.theme = AppTheme(rawValue: raw) ?? .zsound
        self.dynamicGlow = UserDefaults.standard.object(forKey: "zs.dynamicGlow") as? Bool ?? true
        self.hapticsEnabled = UserDefaults.standard.object(forKey: "zs.haptics") as? Bool ?? true
    }
}

// MARK: - Haptics

enum Haptics {
    private static var enabled: Bool {
        UserDefaults.standard.object(forKey: "zs.haptics") as? Bool ?? true
    }

    @MainActor private static let lightGen: UIImpactFeedbackGenerator = {
        let g = UIImpactFeedbackGenerator(style: .light)
        g.prepare()
        return g
    }()
    @MainActor private static let mediumGen: UIImpactFeedbackGenerator = {
        let g = UIImpactFeedbackGenerator(style: .medium)
        g.prepare()
        return g
    }()
    @MainActor private static let selectionGen: UISelectionFeedbackGenerator = {
        let g = UISelectionFeedbackGenerator()
        g.prepare()
        return g
    }()
    @MainActor private static let notifGen: UINotificationFeedbackGenerator = {
        let g = UINotificationFeedbackGenerator()
        g.prepare()
        return g
    }()

    @MainActor static func light() {
        guard enabled else { return }
        lightGen.impactOccurred()
        lightGen.prepare()
    }

    @MainActor static func medium() {
        guard enabled else { return }
        mediumGen.impactOccurred()
        mediumGen.prepare()
    }

    @MainActor static func selection() {
        guard enabled else { return }
        selectionGen.selectionChanged()
        selectionGen.prepare()
    }

    @MainActor static func success() {
        guard enabled else { return }
        notifGen.notificationOccurred(.success)
        notifGen.prepare()
    }
}

// MARK: - Colors

extension Color {
    init(hex: String) {
        let clean = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: clean).scanHexInt64(&int)
        let r, g, b: UInt64
        switch clean.count {
        case 6:
            (r, g, b) = ((int >> 16) & 0xff, (int >> 8) & 0xff, int & 0xff)
        default:
            (r, g, b) = (42, 91, 240)
        }
        self.init(red: Double(r) / 255.0, green: Double(g) / 255.0, blue: Double(b) / 255.0)
    }
}

// MARK: - Background & Liquid Glass

struct ZSBackgroundView: View {
    @EnvironmentObject private var theme: ThemeManager

    var body: some View {
        let p = theme.palette
        ZStack {
            p.bg
            if !p.isOLED {
                RadialGradient(
                    colors: [p.glowTopLeft, .clear],
                    center: .topLeading,
                    startRadius: 10,
                    endRadius: 380
                )
                RadialGradient(
                    colors: [p.glowTopRight, .clear],
                    center: .topTrailing,
                    startRadius: 10,
                    endRadius: 320
                )
            }
        }
        .drawingGroup()
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}

struct LiquidGlassSurface: View {
    @EnvironmentObject private var theme: ThemeManager
    var cornerRadius: CGFloat = 28
    var isElevated: Bool = true

    var body: some View {
        let p = theme.palette
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        shape
            .fill(.ultraThinMaterial)
            .overlay(shape.fill(p.glassTint))
            .overlay(
                shape.strokeBorder(
                    LinearGradient(
                        colors: [
                            Color.white.opacity(p.isOLED ? 0.24 : 0.30),
                            Color.white.opacity(0.06),
                            p.accentLight.opacity(p.isOLED ? 0.08 : 0.16),
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    ),
                    lineWidth: 0.85
                )
            )
            .shadow(
                color: Color.black.opacity(isElevated ? (p.isOLED ? 0.65 : 0.45) : 0),
                radius: isElevated ? 18 : 0,
                x: 0,
                y: isElevated ? 10 : 0
            )
    }
}

struct PressScaleStyle: ButtonStyle {
    var scale: CGFloat = 0.96
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1.0)
            .opacity(configuration.isPressed ? 0.86 : 1.0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

// MARK: - Brand Logo & Animated Equalizer

struct ZLogoGlyph: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let sx = rect.width / 520.0
        let sy = rect.height / 520.0
        let pt = { (x: CGFloat, y: CGFloat) in CGPoint(x: rect.minX + (x - 252) * sx, y: rect.minY + (y - 252) * sy) }
        path.move(to: pt(318, 318))
        path.addLine(to: pt(706, 318))
        path.addLine(to: pt(318, 706))
        path.addLine(to: pt(706, 706))
        return path
    }
}

struct ZsoundLogoMark: View {
    var size: CGFloat = 32

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [
                            Color(red: 0.24, green: 0.48, blue: 1.0),
                            Color(red: 0.14, green: 0.32, blue: 0.88),
                            Color(red: 0.08, green: 0.18, blue: 0.56),
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .overlay(
                    RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.24), lineWidth: 0.7)
                )
            ZLogoGlyph()
                .stroke(.white, style: StrokeStyle(lineWidth: size * 0.16, lineCap: .round, lineJoin: .round))
                .frame(width: size * 0.54, height: size * 0.54)
        }
        .frame(width: size, height: size)
        .shadow(color: Color(red: 0.165, green: 0.357, blue: 0.941).opacity(0.35), radius: 8, y: 3)
    }
}

struct AnimatedEqualizer: View {
    let isPlaying: Bool
    @EnvironmentObject private var theme: ThemeManager
    @State private var phase = false

    var body: some View {
        HStack(alignment: .bottom, spacing: 2.5) {
            bar(min: 0.25, max: 0.95, delay: 0.0)
            bar(min: 0.35, max: 1.0, delay: 0.18)
            bar(min: 0.20, max: 0.80, delay: 0.34)
        }
        .frame(width: 14, height: 14, alignment: .bottom)
        .onAppear { phase = isPlaying }
        .onChange(of: isPlaying) { playing in
            phase = playing
        }
    }

    private func bar(min: CGFloat, max: CGFloat, delay: Double) -> some View {
        let h = isPlaying ? (phase ? max : min) : 0.35
        return Capsule()
            .fill(theme.palette.accentLight)
            .frame(width: 3, height: 14 * h)
            .animation(
                isPlaying
                    ? .easeInOut(duration: 0.48).repeatForever(autoreverses: true).delay(delay)
                    : .easeOut(duration: 0.2),
                value: phase
            )
    }
}

// MARK: - Image Cache & CachedAsyncImage

actor ImageLoader {
    static let shared = ImageLoader()
    nonisolated static let memoryCache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.countLimit = 450
        c.totalCostLimit = 90 * 1024 * 1024
        return c
    }()

    private let session: URLSession
    private var inFlight: [String: Task<UIImage?, Never>] = [:]

    init() {
        let cache = URLCache(memoryCapacity: 24 * 1024 * 1024, diskCapacity: 150 * 1024 * 1024, diskPath: "zs_img_cache")
        let cfg = URLSessionConfiguration.default
        cfg.urlCache = cache
        cfg.requestCachePolicy = .returnCacheDataElseLoad
        self.session = URLSession(configuration: cfg)
    }

    nonisolated static func cachedSync(_ url: String) -> UIImage? {
        guard !url.isEmpty else { return nil }
        return memoryCache.object(forKey: url as NSString)
    }

    func cached(_ url: String) -> UIImage? {
        Self.cachedSync(url)
    }

    func load(_ urlString: String) async -> UIImage? {
        guard !urlString.isEmpty, let url = URL(string: urlString) else { return nil }
        if let hit = Self.memoryCache.object(forKey: urlString as NSString) { return hit }
        if let running = inFlight[urlString] { return await running.value }

        let session = self.session
        let task = Task<UIImage?, Never> {
            var req = URLRequest(url: url)
            req.cachePolicy = .returnCacheDataElseLoad
            guard let (data, _) = try? await session.data(for: req),
                  let raw = UIImage(data: data)
            else { return nil }
            let decoded = raw.preparingForDisplay() ?? raw
            Self.memoryCache.setObject(decoded, forKey: urlString as NSString, cost: data.count)
            return decoded
        }
        inFlight[urlString] = task
        let img = await task.value
        inFlight.removeValue(forKey: urlString)
        return img
    }

    func clear() {
        Self.memoryCache.removeAllObjects()
        session.configuration.urlCache?.removeAllCachedResponses()
    }

    func diskUsageBytes() -> Int {
        session.configuration.urlCache?.currentDiskUsage ?? 0
    }
}

struct CachedAsyncImage: View {
    let urlString: String
    var cornerRadius: CGFloat = 8
    var isCircle: Bool = false

    @EnvironmentObject private var theme: ThemeManager
    @State private var image: UIImage?
    @State private var loadedURL: String = ""

    var body: some View {
        let resolved = (loadedURL == urlString ? image : nil) ?? ImageLoader.cachedSync(urlString)
        Color.clear
            .overlay(
                ZStack {
                    theme.palette.cardFill
                    if let resolved {
                        Image(uiImage: resolved)
                            .resizable()
                            .scaledToFill()
                    } else {
                        Image(systemName: isCircle ? "person.fill" : "music.note")
                            .font(.system(size: 18, weight: .medium))
                            .foregroundColor(theme.palette.textMuted.opacity(0.6))
                    }
                }
            )
            .clipped()
            .clipShape(RoundedRectangle(cornerRadius: isCircle ? 9999 : cornerRadius, style: .continuous))
            .task(id: urlString) {
                if let hit = ImageLoader.cachedSync(urlString) {
                    image = hit
                    loadedURL = urlString
                    return
                }
                image = nil
                loadedURL = ""
                let loaded = await ImageLoader.shared.load(urlString)
                if !Task.isCancelled {
                    image = loaded
                    loadedURL = urlString
                }
            }
    }
}
