import CryptoKit
import Foundation
import simd

struct SceneHierarchy: Codable, Equatable {
    enum Kind: String, Codable { case photo, camera, path, group }

    struct Node: Codable, Equatable, Identifiable {
        let id: String
        let kind: Kind
        var parent: String?
        var name: String
        var hidden = false
        var locked = false
        var groupTransform: VideoPath.Transform?
        var camera: VideoPath.Key?
        var fov: Double?
    }

    struct HandleNode: Encodable {
        let id: String
        let parent: String?
        let photo: Int?
        let group: VideoPath.Transform?
        let protected, visible: Bool
    }

    struct HandleEdit: Decodable {
        let id: String
        let transform: VideoPath.Transform
        let origin: [Double]?
    }

    struct GroupPivot: Decodable {
        let transform: VideoPath.Transform
        let pivot: [Double]

        private var components: [Double] {
            let q = transform.quaternion
            let m = simd_double3x3(simd_quatd(ix:q[0],iy:q[1],iz:q[2],r:q[3]))
            let ry = asin(max(-1,min(1,-m[0].z)))
            let singular = abs(m[0].z) > 1 - 1e-12
            let rx = singular ? atan2(-m[2].y,m[1].y) : atan2(m[1].z,m[2].z)
            let rz = singular ? 0 : atan2(m[0].y,m[0].x)
            return pivot + [rx,ry,rz].map { $0 * 180 / .pi } + transform.scale
        }

        var fields: [String] {
            components.enumerated().map { index, value in
                index < 6 && abs(value) < 1e-10 ? "0" : String(format:"%.8g",value)
            }
        }

        func edit(_ id: String, fields input: [String]) -> HandleEdit? {
            let initial = components, displayed = fields
            var n = input.compactMap { Double($0) }
            guard n.count == 9, n.allSatisfy(\.isFinite), n[6...].allSatisfy({ $0 > 0 }) else { return nil }
            // Keep untouched fields at full precision, including the group orientation.
            for i in n.indices where Double(displayed[i]) == n[i] { n[i] = initial[i] }
            guard n != initial else { return nil }
            var rotation = transform.quaternion
            if n[3..<6] != initial[3..<6] {
                let r = n[3..<6].map { $0 * .pi/180 }
                let q = (simd_quatd(angle:r[2],axis:SIMD3(0,0,1)) *
                         simd_quatd(angle:r[1],axis:SIMD3(0,1,0)) *
                         simd_quatd(angle:r[0],axis:SIMD3(1,0,0))).vector
                rotation = [q.x,q.y,q.z,q.w]
            }
            // Keep the old pivot's local point at the requested world position.
            let local = transform.matrix.inverse * SIMD4(pivot[0],pivot[1],pivot[2],1)
            let desired = VideoPath.Transform(position:Array(n[0..<3]),quaternion:rotation,scale:Array(n[6...]))
            let origin = desired.matrix * SIMD4(-local.x,-local.y,-local.z,1)
            let result = VideoPath.Transform(position:[origin.x,origin.y,origin.z],quaternion:rotation,scale:desired.scale)
            guard result.valid else { return nil }
            return HandleEdit(id:id,transform:result,origin:transform.position)
        }
    }

    func handleNodes(_ frames: [ReferenceFrames.Entry]) -> [HandleNode] {
        let photos = Dictionary(uniqueKeysWithValues:frames.enumerated().map { (Self.photoID($0.element),$0.offset) })
        let locks = protectedIDs, visible = visibleIDs
        return nodes.map {
            HandleNode(id:$0.id,parent:$0.parent,photo:photos[$0.id],group:$0.groupTransform,
                       protected:locks.contains($0.id),visible:visible.contains($0.id))
        }
    }

    struct Row: Identifiable {
        let node: Node
        let depth: Int
        let children: Bool
        let last: Bool
        var id: String { node.id }
    }

    enum Drop: Equatable {
        case root, above(String), below(String), child(String), out(String, Int)
    }

