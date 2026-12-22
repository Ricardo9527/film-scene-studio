import Foundation
import SwiftUI
import simd

enum ToolGroup: String, CaseIterable, Identifiable {
    case atlas
    case splatTools

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .atlas: return "Atlas"
        case .splatTools: return "高斯工具"
        }
    }

    var icon: String {
        switch self {
        case .atlas: return "globe"
        case .splatTools: return "cube"
        }
    }
}

/// Supported creation modules within a Film Scene project.
enum ToolKind: String, Codable, CaseIterable, Identifiable {
    case viewfinder
    case chisel
    case relight
    case splatToMesh

    var id: String { rawValue }

    var group: ToolGroup {
        switch self {
        case .viewfinder, .chisel: return .atlas
        case .relight, .splatToMesh: return .splatTools
        }
    }

    var displayName: String {
        switch self {
        case .viewfinder: return "Viewfinder"
        case .chisel: return "Chisel"
        case .relight: return "Relight"
        case .splatToMesh: return "高斯转网格"
        }
    }

    var subtitle: String {
        switch self {
        case .viewfinder: return "照片探索与新视角"
        case .chisel: return "白模布景与分镜"
        case .relight: return "本地补光与阴影"
        case .splatToMesh: return "网格与贴图导出"
        }
    }

    var icon: String {
        switch self {
        case .viewfinder: return "camera.viewfinder"
        case .chisel: return "hammer"
        case .relight: return "sun.max"
        case .splatToMesh: return "triangle"
        }
    }

    var isAvailable: Bool {
        switch self {
        case .viewfinder, .chisel: return true
        case .relight, .splatToMesh: return false
        }
    }

    var sessionDefaultPrefix: String {
        switch self {
        case .viewfinder: return "取景"
        case .chisel: return "布景"
        case .relight: return "打光"
        case .splatToMesh: return "网格"
        }
    }
}

/// Serializable 3D camera pose matching Viewfinder's Three.js rig.
struct CameraPose: Codable, Equatable {
    var position: [Double]
    var target: [Double]
    var roll: Double
    var focal: Double
    var frameIndex: Int? = nil
    var showPhotoPlanes: Bool? = nil
    var orbitPivot: [Double]? = nil
    var autoFov: Bool? = nil
    var selectedFrames: [Int]? = nil
    var renderTargetID: UUID? = nil
    var interpolatedLens: [Double]? = nil
    // RUB orientation (xyzw). Legacy readers use the derived target and roll.
    var quaternion: [Double]? = nil
    var viewDepth: Double? = nil
}

/// Paths are relative to sessions/<session UUID>/ in this project.
struct ViewfinderMedia: Codable, Equatable {
    var firstPhoto: String?
    var referenceFrames: String?
    var splat: String?
    var previousSplats: [String]? = nil
    var emptyContext: Bool?
    var hiddenFrames: [Int]? = nil
    var importedPrompt: String? = nil
    var caption: SceneCaption? = nil
    var splatPaths: [String] { (previousSplats ?? []) + [splat].compactMap { $0 } }
}

struct SceneCaption: Codable, Equatable {
    var text: String
    var stale: Bool


}

/// Local starting material, before Atlas produces a calibrated scene.
struct ViewfinderStart: Codable, Equatable {
    enum Kind: String, Codable { case empty, multiImage, singleImage, text }
    var kind: Kind = .empty
    var photos: [String] = []
    var prompt: String?
    var poseJob: PoseJob?
    var multiJob: MultiPoseJob?
    var textImages: TextImageStart?
}

struct TextImageStart: Codable, Equatable {
    struct Request: Codable, Equatable {
        static let counts = [1, 2, 4]
        let prompt: String
        let format: WorkFormat
        let count: Int
    }

    struct Candidate: Codable, Equatable {
        let original: String
        let assetID: String?
        let promptUsed: String?
    }

    struct Selection: Codable, Equatable {
        let version: UUID
        let index: Int
    }

    struct Version: Codable, Equatable, Identifiable {
        let id: UUID
        let request: Request
        var operationID: String?
        var promptUsed: String?
        var resolvedCandidates: [Candidate]?
        var candidates: [Candidate]?
        var failure: String?
        var terminal = false

