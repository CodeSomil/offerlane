import SwiftUI

/// Brand copy. The only place the tagline and descriptions are written (scripts/check_brand.sh enforces it).
enum Brand {
    static let tagline = "Your lane to what's next."
    /// Store, website and social cards.
    static let shortDescription = "Offerlane is your private career companion. Find the right roles, close skill gaps, tailor your applications, prepare for interviews and negotiate offers. You stay in control, and nothing is sent without your approval."
    /// README and website top.
    static let longDescription = "Offerlane helps you grow your career, not just land the next job. It reads your résumé and goals, finds roles worth your time, shows which skills stand between you and the ones you want, and tailors each application without inventing anything. It prepares you for interviews, tracks every reply, and helps you compare and negotiate offers. Your data stays yours, and Offerlane never submits anything until you do."
}

/// The mark (`Branding/offerlane-mark-{dark,light}.svg`): two round-capped lanes sweeping up into the offer dot. Drawn, not an
/// image, so it is crisp at any size; light and dark use the SVGs' own colours.
enum OfferlaneMark {
    // The SVG's 1024 viewBox, in its path coordinates (the group's translate folded in), cropped to the mark with clear space.
    private static let box = CGRect(x: 255, y: 271.5, width: 524, height: 524)

    /// The mark's pieces fitted into `rect`: the two lanes, their stroke widths, the dot, and the point mapping (for gradients).
    struct Fit {
        let main: Path, second: Path, mainWidth: CGFloat, secondWidth: CGFloat, dot: CGRect
        let p: (CGFloat, CGFloat) -> CGPoint
    }
    static func fit(_ rect: CGRect) -> Fit {
        let s = min(rect.width, rect.height) / box.width
        let o = CGPoint(x: rect.midX - box.width * s / 2, y: rect.midY - box.height * s / 2)
        let p = { (x: CGFloat, y: CGFloat) in CGPoint(x: o.x + (x - box.minX) * s, y: o.y + (y - box.minY) * s) }
        func lane(_ a: CGPoint, _ c1: CGPoint, _ c2: CGPoint, _ b: CGPoint) -> Path {
            var l = Path(); l.move(to: a); l.addCurve(to: b, control1: c1, control2: c2); return l
        }
        let c = p(716, 356), r = 46 * s
        return Fit(main: lane(p(300, 700), p(300, 520), p(420, 420), p(640, 372)), second: lane(p(380, 740), p(380, 600), p(470, 520), p(640, 470)),
                   mainWidth: 56 * s, secondWidth: 34 * s, dot: CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2), p: p)
    }

    /// Draws the mark into `rect`. `progress` 0…1 grows the lanes from their start and pops the dot in at the end (launch animation).
    static func draw(_ g: inout GraphicsContext, in rect: CGRect, dark: Bool, progress: Double = 1) {
        let f = fit(rect), p = f.p
        let t = min(max(progress, 0), 1)
        let main = f.main, second = f.second
        let mg1 = Gradient(stops: dark
            ? [.init(color: Color(hex: 0x818CF8), location: 0), .init(color: Color(hex: 0xC7D2FE), location: 0.55), .init(color: Color(hex: 0x6EE7B7), location: 1)]
            : [.init(color: Color(hex: 0x4338CA), location: 0), .init(color: Color(hex: 0x6366F1), location: 0.55), .init(color: Color(hex: 0x10B981), location: 1)])
        let mg2 = Gradient(colors: [Color(hex: 0x4F46E5), Color(hex: dark ? 0x34D399 : 0x10B981)])
        if t > 0 {
            g.stroke(main.trimmedPath(from: 0, to: t), with: .linearGradient(mg1, startPoint: p(290, 720), endPoint: p(730, 340)),
                     style: StrokeStyle(lineWidth: f.mainWidth, lineCap: .round))
            var g2 = g; g2.opacity = 0.95
            g2.stroke(second.trimmedPath(from: 0, to: min(1, t * 1.1)), with: .linearGradient(mg2, startPoint: p(370, 750), endPoint: p(650, 460)),
                      style: StrokeStyle(lineWidth: f.secondWidth, lineCap: .round))
        }
        let dot = max(0, (t - 0.8) / 0.2)
        if dot > 0 {
            let d = f.dot.insetBy(dx: f.dot.width * (1 - dot) / 2, dy: f.dot.height * (1 - dot) / 2)
            g.fill(Path(ellipseIn: d), with: .color(Color(hex: dark ? 0x6EE7B7 : 0x10B981)))
        }
    }

    #if os(macOS)
    /// A one-colour template of the mark for the menu bar (macOS tints it for light, dark and highlighted).
    static func template(size: CGFloat = 18) -> NSImage {
        let image = NSImage(size: NSSize(width: size, height: size), flipped: true) { rect in
            guard let cg = NSGraphicsContext.current?.cgContext else { return false }
            // The mark fills more of a menu bar slot than its clear-space box would give it.
            let f = fit(rect.insetBy(dx: -size * 0.1, dy: -size * 0.1))
            cg.setLineCap(.round)
            cg.setStrokeColor(.black); cg.setFillColor(.black)
            cg.addPath(f.main.cgPath); cg.setLineWidth(f.mainWidth); cg.strokePath()
            cg.addPath(f.second.cgPath); cg.setLineWidth(f.secondWidth); cg.strokePath()
            cg.fillEllipse(in: f.dot)
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Offerlane"
        return image
    }
    #endif
}