    var nodes: [Node] = []
    private var legacyOrbitNodes: [Node]?
    private(set) var solo: [String] = []
    private var soloHidden = [String: Bool]()
    private(set) var unmodifiedSoloHiddenFrames: [Int]?

    private enum CodingKeys: String, CodingKey { case nodes, solo, legacyOrbitNodes }

    init(nodes: [Node] = []) { self.nodes = nodes }

    static func photoID(_ frame: ReferenceFrames.Entry) -> String { frame.sceneID.map { "photo:" + $0.uuidString } ?? frame.replacementIdentity ?? ("photo:" + frame.image) }
    static func pathID(_ id: UUID) -> String { "path:" + id.uuidString }
    static func keyID(_ id: UUID) -> String { "camera:" + id.uuidString }
    static func uuid(_ id: String) -> UUID? { UUID(uuidString:String(id.split(separator:":",maxSplits:1).last ?? "")) }

    func node(_ id: String?) -> Node? { nodes.first { $0.id == id } }
    func children(_ id: String?) -> [Node] { nodes.filter { $0.parent == id } }

    func ancestors(_ id: String) -> [String] {
        var chain = [String]()
        var visited: Set<String> = [id]
        var parent = node(id)?.parent
        while let p = parent, visited.insert(p).inserted {
            chain.append(p)
            parent = node(p)?.parent
        }
        return chain
    }

    func subtree(_ id: String) -> [String] {
        let grouped = Dictionary(grouping:nodes,by:\.parent)
        var result = [id]
        var visited: Set<String> = [id]
        var index = 0
        while index < result.count {
            for child in grouped[result[index]] ?? [] where visited.insert(child.id).inserted {
                result.append(child.id)
            }
            index += 1
        }
        return result
    }

    var protectedIDs: Set<String> { lockStates.protected }