        var pending: Bool { candidates == nil && !terminal }
    }

    var versions: [Version] = []
    var selected: Selection?
    var accepted: Selection?

    var pending: Version? { versions.last(where: \.pending) }

    func candidate(_ selection: Selection) -> (Version, Candidate)? {
        guard let version = versions.first(where: { $0.id == selection.version }),
              let images = version.candidates, images.indices.contains(selection.index) else { return nil }
        return (version, images[selection.index])
    }
}

enum ChiselStyle: String, Codable { case hatched, solid }

struct ChiselVector: Codable, Equatable {
    var x, y, z: Double
    static let zero = Self(x: 0, y: 0, z: 0)
    static let unit = Self(x: 1, y: 1, z: 1)
    var isFinite: Bool { x.isFinite && y.isFinite && z.isFinite }
    var simd: SIMD3<Double> { .init(x, y, z) }
    var fitsViewport: Bool { [x,y,z].allSatisfy { Float($0).isFinite } }
    var isPositiveScale: Bool { [x,y,z].allSatisfy { Float($0).isFinite && Float($0 / 2) > 0 } }
    init(x: Double, y: Double, z: Double) { self.x = x; self.y = y; self.z = z }
    init(_ vector: SIMD3<Double>) { self.init(x: vector.x, y: vector.y, z: vector.z) }
}

enum ChiselKind: String, Codable, CaseIterable, Identifiable {
    case box, capsule, cylinder, dome, spheroid, torus, blob
    case curve, wall, room, roof, terrain, tree, imported, camera, group

    var id: String { rawValue }
    var title: String {
        switch self {
        case .box: "方盒"
        case .capsule: "胶囊体"
        case .cylinder: "圆柱体"
        case .dome: "穹顶"
        case .spheroid: "椭球体"
        case .torus: "圆环体"
        case .blob: "团块"
        case .curve: "曲线"
        case .wall: "墙体"
        case .room: "房间"
        case .roof: "屋顶"
        case .terrain: "地形"
        case .tree: "树"
        case .imported: "导入模型"
        case .camera: "相机"
        case .group: "空组"
        }
    }
    var defaultSize: ChiselVector {
        switch self {
        case .capsule: .init(x: 1, y: 2, z: 1)
        case .dome: .init(x: 2, y: 1, z: 2)
        case .torus: .init(x: 1.6, y: 0.4, z: 1.6)
        case .curve: .init(x: 2, y: 1, z: 1)
        case .wall: .init(x: 4, y: 2.6, z: 0.2)
        case .room: .init(x: 5, y: 2.8, z: 4)
        case .roof: .init(x: 5, y: 1.6, z: 4)
        case .terrain: .init(x: 20, y: 3, z: 20)
        case .tree: .init(x: 3.4, y: 5, z: 3.4)
        default: .unit
        }
    }
}

enum ChiselTerrainPreset: String, Codable, CaseIterable, Identifiable {
    case hill, dunes, valley, plateau
    var id: String { rawValue }
    var title: String {
        switch self {
        case .hill: "丘陵"
        case .dunes: "沙丘"
        case .valley: "山谷"
        case .plateau: "高原"
        }
    }
}

enum ChiselTreePreset: String, Codable, CaseIterable, Identifiable {
    case oak, birch, spruce
    var id: String { rawValue }
    var title: String {
        switch self {
        case .oak: "橡树"
        case .birch: "桦树"
        case .spruce: "云杉"
        }
    }
}

struct ChiselParameters: Codable, Equatable {
    var wallThickness, doorwayWidth, doorwayHeight, roofThickness, roughness: Double?
    var seed: Int?
    var trunkRadius, tubeRadius: Double?
    var terrainPreset: ChiselTerrainPreset?
    var treePreset: ChiselTreePreset?

    var isValid: Bool {
        [wallThickness, doorwayWidth, doorwayHeight, roofThickness, trunkRadius, tubeRadius]
            .compactMap { $0 }.allSatisfy { Float($0).isFinite && Float($0 / 2) > 0 } &&
        (roughness.map { (0...1).contains($0) } ?? true) &&
        (seed.map { Int32(exactly: $0) != nil } ?? true)
    }
}

