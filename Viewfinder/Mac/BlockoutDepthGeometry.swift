import Accelerate
import Foundation
import ImageIO
import simd

/// Camera-Z in metres, not radial distance. Pixel coordinates use the top-left corner
/// as origin, matching the Viewfinder depth grid and the Chisel layer capture.
struct BlockoutDepthGeometry: Codable {
    struct Camera: Codable {
        let from, lookAt: [Double]
        let fov, roll, aspect: Double
    }
    struct Stats: Codable {
        let validPixels, totalPixels: Int
        let min, p05, median, p95, max: Float
    }
    struct Sample: Codable {
        let pixel: [Int]
        let z: Float
        let world: [Double]
    }

    let intrinsics: RenderCamera.Lens
    let extrinsics: RenderCamera.Pose
    let camera: Camera
    let depthStats: Stats
    let samples: [Sample]
    let projectionMatchesChisel: Bool

    static func chiselCamera(_ camera: RenderCamera, distance: Double) throws -> Camera {
        let k = camera.intrinsics, pose = camera.extrinsics
        guard camera.hasValidCalibration(for: [k.width,k.height]), distance > 0, distance.isFinite,
              k.width > 0, k.height > 0, k.cx >= 0, k.cx <= Double(k.width), k.cy >= 0, k.cy <= Double(k.height)
        else { throw ProjectFileError("Atlas 单图标定参数无效。") }
        let q = simd_quatd(vector: SIMD4<Double>(pose.quaternion)).normalized
        let forward = q.act(SIMD3(0,0,-1)), right = q.act(SIMD3(1,0,0))
        // Chisel applies roll about local +Z after yaw and pitch (YXZ).
        let horizontal = simd_cross(forward, SIMD3(0,1,0))
        let levelRight = simd_length(horizontal) > 1e-10 ? simd_normalize(horizontal) : SIMD3(1,0,0)
        let levelUp = simd_cross(levelRight, forward)
        let roll = atan2(simd_dot(right,levelUp),simd_dot(right,levelRight)) * 180 / .pi
        let fov = atan(Double(k.height) / (2 * k.fy)) * 360 / .pi
        let target = SIMD3<Double>(pose.position) + distance * forward
        guard fov > 0, fov < 180, target != SIMD3<Double>(pose.position) else {
            throw ProjectFileError("参考相机视角或朝向无效。")
        }
        return Camera(from: pose.position, lookAt: [target.x,target.y,target.z], fov: fov, roll: roll, aspect: Double(k.width)/Double(k.height))
    }

    // The EXR conversion, percentile sort and PNG encoding run outside the editor's main actor.
    static func make(_ input: RenderCamera, format: WorkFormat, folder: URL) async throws -> Self {
        guard input.hasValidCalibration(for: format.pixels) else { throw ProjectFileError("估深机位与原图裁切不匹配。") }
        let k = input.intrinsics, pose = input.extrinsics
        let raw = folder.appendingPathComponent("depth.f32")
        let exr = folder.appendingPathComponent("linear.exr")
        guard let source = CGImageSourceCreateWithURL(exr as CFURL,nil),
              CGImageSourceGetType(source) as String? == "com.ilm.openexr-image" else {
            throw ProjectFileError("缺少有效的 Atlas 线性 EXR。")
        }
        _ = try AtlasPoseClient.convertDepth(exr, lens: k, to: raw)
        let grid = try Data(contentsOf: raw).withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        var valid = grid.filter { $0 > 0 && $0.isFinite }
        guard grid.count == k.width*k.height, !valid.isEmpty else { throw ProjectFileError("深度图中没有有效的米制采样。") }
        vDSP.sort(&valid,sortOrder:.ascending)
        func percentile(_ fraction: Double) -> Float { valid[Int(fraction*Double(valid.count-1))] }
        let stats = Stats(validPixels: valid.count, totalPixels: grid.count, min: valid[0],
                          p05: percentile(0.05), median: percentile(0.5), p95: percentile(0.95), max: valid[valid.count-1])
        let camera = try chiselCamera(input, distance: Double(stats.median))
        let rotation = simd_quatd(vector: SIMD4<Double>(pose.quaternion)).normalized
        let eye = SIMD3<Double>(pose.position)
        var samples = [Sample]()
        // Report the valid pixel nearest the centre of each tile, never project
        // an interpolated depth across an occlusion or fill in a missing surface.
        let rows = 7, columns = 9
        for row in 0..<rows {
            for col in 0..<columns {
                let x0 = col*k.width/columns, x1 = (col+1)*k.width/columns
                let y0 = row*k.height/rows, y1 = (row+1)*k.height/rows
                let midX = (2*col+1)*k.width/(2*columns), midY = (2*row+1)*k.height/(2*rows)
                var x = midX, y = midY
                if grid[y*k.width+x] <= 0 {
                    var best = Int.max
                    for j in y0..<y1 {
                        for i in x0..<x1 where grid[j*k.width+i] > 0 {
                            let d = (i-midX)*(i-midX) + (j-midY)*(j-midY)
                            if d < best { x = i; y = j; best = d }
                        }
                    }
                    if best == Int.max { continue }
                }
                let z = Double(grid[y*k.width+x])
                let local = SIMD3((Double(x)+0.5-k.cx)*z/k.fx, (k.cy-Double(y)-0.5)*z/k.fy, -z)
                let p = eye + rotation.act(local)
                samples.append(Sample(pixel: [x,y], z: Float(z), world: [p.x,p.y,p.z]))
            }
        }
        try writePreview(grid, k, stats, to: folder.appendingPathComponent("depth.png"))
        return Self(intrinsics: k, extrinsics: pose, camera: camera, depthStats: stats, samples: samples,
                    projectionMatchesChisel: abs(k.cx-Double(k.width)/2)<1e-5 && abs(k.cy-Double(k.height)/2)<1e-5 && abs(k.fx-k.fy)<1e-5)
    }

    private static func writePreview(_ grid: [Float], _ k: RenderCamera.Lens, _ stats: Stats, to url: URL) throws {
        let low = log(Double(stats.p05)), span = log(Double(stats.p95))-low
        let values = grid.map { z -> UInt8 in
            guard z > 0 else { return 0 }
            let t = span > 0 ? max(0,min(1,(log(Double(z))-low)/span)) : 0.5
            return UInt8(255-239*t)
        }
        guard let provider = CGDataProvider(data: Data(values) as CFData),
              let image = CGImage(width: k.width, height: k.height, bitsPerComponent: 8, bitsPerPixel: 8,
                                  bytesPerRow: k.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: [],
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
              let dest = CGImageDestinationCreateWithURL(url as CFURL,"public.png" as CFString,1,nil)
        else { throw ProjectFileError("无法创建深度预览。") }
        CGImageDestinationAddImage(dest,image,nil)
        guard CGImageDestinationFinalize(dest) else { throw ProjectFileError("写入深度预览失败。") }
    }
}
