import CoreGraphics
import XCTest
@testable import OfferlaneCore

/// The Orbit mark renders whole at small and large sizes: nothing is clipped at the edge, the gap is at the upper right
/// and the dot sits in it (what every LogoMark, the menu bar template and the splash draw from).
final class OrbitMarkTests: XCTestCase {
    /// Renders the mark solid black into an n×n bitmap (y down, like the app) and returns alpha per pixel, row 0 at the top.
    private func render(_ n: Int) throws -> [[UInt8]] {
        let ctx = try XCTUnwrap(CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                                          space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        ctx.translateBy(x: 0, y: CGFloat(n)); ctx.scaleBy(x: 1, y: -1)
        OrbitMark.drawSolid(in: ctx, rect: CGRect(x: 0, y: 0, width: n, height: n), color: CGColor(gray: 0, alpha: 1))
        let px = try XCTUnwrap(ctx.data).bindMemory(to: UInt8.self, capacity: n * n * 4)
        return (0..<n).map { y in (0..<n).map { x in px[(y * n + x) * 4 + 3] } }
    }

    func testRendersWithoutClippingAt16_32_128() throws {
        for n in [16, 32, 128] {
            let a = try render(n)
            let edge = (0..<n).flatMap { [a[0][$0], a[n - 1][$0], a[$0][0], a[$0][n - 1]] }
            XCTAssertEqual(edge.max(), 0, "\(n) px: the mark touches the edge (clipped)")
            let inked = a.joined().filter { $0 > 128 }.count
            XCTAssertGreaterThan(Double(inked) / Double(n * n), 0.25, "\(n) px: the mark is drawn and fills its box")
        }
    }

    func testGapIsUpperRightWithTheDotInIt() throws {
        let n = 128, a = try render(n), f = OrbitMark.fit(CGRect(x: 0, y: 0, width: n, height: n))
        func alpha(_ p: CGPoint) -> UInt8 { a[Int(p.y)][Int(p.x)] }
        func onRing(_ deg: CGFloat) -> CGPoint {
            let t = deg * .pi / 180
            return f.point(CGPoint(x: OrbitMark.center.x + OrbitMark.radius * cos(t), y: OrbitMark.center.y + OrbitMark.radius * sin(t)))
        }
        // y down: -45° is the upper right. The dot sits on the ring's circle there, with open gap on both sides of it.
        for deg: CGFloat in [-60, -30] { XCTAssertEqual(alpha(onRing(deg)), 0, "the opening at \(deg)°") }
        XCTAssertEqual(alpha(onRing(-45)), 255, "the dot in the opening")
        for deg: CGFloat in [45, 135, 180, 225] { XCTAssertEqual(alpha(onRing(deg)), 255, "ring at \(deg)°") }
        XCTAssertEqual(alpha(f.point(OrbitMark.dotCenter)), 255, "the dot")
        XCTAssertLessThan(OrbitMark.center.distance(to: OrbitMark.dotCenter), OrbitMark.radius + OrbitMark.stroke / 2 + OrbitMark.dotRadius,
                          "the dot sits by the ring, in its opening")
    }

    func testDrawingProgressGrowsFromTheStart() {
        let f = OrbitMark.fit(CGRect(x: 0, y: 0, width: 100, height: 100))
        XCTAssertTrue(f.ring(progress: 0).boundingBoxOfPath.width < 1)
        XCTAssertLessThan(f.ring(progress: 0.3).boundingBoxOfPath.width * f.ring(progress: 0.3).boundingBoxOfPath.height,
                          f.ring(progress: 1).boundingBoxOfPath.width * f.ring(progress: 1).boundingBoxOfPath.height)
    }
}

private extension CGPoint {
    func distance(to p: CGPoint) -> CGFloat { hypot(x - p.x, y - p.y) }
}