struct ChiselCamera: Codable, Equatable {
    var fov: Double = 43
    var distance: Double = 6
    // The pivot is in the camera's local space. The optical axis is local -Z.
    var orbitPivot: ChiselVector?

    var isValid: Bool {
        fov > 0 && fov < 180 && distance > 0 && Float(distance).isFinite &&
        orbitPivot?.fitsViewport != false
    }
}

struct ChiselBlock: Codable, Equatable, Identifiable {
    let id: UUID
    var name: String
    // Right-handed Y-up world. Solid sizes are measured from their local bottom center.
    var position: ChiselVector
    var rotation: ChiselVector
    var size: ChiselVector
    var kind: ChiselKind
    var hidden: Bool
    var parentID: UUID?
    var scale: ChiselVector
    var shear: ChiselVector?
    var points: [ChiselVector]?
    var parameters: ChiselParameters?
    var camera: ChiselCamera?
    var assetPath: String?

    init(id: UUID, name: String, position: ChiselVector, rotation: ChiselVector, size: ChiselVector,
         kind: ChiselKind = .box, hidden: Bool = false, parentID: UUID? = nil, scale: ChiselVector = .unit,
         shear: ChiselVector? = nil, points: [ChiselVector]? = nil, parameters: ChiselParameters? = nil,
         camera: ChiselCamera? = nil, assetPath: String? = nil) {
        self.id = id
        self.name = name
        self.position = position
        self.rotation = rotation
        self.size = size
        self.kind = kind
        self.hidden = hidden
        self.parentID = parentID
        self.scale = scale
        self.shear = shear
        self.points = points
        self.parameters = parameters
        self.camera = camera
        self.assetPath = assetPath
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        self.init(id: try values.decode(UUID.self, forKey: .id),
                  name: try values.decode(String.self, forKey: .name),
                  position: try values.decode(ChiselVector.self, forKey: .position),
                  rotation: try values.decode(ChiselVector.self, forKey: .rotation),
                  size: try values.decode(ChiselVector.self, forKey: .size),
                  kind: try values.decodeIfPresent(ChiselKind.self, forKey: .kind) ?? .box,
                  hidden: try values.decodeIfPresent(Bool.self, forKey: .hidden) ?? false,
                  parentID: try values.decodeIfPresent(UUID.self, forKey: .parentID),
                  scale: try values.decodeIfPresent(ChiselVector.self, forKey: .scale) ?? .unit,
                  shear: try values.decodeIfPresent(ChiselVector.self, forKey: .shear),
                  points: try values.decodeIfPresent([ChiselVector].self, forKey: .points),
                  parameters: try values.decodeIfPresent(ChiselParameters.self, forKey: .parameters),
                  camera: try values.decodeIfPresent(ChiselCamera.self, forKey: .camera),
                  assetPath: try values.decodeIfPresent(String.self, forKey: .assetPath))
    }

    private var radians: SIMD3<Double> {
        func angle(_ n: Double) -> Double { n.truncatingRemainder(dividingBy: 360) * .pi / 180 }
        return .init(angle(rotation.x), angle(rotation.y), angle(rotation.z))
    }

    var localTransform: simd_double4x4 {
        let angles = radians
        let orient = simd_quatd(angle: angles.x, axis: .init(1, 0, 0)) *
            simd_quatd(angle: angles.y, axis: .init(0, 1, 0)) *
            simd_quatd(angle: angles.z, axis: .init(0, 0, 1))
        var pose = simd_double4x4(orient)
        pose.columns.3 = SIMD4(position.simd, 1)
        let h = (shear ?? .zero).simd
        let s = scale.simd
        let deformation = simd_double4x4(
            SIMD4(s.x, 0, 0, 0), SIMD4(s.x * h.x, s.y, 0, 0),
            SIMD4(s.x * h.y, s.y * h.z, s.z, 0), SIMD4(0, 0, 0, 1))
        return pose * deformation
    }

