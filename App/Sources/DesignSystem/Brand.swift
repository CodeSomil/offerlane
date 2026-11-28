import OfferlaneCore
import SwiftUI

/// Brand copy. The only place the tagline and descriptions are written (scripts/check_brand.sh enforces it).
enum Brand {
    static let tagline = "Your lane to what's next."
    /// Store, website and social cards.
    static let shortDescription = "Offerlane is your private career companion. Find the right roles, close skill gaps, tailor your applications, prepare for interviews and negotiate offers. You stay in control, and nothing is sent without your approval."
    /// README and website top.
    static let longDescription = "Offerlane helps you grow your career, not just land the next job. It reads your résumé and goals, finds roles worth your time, shows which skills stand between you and the ones you want, and tailors each application without inventing anything. It prepares you for interviews, tracks every reply, and helps you compare and negotiate offers. Your data stays yours, and Offerlane never submits anything until you do."
}

/// Draws Orbit (`Branding/offerlane-mark-{dark,light}.svg`): one round-capped ring that opens toward the upper right and the
/// offer dot in the opening. Geometry lives in OfferlaneCore `OrbitMark` (tested there); this adds the colours.
enum OfferlaneMark {
    private static func gradient(_ hex: [UInt32], _ stops: [CGFloat]) -> Gradient {
        Gradient(stops: zip(hex, stops).map { .init(color: Color(hex: $0), location: $1) })
    }

    /// Draws the mark into `rect`. `ring` 0…1 draws the ring from its start; `dot` 0…1 fades the dot in and settles it into the opening.
    static func draw(_ g: inout GraphicsContext, in rect: CGRect, dark: Bool, ring: Double = 1, dot: Double = 1) {
        let f = OrbitMark.fit(rect)
        if ring > 0 {
            g.stroke(Path(f.ring(progress: ring)),
                     with: .linearGradient(gradient(OrbitMark.ringColors(dark: dark), OrbitMark.ringStops),
                                           startPoint: f.point(OrbitMark.ringGradient.from), endPoint: f.point(OrbitMark.ringGradient.to)),
                     style: StrokeStyle(lineWidth: f.lineWidth, lineCap: .round))
        }
        let d = min(max(dot, 0), 1)
        guard d > 0 else { return }
        // Settles from slightly further out along the gap and slightly larger.
        let r = f.dot, out = (1 - d) * r.width * 0.6, grow = 1 + (1 - d) * 0.25
        let c = CGPoint(x: r.midX + out, y: r.midY - out)
        var gd = g; gd.opacity = d
        gd.fill(Path(ellipseIn: CGRect(x: c.x - r.width * grow / 2, y: c.y - r.height * grow / 2, width: r.width * grow, height: r.height * grow)),
                with: .linearGradient(gradient(OrbitMark.dotColors(dark: dark), [0, 1]),
                                      startPoint: f.point(OrbitMark.dotGradient.from), endPoint: f.point(OrbitMark.dotGradient.to)))
    }

    #if os(macOS)
    /// One-colour template of the ring and dot for the menu bar (macOS tints it for light, dark and highlighted).
    static func template(size: CGFloat = 18) -> NSImage {
        let image = NSImage(size: NSSize(width: size, height: size), flipped: true) { rect in
            guard let cg = NSGraphicsContext.current?.cgContext else { return false }
            OrbitMark.drawSolid(in: cg, rect: rect, color: .black)
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Offerlane"
        return image
    }
    #endif
}

/// The Orbit mark alone, square.
struct LogoMark: View {
    var size: CGFloat = 28
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Canvas { g, sz in OfferlaneMark.draw(&g, in: CGRect(origin: .zero, size: sz), dark: scheme == .dark) }
            .frame(width: size, height: size)
            .accessibilityElement()
            .accessibilityLabel("Offerlane")
            .accessibilityAddTraits(.isImage)
    }
}

/// The mark plus lowercase "offerlane" (+ optional tagline), matching `Branding/offerlane-wordmark-*.svg`.
struct Wordmark: View {
    var size: CGFloat = 28
    var tagline = false
    var body: some View {
        HStack(spacing: size * 0.25) {
            LogoMark(size: size * 1.3)
            VStack(alignment: .leading, spacing: 0) {
                Text("offerlane").font(.system(size: size * 0.8, weight: .medium)).tracking(-size * 0.8 * 0.02)
                if tagline { Text(Brand.tagline).font(.callout.weight(.medium)).foregroundStyle(DS.Palette.textSecondary) }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Offerlane. \(Brand.tagline)")
        .accessibilityAddTraits(.isHeader)
    }
}

/// Orbit drawing itself, once when it appears: the ring traces round (0.9 s, ease-out), then the dot fades and settles into
/// the opening. The finished mark straight away when Reduce Motion is on (or `animated` is false).
struct OrbitMotif: View {
    var animated = true
    static let ringTime = 0.9, dotTime = 0.3
    @Environment(\.colorScheme) private var scheme
    @State private var start = Date()
    @State private var done = false
    var body: some View {
        Group {
            if !animated || DS.Motion.reduced || done {
                mark(ring: 1, dot: 1)
            } else {
                TimelineView(.animation(minimumInterval: 1 / 60)) { ctx in
                    let t = ctx.date.timeIntervalSince(start)
                    mark(ring: Self.easeOut(t / Self.ringTime), dot: Self.easeOut((t - Self.ringTime) / Self.dotTime))
                }
            }
        }
        .task {  // once: the timeline stops when the dot has settled
            start = Date()
            try? await Task.sleep(nanoseconds: UInt64((Self.ringTime + Self.dotTime) * 1_000_000_000))
            done = true
        }
        .accessibilityHidden(true)
    }

    private static func easeOut(_ x: Double) -> Double { 1 - pow(1 - min(max(x, 0), 1), 3) }
    private func mark(ring: Double, dot: Double) -> some View {
        Canvas { g, sz in OfferlaneMark.draw(&g, in: CGRect(origin: .zero, size: sz), dark: scheme == .dark, ring: ring, dot: dot) }
    }
}

/// Branded launch overlay: Orbit draws itself, then the name and tagline; fades out on its own and never blocks input.
struct SplashView: View {
    @State private var shown = true
    @State private var appeared = false
    var body: some View {
        ZStack {
            if shown {
                ZStack {
                    DS.Palette.canvas
                    VStack(spacing: DS.Space.l) {
                        OrbitMotif().frame(width: 140, height: 140)
                        VStack(spacing: DS.Space.xs) {
                            Text("offerlane").font(.system(size: 34, weight: .medium)).tracking(-34 * 0.02)
                            Text(Brand.tagline).font(.callout.weight(.medium)).foregroundStyle(DS.Palette.textSecondary)
                        }
                        .opacity(appeared ? 1 : 0)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("Offerlane. \(Brand.tagline)")
                    }
                }
                .transition(.opacity)
                .accessibilityIdentifier("splash")
            }
        }
        .allowsHitTesting(false)
        .task {
            let reduced = DS.Motion.reduced
            try? await Task.sleep(nanoseconds: reduced ? 0 : 600_000_000)
            withAnimation(DS.Motion.pick(DS.Motion.gentle)) { appeared = true }
            try? await Task.sleep(nanoseconds: reduced ? 700_000_000 : 900_000_000)  // the dot settles at 1.2 s
            if TestHooks.env["OFFERLANE_SPLASH"] == "hold" { return }  // README screenshot of the finished splash (Debug only)
            withAnimation(DS.Motion.pick(.easeOut(duration: 0.25))) { shown = false }
        }
    }
}