    var lockStates: (inherited: Set<String>, protected: Set<String>) {
        let byID = Dictionary(nodes.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first })
        let byParent = Dictionary(grouping:nodes,by:\.parent)
        var inherited = Set<String>(), protected = Set<String>()
        var descendants = nodes.filter(\.locked).map(\.id)
        for id in descendants {
            var parent = byID[id]?.parent
            while let ancestor = parent, protected.insert(ancestor).inserted {
                parent = byID[ancestor]?.parent
            }
        }
        while let id = descendants.popLast() {
            if inherited.insert(id).inserted {
                descendants.append(contentsOf:(byParent[id] ?? []).map(\.id))
            }
        }
        return (inherited,protected.union(inherited))
    }

    var visibleIDs: Set<String> {
        visibleIDs(using: soloHidden)
    }

    private func visibleIDs(using overrides: [String: Bool]) -> Set<String> {
        let byParent = Dictionary(grouping:nodes,by:\.parent)
        let allowed: Set<String>?
        if solo.isEmpty {
            allowed = nil
        } else {
            let seeds = solo + overrides.compactMap { $0.value ? nil : $0.key }
            let byID = Dictionary(nodes.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first })
            var descendants = Set<String>(), ancestors = Set<String>()
            var pending = seeds
            while let id = pending.popLast() {
                if descendants.insert(id).inserted {
                    pending.append(contentsOf:(byParent[id] ?? []).map(\.id))
                }
            }
            for seed in seeds {
                var parent = byID[seed]?.parent
                while let id = parent, ancestors.insert(id).inserted { parent = byID[id]?.parent }
            }
            allowed = descendants.union(ancestors)
        }
        var result = Set<String>()
        var stack = byParent[nil] ?? []
        while let node = stack.popLast() {
            let enabled = allowed.map { $0.contains(node.id) && overrides[node.id] != true } ?? !node.hidden
            if enabled, result.insert(node.id).inserted {
                stack.append(contentsOf:byParent[node.id] ?? [])
            }
        }
        return result
    }

    mutating func projectHiddenFrames(_ frames: [ReferenceFrames.Entry]) -> [Int] {
        let photoIDs = frames.map(Self.photoID)
        func hiddenIndices(_ visible: Set<String>) -> [Int] {
            photoIDs.indices.filter { !visible.contains(photoIDs[$0]) }
        }
        unmodifiedSoloHiddenFrames = soloHidden.isEmpty ? nil : hiddenIndices(visibleIDs(using: [:]))
        return hiddenIndices(visibleIDs)
    }

    static func identifyDuplicates(_ frames: [ReferenceFrames.Entry]) -> [ReferenceFrames.Entry] {
        let grouped = Dictionary(grouping:frames.indices,by:{ photoID(frames[$0]) })
        var result = frames
        for (id,indices) in grouped where indices.count > 1 {
            for (copy,index) in indices.enumerated() {
                let digest = Array(SHA256.hash(data:Data("\(id)/legacy-frame/\(copy)".utf8)))
                result[index].sceneID = UUID(uuid:(digest[0],digest[1],digest[2],digest[3],digest[4],digest[5],digest[6],digest[7],
                     digest[8],digest[9],digest[10],digest[11],digest[12],digest[13],digest[14],digest[15]))
            }
        }
        return result
    }

    func roots(_ ids: [String]) -> [String] {
        let selected = Set(ids)
        return ids.filter { node($0) != nil && selected.isDisjoint(with:ancestors($0)) }
    }

    func visible(_ id: String) -> Bool {
        visibleIDs.contains(id)
    }

    func inheritedLock(_ id: String) -> Bool {
        ([id] + ancestors(id)).contains { node($0)?.locked == true }
    }

    func protected(_ id: String) -> Bool {
        inheritedLock(id) || subtree(id).contains { node($0)?.locked == true }
    }

    func rows(collapsed: Set<String> = []) -> [Row] {
        let grouped = Dictionary(grouping:nodes,by:\.parent)
        var result = [Row]()
        var visited = Set<String>()
        func append(_ parent: String?, depth: Int) {
            let branches = grouped[parent] ?? []
            for (i,node) in branches.enumerated() where visited.insert(node.id).inserted {
                result.append(.init(node:node,depth:depth,children:grouped[node.id] != nil,last:i == branches.count-1))
                if !collapsed.contains(node.id) { append(node.id,depth:depth+1) }
            }
        }
        append(nil,depth:0)
        return result.indices.map { i in
            let row = result[i]
            let nextDepth = i+1 < result.count ? result[i+1].depth : -1
            return .init(node:row.node,depth:row.depth,children:row.children,last:nextDepth < row.depth)
        }
    }

    func photoOrder(_ frames: [ReferenceFrames.Entry]) -> [Int] {
        let indexed = Dictionary(Self.identifyDuplicates(frames).enumerated().map { (Self.photoID($0.element),$0.offset) },
                                 uniquingKeysWith:{ first,_ in first })
        let ordered = rows().compactMap { indexed[$0.id] }
        let included = Set(ordered)
        return ordered + frames.indices.filter { !included.contains($0) }
    }

    func selection(_ id: String, current: [String], toggle: Bool, range: Bool) -> [String] {
        let order = rows().map(\.id)
        if range, let anchor = current.last, let a = order.firstIndex(of:anchor), let b = order.firstIndex(of:id) {
            return order[min(a,b)...max(a,b)].filter { $0 != id } + [id]
        }
        if toggle { return current.contains(id) ? current.filter { $0 != id } : current + [id] }
        return [id]
    }

    func visibilityTargetsAreShown(_ ids: [String]) -> Bool {
        if solo.isEmpty { return ids.allSatisfy { node($0)?.hidden == false } }
        return visibleIDs.isSuperset(of:ids)
    }

    @discardableResult
    mutating func toggle(_ ids: [String], hidden: Bool? = nil) -> Bool {
        let targets = Set(ids)
        if solo.isEmpty {
            let indices = nodes.indices.filter { targets.contains(nodes[$0].id) }
            let next = hidden ?? indices.allSatisfy { !nodes[$0].hidden }
            let changed = indices.filter { nodes[$0].hidden != next }
            for i in changed { nodes[i].hidden = next }
            return !changed.isEmpty
        }
        let known = targets.intersection(nodes.map(\.id))
        let visible = visibleIDs
        if hidden ?? visible.isSuperset(of:known) {
            let hiding = known.intersection(visible)
            for id in hiding { soloHidden[id] = true }
            return !hiding.isEmpty
        }
        let showing = known.subtracting(visible)
        for id in showing {
            for needed in [id] + ancestors(id) where soloHidden[needed] == true { soloHidden[needed] = nil }
        }
        let revealed = visibleIDs
        for id in showing.subtracting(revealed) { soloHidden[id] = false }
        return !showing.isEmpty
    }

    @discardableResult
    mutating func toggleSolo(_ ids: [String]) -> Bool {
        let next = roots(ids)
        guard !next.isEmpty else { return false }
        if Set(solo) == Set(next) { return exitSolo() }
        solo = next
        soloHidden.removeAll()
        return true
    }

    @discardableResult
    mutating func exitSolo() -> Bool {
        guard !solo.isEmpty else { return false }
        solo.removeAll()
        soloHidden.removeAll()
        return true
    }

    private mutating func reconcileSolo(known: Set<String>) {
        solo.removeAll { !known.contains($0) }
        soloHidden = solo.isEmpty ? [:] : soloHidden.filter { known.contains($0.key) }
    }

    mutating func change(_ id: String, _ update: (inout Node) -> Void) {
        if let i = nodes.firstIndex(where: { $0.id == id }) { update(&nodes[i]) }
    }

    func plan(_ ids: [String], _ drop: Drop, checkLocks: Bool = true) -> (String?, String?)? {
        let moving = roots(ids)
        guard !moving.isEmpty, !checkLocks || !moving.contains(where: protected) else { return nil }
        let parent: String?, before: String?
        switch drop {
        case .root: (parent,before) = (nil,nil)
        case .child(let id):
            guard node(id) != nil else { return nil }
            (parent,before) = (id,nil)
        case .above(let id):
            guard let row = node(id) else { return nil }
            (parent,before) = (row.parent,children(row.parent).drop(while: { $0.id != id }).first { !moving.contains($0.id) }?.id)
        case .below(let id):
            guard let row = node(id) else { return nil }
            (parent,before) = (row.parent,children(row.parent).drop(while: { $0.id != id }).dropFirst().first { !moving.contains($0.id) }?.id)
        case .out(let id,let depth):
            let chain = Array(([id] + ancestors(id)).reversed())
            guard chain.indices.contains(depth) else { return nil }
            return plan(ids,.below(chain[depth]),checkLocks:checkLocks)
        }
        if let parent, (checkLocks && inheritedLock(parent) || moving.contains(where: { subtree($0).contains(parent) })) { return nil }
        return (parent,before)
    }

    @discardableResult
    mutating func move(_ ids: [String], to drop: Drop, checkLocks: Bool = true) -> Bool {
        guard let (parent,before) = plan(ids,drop,checkLocks:checkLocks) else { return false }
        let old = nodes
        let moving = roots(ids).compactMap { node($0) }
        if moving.count == 1 {
            if case .above(let id) = drop, moving[0].id == id { return false }
            if case .below(let id) = drop, moving[0].id == id { return false }
        }
        let movingIDs = Set(moving.map(\.id))
        nodes.removeAll { movingIDs.contains($0.id) }
        let end = nodes.lastIndex { $0.parent == parent }.map { $0 + 1 } ?? nodes.endIndex
        let index = nodes.firstIndex { $0.id == before } ?? end
        nodes.insert(contentsOf:moving.map { item in
            var row = item
            row.parent = parent
            return row
        },at:index)
        return old != nodes
    }

    mutating func remove(_ ids: [String]) {
        let gone = Set(ids.flatMap(subtree))
        nodes.removeAll { gone.contains($0.id) }
        reconcileSolo(known:Set(nodes.map(\.id)))
    }

    @discardableResult
    mutating func ungroup(_ id: String) -> Bool {
        guard let group = node(id), group.kind == .group, !protected(id) else { return false }
        let contents = children(id)
        let following = children(group.parent).drop(while:{ $0.id != id }).dropFirst().first?.id
        let removing = Set(contents.map(\.id) + [id])
        nodes.removeAll { removing.contains($0.id) }
        let at = nodes.firstIndex { $0.id == following } ??
            nodes.lastIndex { $0.parent == group.parent }.map { $0+1 } ?? nodes.endIndex
        nodes.insert(contentsOf:contents.map { item in
            var child = item
            child.parent = group.parent
            return child
        },at:at)
        reconcileSolo(known:Set(nodes.map(\.id)))
        return true
    }

    func preservingOrbitSamples(_ path: VideoPath) -> VideoPath {
        guard path.isOrbit else { return path }
        let id = Self.pathID(path.id)
        let candidate = path.keys.isEmpty && children(id).contains { $0.kind == .camera && $0.camera == nil }
            ? path.materializedOrbit() : path
        guard !candidate.keys.isEmpty else { return candidate }
        let rows = Dictionary(nodes.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first })
        var preserved = candidate
        for i in preserved.keys.indices {
            if let row = rows[Self.keyID(preserved.keys[i].id)] { preserved.keys[i].hidden = row.hidden }
        }
        return preserved
    }

    private mutating func flattenOrbitSamples(_ paths: [VideoPath]) {
        let owners = Dictionary(paths.filter(\.isOrbit).flatMap { path in
            path.keys.map { (Self.keyID($0.id),Self.pathID(path.id)) }
        },uniquingKeysWith:{ first,_ in first })
        let removed = nodes.filter { owners[$0.id] != nil }
        guard !removed.isEmpty else { return }
        let byID = Dictionary(removed.map { ($0.id,$0) },uniquingKeysWith:{ first,_ in first })
        legacyOrbitNodes = (legacyOrbitNodes ?? []) + removed
        for i in nodes.indices {
            if nodes[i].kind == .path && removed.contains(where:{ owners[$0.id] == nodes[i].id && $0.locked }) {
                nodes[i].locked = true
            }
            if let parent = nodes[i].parent, let sample = byID[parent] {
                nodes[i].parent = owners[parent]
                if sample.hidden { nodes[i].hidden = true }
                if sample.locked { nodes[i].locked = true }
            }
        }
        var seen = Set<String>()
        solo = solo.map { owners[$0] ?? $0 }.filter { seen.insert($0).inserted }
    }

    mutating func reconcile(frames: [ReferenceFrames.Entry], hidden: [Int], paths: [VideoPath]) {
        let paths = paths.map(preservingOrbitSamples)
        flattenOrbitSamples(paths)
        var inventory = frames.enumerated().map { i,frame in
            Node(id:Self.photoID(frame),kind:.photo,name:frame.label,hidden:hidden.contains(i))
        }
        for p in paths {
            let parent = Self.pathID(p.id)
            inventory.append(.init(id:parent,kind:.path,name:p.name,hidden:p.hidden))
            inventory += (p.manual ? p.keys : []).enumerated().map { i,key in
                .init(id:Self.keyID(key.id),kind:.camera,parent:parent,name:"机位 \(i+1)",hidden:key.hidden)
            }
        }
        inventory += nodes.filter { $0.kind == .group || $0.camera != nil }
        let ids = Set(inventory.map(\.id))
        nodes.removeAll { !ids.contains($0.id) }
        var known = Set(nodes.map(\.id))
        nodes += inventory.filter { known.insert($0.id).inserted }
        for i in nodes.indices {
            if let parent = nodes[i].parent, !ids.contains(parent) { nodes[i].parent = nil }
        }
        reconcileSolo(known:ids)
    }
}