    // QR factorization retains world pose under reparenting, even if differently
    // oriented, non-uniformly scaled ancestors produce a local shear.
    mutating func setLocalTransform(_ matrix: simd_double4x4) throws {
        func xyz(_ v: SIMD4<Double>) -> SIMD3<Double> { .init(v.x, v.y, v.z) }
        let a = xyz(matrix.columns.0), b = xyz(matrix.columns.1), c = xyz(matrix.columns.2)
        let x = simd_normalize(a), z = simd_normalize(simd_cross(x, b)), y = simd_cross(z, x)
        let size = ChiselVector(x: simd_length(a), y: simd_dot(y, b), z: simd_dot(z, c))
        let rest = ChiselVector(x: simd_dot(x, b) / size.x, y: simd_dot(x, c) / size.x, z: simd_dot(y, c) / size.y)
        let origin = ChiselVector(xyz(matrix.columns.3))
        guard size.isPositiveScale, origin.fitsViewport, rest.fitsViewport else {
            throw ProjectFileError("分组后的变换超出三维视口的数值范围。")
        }
        let transverse = hypot(z.y, z.z)
        let pitch = atan2(z.x, transverse)
        let xAngle = transverse > 1e-12 ? atan2(-z.y, z.z) : atan2(y.z, y.y)
        let zAngle = transverse > 1e-12 ? atan2(-y.x, x.x) : 0
        position = origin
        rotation = .init(SIMD3(xAngle, pitch, zAngle) * (180 / .pi))
        scale = size
        shear = [rest.x, rest.y, rest.z].contains { abs($0) > 1e-12 } ? rest : nil
    }
}

struct ChiselOperation: Codable, Equatable {
    enum Action: String, Codable { case add, update, delete, select, setStyle, setGroundSurface, reparent, undo, redo }
    let action: Action
    var id: UUID?
    var name: String?
    var position: ChiselVector?
    var rotation: ChiselVector?
    var size: ChiselVector?
    var style: ChiselStyle?
    var kind: ChiselKind?
    var hidden: Bool?
    var parentID: UUID?
    var scale: ChiselVector?
    var shear: ChiselVector?
    var points: [ChiselVector]?
    var parameters: ChiselParameters?
    var camera: ChiselCamera?
    var assetPath: String?
    var groundSurface: Bool?
}

struct ChiselScene: Codable, Equatable {
    var revision = 0
    var objects = [ChiselBlock]()
    var selectedID: UUID?
    var style: ChiselStyle = .hatched
    var groundSurface: Bool?