/// The mark alone, square.
struct LogoMark: View {
    var size: CGFloat = 28
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Canvas { g, sz in OfferlaneMark.draw(&g, in: CGRect(origin: .zero, size: sz), dark: scheme == .dark) }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// The mark plus lowercase "offerlane" (+ optional tagline), matching `Branding/offerlane-wordmark-*.svg`.
struct Wordmark: View {
    var size: CGFloat = 28
    var tagline = false
    var body: some View {
        HStack(spacing: size * 0.3) {
            LogoMark(size: size * 1.2)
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

/// The lane motif: the mark drawing itself, its two lanes sweeping up into the offer dot, once when it appears.
/// Drawn complete straight away when Reduce Motion is on (or `animated` is false).
struct LaneMotif: View {
    var animated = true
    static let duration = 0.6
    @Environment(\.colorScheme) private var scheme
    @State private var start = Date()
    @State private var done = false
    var body: some View {
        Group {
            if !animated || DS.Motion.reduced || done {
                mark(progress: 1)
            } else {
                TimelineView(.animation(minimumInterval: 1 / 60)) { ctx in mark(progress: ctx.date.timeIntervalSince(start) / Self.duration) }
            }
        }
        .task {  // once: the timeline stops when the lanes reach the dot
            start = Date()
            try? await Task.sleep(nanoseconds: UInt64(Self.duration * 1_000_000_000))
            done = true
        }
        .accessibilityHidden(true)
    }

    private func mark(progress: Double) -> some View {
        // Ease out: the lanes slow as they reach the offer.
        let t = 1 - pow(1 - min(max(progress, 0), 1), 3)
        return Canvas { g, sz in OfferlaneMark.draw(&g, in: CGRect(origin: .zero, size: sz), dark: scheme == .dark, progress: t) }
    }
}

/// Branded launch overlay: the lanes sweep up into the dot, then the name and tagline; fades out on its own and never blocks input.
struct SplashView: View {
    @State private var shown = true
    @State private var appeared = false
    var body: some View {
        ZStack {
            if shown {
                ZStack {
                    DS.Palette.canvas
                    VStack(spacing: DS.Space.l) {
                        LaneMotif().frame(width: 132, height: 132)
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
            try? await Task.sleep(nanoseconds: DS.Motion.reduced ? 0 : 350_000_000)
            withAnimation(DS.Motion.pick(DS.Motion.gentle)) { appeared = true }
            try? await Task.sleep(nanoseconds: 700_000_000)
            withAnimation(DS.Motion.pick(.easeOut(duration: 0.25))) { shown = false }
        }
    }
}