extension VideoPath.Transform {
    static let identity = Self(position:[0,0,0],quaternion:[0,0,0,1],scale:[1,1,1])

    init(_ matrix: simd_double4x4) {
        func xyz(_ v: SIMD4<Double>) -> SIMD3<Double> { SIMD3(v.x,v.y,v.z) }
        let x = xyz(matrix.columns.0), y = xyz(matrix.columns.1), z = xyz(matrix.columns.2)
        let sx = simd_length(x), sy = simd_length(y), sz = simd_length(z)
        let a = simd_normalize(x), b = simd_normalize(y-a*simd_dot(a,y)), c = simd_cross(a,b)
        let q = simd_normalize(simd_quatd(simd_double3x3(columns:(a,b,c)))).vector
        let p = matrix.columns.3
        self.init(position:[p.x,p.y,p.z],quaternion:[q.x,q.y,q.z,q.w],scale:[sx,sy,sz])
    }

    var matrix: simd_double4x4 {
        let q = simd_normalize(simd_quatd(ix:quaternion[0],iy:quaternion[1],iz:quaternion[2],r:quaternion[3]))
        var m = simd_double4x4(q)
        m.columns.0 *= scale[0]; m.columns.1 *= scale[1]; m.columns.2 *= scale[2]
        m.columns.3 = SIMD4(position[0],position[1],position[2],1)
        return m
    }
}