    private func checkedParent(_ parentID: UUID?, of childID: UUID?) throws -> [ChiselBlock] {
        let byID = Dictionary(objects.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var chain = [ChiselBlock]()
        var cursor = parentID
        var seen = Set([childID].compactMap { $0 })
        while let id = cursor {
            guard seen.insert(id).inserted, let parent = byID[id], parent.kind == .group else {
                throw ProjectFileError("请选择有效的组，且组不能移动到自己的子级。")
            }
            chain.append(parent)
            cursor = parent.parentID
        }
        return chain
    }

    private func checkedPoints(_ points: [ChiselVector]?, for kind: ChiselKind) throws {
        guard let points else { return }
        let validCount = kind == .wall ? points.count == 2 : (kind == .curve && points.count >= 2)
        guard validCount, points.allSatisfy(\.fitsViewport) else {
            throw ProjectFileError("墙体需要两个有效端点，曲线至少需要两个有效控制点。")
        }
        for (a, b) in zip(points, points.dropFirst()) {
            let delta = b.simd - a.simd
            let distance = kind == .wall ? hypot(delta.x, delta.z) : simd_length(delta)
            guard distance > 0, Float(distance).isFinite else {
                throw ProjectFileError("请在不同位置设定相邻端点。")
            }
        }
    }

    mutating func apply(_ op: ChiselOperation) throws {
        let index = objects.firstIndex { $0.id == op.id }
        func targetIndex() throws -> Int {
            guard let index else { throw ProjectFileError("找不到指定的白模物件。") }
            return index
        }
        let name = op.name?.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasFields = name != nil || op.position != nil || op.rotation != nil || op.size != nil ||
            op.hidden != nil || op.scale != nil || op.shear != nil || op.points != nil || op.parameters != nil || op.camera != nil
        let addOnlyFields = op.kind != nil || op.assetPath != nil
        guard name?.isEmpty != true, op.position?.fitsViewport != false, op.rotation?.isFinite != false,
              op.size?.isPositiveScale != false, op.scale?.isPositiveScale != false, op.shear?.fitsViewport != false,
              op.parameters?.isValid != false, op.camera?.isValid != false else {
            throw ProjectFileError("请填写有效的名称、坐标、大于零的尺寸或有效的物件参数。")
        }
        if op.groundSurface != nil && op.action != .setStyle && op.action != .setGroundSurface {
            throw ProjectFileError("请使用地面显示操作。")
        }
        switch op.action {
        case .add:
            guard index == nil, op.style == nil else { throw ProjectFileError("物件 ID 已存在或新增参数有误。") }
            let id = op.id ?? UUID()
            let kind = op.kind ?? .box
            _ = try checkedParent(op.parentID, of: id)
            try checkedPoints(op.points, for: kind)
            guard op.camera == nil || kind == .camera,
                  kind == .imported ? op.assetPath.map(ChiselGLB.isAssetName) == true : op.assetPath == nil else {
                throw ProjectFileError("物件类型与相机或模型参数不一致。")
            }
            objects.append(ChiselBlock(id: id, name: name ?? "\(kind.title) \(objects.count + 1)",
                                       position: op.position ?? .zero, rotation: op.rotation ?? .zero, size: op.size ?? kind.defaultSize,
                                       kind: kind, hidden: op.hidden ?? false, parentID: op.parentID, scale: op.scale ?? .unit,
                                       shear: op.shear == .zero ? nil : op.shear, points: op.points, parameters: op.parameters,
                                       camera: kind == .camera ? (op.camera ?? ChiselCamera()) : nil, assetPath: op.assetPath))
            selectedID = id
        case .update:
            let i = try targetIndex()
            guard hasFields, !addOnlyFields, op.parentID == nil, op.style == nil,
                  op.camera == nil || objects[i].kind == .camera else {
                throw ProjectFileError("请指定要修改的物件属性。")
            }
            try checkedPoints(op.points, for: objects[i].kind)
            if let name { objects[i].name = name }
            if let position = op.position { objects[i].position = position }
            if let rotation = op.rotation { objects[i].rotation = rotation }
            if let size = op.size { objects[i].size = size }
            if let scale = op.scale { objects[i].scale = scale }
            if let shear = op.shear { objects[i].shear = shear == .zero ? nil : shear }
            if let hidden = op.hidden { objects[i].hidden = hidden }
            if let points = op.points { objects[i].points = points }
            if let parameters = op.parameters { objects[i].parameters = parameters }
            if let camera = op.camera { objects[i].camera = camera }
        case .reparent:
            let i = try targetIndex()
            guard !hasFields, !addOnlyFields, op.style == nil else { throw ProjectFileError("移动物件只需物件和目标组 ID。") }
            let chain = try checkedParent(op.parentID, of: op.id)
            let block = objects[i]
            guard block.parentID != op.parentID else { return }
            let origin = try checkedParent(block.parentID, of: op.id)
            // Remove shared ancestors from the calculation to keep it local.
            let commonAncestorCount = zip(origin.reversed(), chain.reversed()).prefix { $0.id == $1.id }.count
            func product(_ path: ArraySlice<ChiselBlock>) -> simd_double4x4 {
                path.reversed().reduce(matrix_identity_double4x4) { $0 * $1.localTransform }
            }
            let world = product(origin.dropLast(commonAncestorCount)) * block.localTransform
            let parentTransform = product(chain.dropLast(commonAncestorCount))
            try objects[i].setLocalTransform(simd_inverse(parentTransform) * world)
            objects[i].parentID = op.parentID
        case .delete:
            let i = try targetIndex()
            guard !hasFields, !addOnlyFields, op.parentID == nil, op.style == nil else {
                throw ProjectFileError("删除物件只需物件 ID。")
            }
            let children = Dictionary(grouping: objects, by: \.parentID)
            var pending = [objects[i].id]
            var removed = Set<UUID>()
            while let id = pending.popLast() {
                guard removed.insert(id).inserted else { continue }
                pending.append(contentsOf: (children[id] ?? []).map(\.id))
            }
            objects.removeAll { removed.contains($0.id) }
            if let selectedID, removed.contains(selectedID) { self.selectedID = nil }
        case .select:
            guard !hasFields, !addOnlyFields, op.parentID == nil, op.style == nil else {
                throw ProjectFileError("选择物件只需物件 ID。")
            }
            if op.id != nil { _ = try targetIndex() }
            selectedID = op.id
        case .setStyle:
            guard let next = op.style, op.id == nil, op.parentID == nil, !hasFields, !addOnlyFields else {
                throw ProjectFileError("请选择有效的白模显示方式。")
            }
            style = next
            if let ground = op.groundSurface { groundSurface = ground }
        case .setGroundSurface:
            guard let next = op.groundSurface, op.id == nil, op.parentID == nil,
                  op.style == nil, !hasFields, !addOnlyFields else {
                throw ProjectFileError("请选择有效的地面显示状态。")
            }
            groundSurface = next
        case .undo, .redo:
            throw ProjectFileError("撤销或重做需要单独提交。")
        }
    }
}

/// Single working session inside a project for a given tool.
struct SessionRecord: Codable, Identifiable, Equatable {
    var id: UUID
    var name: String
    var tool: ToolKind
    var createdAt: Date
    var updatedAt: Date
    var lastOpenedAt: Date?
    var previewRelativePath: String?
    var cameraState: CameraPose?
    var viewfinderMedia: ViewfinderMedia? = nil
    var viewfinderStart: ViewfinderStart? = nil

