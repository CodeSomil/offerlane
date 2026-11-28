import CoreGraphics
import Foundation

/// The Orbit mark's geometry (`Branding/offerlane-mark-*.svg`, 1024 canvas): a ring centred at (512, 512), radius 200, stroke 112,
/// round caps, drawn as `M 709 477 A 200 200 0 1 1 547 315` (it opens toward the upper right), and the offer dot at (660, 364),
/// radius 46. Kept here, free of UI, so the app, the phone and the menu bar draw the same thing and tests can check it.
public enum OrbitMark {
    public static let center = CGPoint(x: 512, y: 512)
    public static let radius: CGFloat = 200
    public static let stroke: CGFloat = 112
    public static let arcStart = CGPoint(x: 709, y: 477)
    public static let arcEnd = CGPoint(x: 547, y: 315)
    public static let dotCenter = CGPoint(x: 660, y: 364)
    public static let dotRadius: CGFloat = 46
    /// The ring's outer edge spans 256…768; this box adds clear space around it (about a dot's radius, so even at 16 px
    /// the anti-aliased edge stays more than a pixel inside).
    public static let box = CGRect(x: 208, y: 208, width: 608, height: 608)

    /// Ring and dot gradients, bottom-left to top-right, in canvas coordinates.
    public static let ringGradient = (from: CGPoint(x: 300, y: 780), to: CGPoint(x: 780, y: 260))
    public static let dotGradient = (from: CGPoint(x: 614, y: 410), to: CGPoint(x: 706, y: 318))
    /// Colours (hex) for dark and light UI: ring stops at 0, 0.55, 1; dot stops at 0, 1.
    public static func ringColors(dark: Bool) -> [UInt32] { dark ? [0x6366F1, 0xA5B4FC, 0xE0E7FF] : [0x3730A3, 0x4F46E5, 0x818CF8] }
    public static func dotColors(dark: Bool) -> [UInt32] { dark ? [0x10B981, 0x6EE7B7] : [0x059669, 0x10B981] }
    public static let ringStops: [CGFloat] = [0, 0.55, 1]

    /// The mark fitted into `rect` (y down), centred, `box` scaled to the shorter side.
    public struct Fit: Sendable {
        public let scale: CGFloat
        public let origin: CGPoint
        public var lineWidth: CGFloat { OrbitMark.stroke * scale }
        public func point(_ p: CGPoint) -> CGPoint { CGPoint(x: origin.x + (p.x - box.minX) * scale, y: origin.y + (p.y - box.minY) * scale) }
        /// The open ring as a centre-line path (stroke it with `lineWidth` and round caps). `progress` 0…1 draws it from its start.
        public func ring(progress: CGFloat = 1) -> CGPath {
            let c = point(center), r = radius * scale
            let a0 = atan2(arcStart.y - center.y, arcStart.x - center.x)
            var a1 = atan2(arcEnd.y - center.y, arcEnd.x - center.x)
            if a1 <= a0 { a1 += 2 * .pi }  // SVG sweep 1 with y down: the angle grows, the long way round (290°)
            let p = CGMutablePath()
            p.addArc(center: c, radius: r, startAngle: a0, endAngle: a0 + (a1 - a0) * min(max(progress, 0), 1), clockwise: false)
            return p
        }
        public var dot: CGRect {
            let c = point(dotCenter), r = dotRadius * scale
            return CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2)
        }
    }

    public static func fit(_ rect: CGRect) -> Fit {
        let s = min(rect.width, rect.height) / box.width
        return Fit(scale: s, origin: CGPoint(x: rect.midX - box.width * s / 2, y: rect.midY - box.height * s / 2))
    }

    /// Draws the mark in one colour (menu bar template, tests). `ctx` must be y-down (flipped) like the canvas.
    public static func drawSolid(in ctx: CGContext, rect: CGRect, color: CGColor) {
        let f = fit(rect)
        ctx.saveGState()
        ctx.setStrokeColor(color); ctx.setFillColor(color)
        ctx.setLineWidth(f.lineWidth); ctx.setLineCap(.round)
        ctx.addPath(f.ring()); ctx.strokePath()
        ctx.fillEllipse(in: f.dot)
        ctx.restoreGState()
    }
}