extension VideoPath {
    var sceneOrigin: Transform {
        guard let root, root.position.count == 3, root.quaternion.count == 4 else { return .identity }
        let q = simd_normalize(simd_quatd(ix:root.quaternion[0],iy:root.quaternion[1],iz:root.quaternion[2],r:root.quaternion[3]))
        let m = simd_double3x3(q)
        let yaw = abs(m[2].y) < 0.9999999 ? atan2(m[2].x,m[2].z) : atan2(-m[0].z,m[0].x)
        let center = radius == nil ? SIMD3<Double>.zero : q.act(SIMD3(0,0,-3))
        return .init(position:zip(root.position,[center.x,center.y,center.z]).map(+),
                     quaternion:[0,sin(yaw/2),0,cos(yaw/2)],scale:[1,1,1])
    }

    var sceneMapping: simd_double4x4 {
        guard let parent, parent.valid else { return matrix_identity_double4x4 }
        return parent.matrix * sceneOrigin.matrix.inverse
    }

    static func scenePose(_ pose: RenderCamera.Pose, through delta: simd_double4x4) -> RenderCamera.Pose {
        let t = Transform(delta * Transform(position:pose.position,quaternion:pose.quaternion,scale:[1,1,1]).matrix)
        return .init(position:t.position,quaternion:t.quaternion,coordinateSystem:pose.coordinateSystem)
    }
}