    var workFormat: WorkFormat?
    var pendingPhoto: PoseJob?
    var pendingMultiPhoto: MultiPoseJob?
    var hasPendingPhoto: Bool { pendingPhoto != nil || pendingMultiPhoto != nil }
    var splatNames: [String:String]?
    var splatJobs: [SplatJob]?
    var splatRegion: SplatRegion?
    var showSplat: Bool?
    var replacements: [FrameReplacement]?
    var replacementPromptJobs: [String: GenerationState.Job]?
    var generation: GenerationState?
    var videoOptions: VideoOptions?
    var videoPaths: [VideoPath]?
    var videoSelection: UUID?
    var chisel: ChiselScene?
    var chiselWorkspace: ChiselWorkspaceKind?
    var sceneHierarchy: SceneHierarchy?
    var videos: [VideoPath] { videoPaths ?? [] }
    var activeVideo: VideoPath? { videos.first { $0.id == videoSelection } ?? videos.first }
    var scenePrompt: String { viewfinderMedia?.importedPrompt ?? viewfinderStart?.prompt ?? "" }
    var jobs: GenerationState { generation ?? GenerationState() }

    var hasPhotoStrip: Bool {
        viewfinderMedia?.referenceFrames != nil || viewfinderMedia?.emptyContext == true
    }

    var usesStartPage: Bool {
        tool == .viewfinder && !hasPhotoStrip && viewfinderStart != nil && viewfinderMedia?.referenceFrames == nil && viewfinderMedia?.splat == nil
    }
}

enum ChiselWorkspaceKind: String, Codable {
    case original, legacy
}

/// Cross-platform manifest stored as project and session rows in a .filmscene file.
struct ProjectDocument: Codable, Equatable {
    var schemaVersion: Int
    var id: UUID
    var name: String
    var createdAt: Date
    var updatedAt: Date
    var lastOpenedSessionId: UUID?
    var lastOpenedSessionByTool: [String: UUID]
    var sessions: [SessionRecord]

    init(
        schemaVersion: Int = 1,
        id: UUID = UUID(),
        name: String,
        createdAt: Date = Date(),
        updatedAt: Date = Date(),
        lastOpenedSessionId: UUID? = nil,
        lastOpenedSessionByTool: [String: UUID] = [:],
        sessions: [SessionRecord] = []
    ) {
        self.schemaVersion = schemaVersion
        self.id = id
        self.name = name
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.lastOpenedSessionId = lastOpenedSessionId
        self.lastOpenedSessionByTool = lastOpenedSessionByTool
        self.sessions = sessions
    }
}

/// Lightweight metadata for discovering or reopening a project by path.
struct ProjectEntry: Codable, Identifiable, Equatable, Sendable {
    var id: UUID
    var name: String
    var folderPath: String
    var lastVisitedAt: Date
}

/// Single-window navigation route.
enum AppRoute: Equatable {
    case home
    case creating(projectID: UUID, draft: SessionRecord)
    case editor(projectID: UUID, sessionID: UUID)
}

struct VideoPath: Codable, Equatable, Identifiable {
    struct Key: Codable, Equatable, Identifiable {
        var id = UUID()
        var pose: RenderCamera.Pose
        var hidden = false
    }
    var id = UUID()
    var name: String
    struct Transform: Codable,Equatable {
        let position,quaternion,scale:[Double]
        var valid:Bool {
            position.count==3 && quaternion.count==4 && scale.count==3 &&
                position.allSatisfy(\.isFinite) && scale.allSatisfy { $0.isFinite && $0>0 } &&
                abs(quaternion.reduce(0) { $0+$1*$1 }-1)<0.000001
        }
    }
    var parent:Transform?
    var root: RenderCamera.Pose?
    var radius: Double?
    var tilt = 0.0
    var count = 120
    var fps = 30.0
    var fov = 50.0
    var closed = false
    var hidden = false
    var keys = [Key]()
    var recorded = false
    var source: String?
    var duration: Double?
    var takes = [VideoTake]()
    var selected: UUID?
    var sceneParentLocked: Bool?
    var sceneLockedKeys: [UUID]?
    var sceneSingle: Bool?
    var sceneSuppressOrbit: Bool?
    struct OrbitCalibration: Codable, Equatable {
        let radius, tilt: Double
    }
    var orbitCalibration: OrbitCalibration?
    var isOrbit: Bool { radius != nil }
    var manual: Bool { !isOrbit && !recorded }
    var visible: Int { recorded || (radius != nil && keys.isEmpty && sceneSuppressOrbit != true) ? count : keys.filter { !$0.hidden }.count }
    var geometry:Self {
        var p=self
        p.takes=[]
        p.selected=nil
        return p
    }
    var pending: VideoTake? { takes.last { !$0.done && !$0.terminal } }
    var output: VideoTake? { takes.first { $0.id == selected && $0.done } }
    func price(returnDepth: Bool) -> CreditPrice { .video(count,returnDepth:returnDepth) }
    static func limit(_ inputs:Int) -> Int { max(0,min(900,(113-inputs)*15+1)) }
    mutating func rate(_ value:Double) {
        if let duration {
            count = max(2,min(36000,Int(floor(duration*60+1e-9)),Int((duration*value).rounded())))
            fps = min(60,Double(count)/duration)
        } else { fps = value }
    }
    func issue(_ inputs:Int) -> String? {
        if hidden { return "请先显示路径。" }
        if visible < 2 && !recorded { return "请添加至少两个可见关键帧。" }
        if pending != nil { return "此路径已有生成任务。" }
        if !(1...64).contains(inputs) { return "请启用 1–64 张空间参考。" }
        if !(1...Self.limit(inputs)).contains(count) { return "当前参考最多支持 \(Self.limit(inputs)) 帧。" }
        return nil
    }
}

struct VideoTake: Codable, Equatable, Identifiable {
    var id = UUID()
    var fps: Double
    let cameras: [RenderCamera]
    let references: [ReferenceFrames.Entry]
    let prompt: String
    let enhance: Bool
    let seed: Int
    var returnDepth: Bool?
    var body: Data?
    var operation: String?
    var failure: String?
    var terminal = false
    var done = false
    var promptUsed: String?
    var resultCameras: [RenderCamera]?
    var hasDepth: Bool { returnDepth == true }
    var outputCameras: [RenderCamera] { resultCameras ?? cameras }
    var price: CreditPrice { .video(cameras.count,returnDepth:hasDepth) }
    var folder: String { "video/\(id.uuidString)/" }
    func image(_ index:Int) -> String { folder + String(format:"frame-%04d.png",index+1) }
    func depth(_ index:Int) -> String { folder + String(format:"frame-%04d-depth.exr",index+1) }
}


struct VideoOptions: Codable, Equatable {
    var seed = 42
    var locked = false
    var enhance = true
    var returnDepth: Bool?
    var generateDepth: Bool {
        get { returnDepth ?? true }
        set { returnDepth = newValue }
    }
}