extension VideoPath {
    func mapScenePose(_ pose: RenderCamera.Pose, inverse: Bool = false) -> RenderCamera.Pose {
        guard let parent, parent.valid else { return pose }
        let from = simd_quatd(vector:SIMD4(sceneOrigin.quaternion[0],sceneOrigin.quaternion[1],sceneOrigin.quaternion[2],sceneOrigin.quaternion[3]))
        let to = simd_quatd(vector:SIMD4(parent.quaternion[0],parent.quaternion[1],parent.quaternion[2],parent.quaternion[3]))
        let poseQ = simd_quatd(vector:SIMD4(pose.quaternion[0],pose.quaternion[1],pose.quaternion[2],pose.quaternion[3]))
        let rotation = to * from.inverse
        let q = simd_normalize((inverse ? rotation.inverse : rotation) * poseQ).vector
        let p = (inverse ? sceneMapping.inverse : sceneMapping) * SIMD4(pose.position[0],pose.position[1],pose.position[2],1)
        return .init(position:[p.x,p.y,p.z],quaternion:[q.x,q.y,q.z,q.w],coordinateSystem:pose.coordinateSystem)
    }
}

extension SceneHierarchy {
    enum Direction { case up, down, left, right }
    enum Cursor: Equatable { case focus(String), expand(String), collapse(String) }

    func cursor(_ direction: Direction, from id: String, collapsed: Set<String>) -> Cursor? {
        let visible = rows(collapsed:collapsed)
        guard let i = visible.firstIndex(where:{ $0.id == id }) else { return nil }
        let row = visible[i]
        switch direction {
        case .up, .down:
            let next = i + (direction == .up ? -1 : 1)
            return visible.indices.contains(next) ? .focus(visible[next].id) : nil
        case .left:
            if row.children && !collapsed.contains(id) { return .collapse(id) }
            return row.node.parent.map(Cursor.focus)
        case .right:
            guard row.children else { return nil }
            return collapsed.contains(id) ? .expand(id) : children(id).first.map { .focus($0.id) }
        }
    }

    static let indent: Double = 14
    static let rowHeight: Double = 28

    static func instruction(_ id: String, x: Double, y: Double, depth: Int, height: Double, expanded: Bool, last: Bool) -> Drop {
        if expanded { return y <= height/4 ? .above(id) : .child(id) }
        if last, x < Double(depth)*indent {
            return y < height/2 ? .above(id) : .out(id,max(0,Int(floor(x/indent))))
        }
        if y <= height/4 { return .above(id) }
        if y >= height*3/4 { return .below(id) }
        return .child(id)
    }
}

extension SessionRecord {
    var archivedViewfinderMedia: ViewfinderMedia? {
        guard let unmodified = sceneHierarchy?.unmodifiedSoloHiddenFrames else { return viewfinderMedia }
        var media = viewfinderMedia
        media?.hiddenFrames = unmodified
        return media
    }

    func scenePath(_ path: VideoPath) -> VideoPath {
        guard let tree = sceneHierarchy else { return path }
        var active = tree.preservingOrbitSamples(path)
        let id = SceneHierarchy.pathID(path.id)
        let visible = tree.visibleIDs
        let known = Set(tree.nodes.map(\.id))
        let protected = tree.protectedIDs
        active.hidden = known.contains(id) ? !visible.contains(id) : path.hidden
        active.sceneParentLocked = protected.contains(id) ? true : nil
        let lockedKeys = path.manual ? active.keys.map(\.id).filter { protected.contains(SceneHierarchy.keyID($0)) } : []
        active.sceneLockedKeys = lockedKeys.isEmpty ? nil : lockedKeys
        if path.manual {
            for i in active.keys.indices {
                let id = SceneHierarchy.keyID(active.keys[i].id)
                if known.contains(id) { active.keys[i].hidden = !visible.contains(id) }
            }
        }
        return active
    }

    var detachedSceneCameras: [VideoPath] {
        guard let tree = sceneHierarchy else { return [] }
        let visible = tree.visibleIDs
        let protected = tree.protectedIDs
        return tree.nodes.compactMap { row in
            guard var key = row.camera, visible.contains(row.id) else { return nil }
            key.hidden = false
            let locked = protected.contains(row.id)
            return VideoPath(id:key.id,name:row.name,count:1,fov:row.fov ?? 50,keys:[key],
                             sceneParentLocked:locked,sceneLockedKeys:locked ? [key.id] : [],sceneSingle:true)
        }
    }
}

extension VideoPath {
    func materializedOrbit(regenerating: Bool = false) -> VideoPath {
        guard let radius, root != nil, count > 0,
              regenerating || (keys.isEmpty && sceneSuppressOrbit != true) else { return self }
        let origin = sceneOrigin
        let yaw = 2*atan2(origin.quaternion[1],origin.quaternion[3])
        let pitch = simd_quatd(angle:-tilt * .pi/180,axis:SIMD3(1,0,0))
        var result = self
        result.sceneSuppressOrbit = nil
        result.keys = (0..<count).map { i in
            let angle = yaw + 2 * .pi * Double(i)/Double(count)
            let position = [origin.position[0]+radius*sin(angle),origin.position[1],origin.position[2]+radius*cos(angle)]
            let q = (simd_quatd(angle:angle,axis:SIMD3(0,1,0)) * pitch).vector
            let digest = Array(SHA256.hash(data:Data("\(id.uuidString)/orbit/\(i)".utf8)))
            let keyID = regenerating ? UUID() : UUID(uuid:(digest[0],digest[1],digest[2],digest[3],digest[4],digest[5],digest[6],digest[7],
                  digest[8],digest[9],digest[10],digest[11],digest[12],digest[13],digest[14],digest[15]))
            return .init(id:keyID,pose:.init(position:position,quaternion:[q.x,q.y,q.z,q.w],coordinateSystem:"rub"))
        }
        return result
    }
}
