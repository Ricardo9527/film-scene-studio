import Foundation
import ImageIO
import UniformTypeIdentifiers

@MainActor
extension AppStore {
    /// Read the active native project once. Never fall back to the browser sample.
    func unifiedInput() throws -> [String: Any] {
        guard let project = currentProject, let storage, project.id == storage.document.id else {
            throw ProjectFileError("请先打开 Film Scene 工程。")
        }
        let selected = editingSession?.id ?? selectedSessionID ?? project.lastOpenedSessionId
        return try UnifiedInput(storage: storage).read(project, selected: selected)
    }
}

/// The legacy document remains authoritative for its own editor. Only project-relative
/// files resolved by ProjectStorage are sent to WebKit. No service request bodies.
private struct UnifiedInput {
    typealias Row = [String: Any]
    let storage: ProjectStorage

    private func dictionary<T: Encodable>(_ value: T) throws -> Row {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        guard let result = try JSONSerialization.jsonObject(with: encoder.encode(value)) as? Row else {
            throw ProjectFileError("工程内的场景资料无法读取。")
        }
        return result
    }

    func read(_ project: ProjectDocument, selected: UUID?) throws -> Row {
        var warnings = [String]()
        let sessions = try project.sessions.map { session in
            try autoreleasepool { try readSession(session, warnings: &warnings) }
        }
        let first = project.sessions.first { $0.id == selected } ?? project.sessions.first
        return ["id": project.id.uuidString, "name": project.name, "current": first?.id.uuidString ?? "",
                "sessions": sessions, "warnings": warnings]
    }

    private func sessionMetadata(_ session: SessionRecord) throws -> Row {
        var copy = session
        copy.videoPaths = session.videos.map { path in
            var p = session.scenePath(path)
            for i in p.takes.indices { p.takes[i].body = nil }
            return p
        }
        copy.generation?.caption?.body = nil
        copy.generation?.batch?.body = nil
        for i in session.generation?.queued?.indices ?? 0..<0 { copy.generation?.queued?[i].body = nil }
        for i in session.splatJobs?.indices ?? 0..<0 { copy.splatJobs?[i].body = nil }
        for i in session.replacements?.indices ?? 0..<0 { copy.replacements?[i].job.body = nil }
        copy.replacementPromptJobs = nil
        var result = try dictionary(copy)
        result["prompt"] = session.scenePrompt
        var staged: [Row] = try session.jobs.drafts.map {
            var row = try dictionary($0)
            row["enabled"] = true
            return row
        }
        if let tree = session.sceneHierarchy {
            let visible = tree.visibleIDs, locked = tree.protectedIDs
            let size = (session.workFormat ?? .wide).pixels
            for item in tree.nodes {
                guard let key = item.camera else { continue }
                let fov = item.fov ?? 50
                guard fov > 0, fov < 180 else { continue }
                let fy = Double(size[1]) / (2 * tan(fov * .pi / 360))
                var pose = key.pose
                if pose.coordinateSystem == nil { pose.coordinateSystem = "rub" }
                let k = RenderCamera.Lens(width: size[0], height: size[1], fx: fy, fy: fy,
                                          cx: Double(size[0])/2, cy: Double(size[1])/2)
                let camera = RenderCamera(intrinsics: k, extrinsics: pose)
                staged.append(["id": key.id.uuidString, "name": item.name, "label": item.name,
                               "camera": try dictionary(camera), "enabled": visible.contains(item.id),
                               "locked": locked.contains(item.id)])
            }
        }
        result["staged"] = staged
        return result
    }

    private func readSession(_ session: SessionRecord, warnings: inout [String]) throws -> Row {
        var result = try sessionMetadata(session)
        let prefix = ProjectStorage.sessionPrefix(session.id)
        func data(_ path: String) throws -> Data {
            let url = try storage.resource(prefix + path)
            return try Data(contentsOf: url, options: .mappedIfSafe)
        }
        func image(_ key: String) throws -> String {
            let bytes = try data(key)
            guard let src = CGImageSourceCreateWithData(bytes as CFData, nil),
                  let type = CGImageSourceGetType(src), let ut = UTType(type as String),
                  ut.conforms(to: .image), let mime = ut.preferredMIMEType else {
                throw ProjectFileError("无法识别图片编码。")
            }
            return "data:" + mime + ";base64," + bytes.base64EncodedString()
        }
        func frame(_ entry: ReferenceFrames.Entry, warnings: inout [String]) throws -> Row {
            var item = entry
            item.camera.extrinsics.coordinateSystem = "rub"
            var row = try dictionary(item)
            row["image"] = try image(entry.image)
            if let linear = entry.linear {
                do { row["exr"] = try data(linear).base64EncodedString() }
                catch { warnings.append("\(session.name) · \(entry.label) 的 EXR 不可用，尝试读取原始深度。") }
            }
            if row["exr"] == nil {
                do {
                    let raw = try data(entry.depth)
                    if raw.starts(with: [0x76,0x2f,0x31,0x01]) {
                        row["exr"] = raw.base64EncodedString()
                    } else {
                        row["f32"] = raw.base64EncodedString()
                        row["gzip"] = raw.starts(with: [0x1f,0x8b])
                    }
                } catch { warnings.append("\(session.name) · \(entry.label) 缺少深度，只载入照片。") }
            }
            row["confidence"] = nil
            if let confidence = entry.confidence {
                do { row["confidence"] = try data(confidence).base64EncodedString() }
                catch { warnings.append("\(session.name) · \(entry.label) 缺少置信图。") }
            }
            return row
        }

        var entries = [ReferenceFrames.Entry]()
        do { entries = SceneHierarchy.identifyDuplicates(try storage.sessionEntries(session)) }
        catch { warnings.append("\(session.name) · 机位清单读取失败。\(error.localizedDescription)") }
        let tree = session.sceneHierarchy
        let ordered = tree?.photoOrder(entries) ?? Array(entries.indices)
        let hidden = Set(session.viewfinderMedia?.hiddenFrames ?? [])
        let locked = tree?.protectedIDs ?? [], visible = tree?.visibleIDs ?? []
        let groups = Dictionary(grouping: session.replacements ?? [], by: \.targetID)
        var frames = [Row]()
        for i in ordered {
            let entry = entries[i], key = SceneHierarchy.photoID(entry)
            do {
                var row = try frame(entry, warnings: &warnings)
                row["nativeIndex"] = i
                row["identity"] = key
                row["enabled"] = !hidden.contains(i) && (tree?.node(key) == nil || visible.contains(key))
                row["locked"] = locked.contains(key)
                if let name = tree?.node(key)?.name, !name.isEmpty { row["label"] = name }
                let versions = ReplacementVersionCatalog(records: groups[key] ?? [], fingerprints: [:], live: entry)
                var history = [Row]()
                for v in versions.items where v.id != versions.activeID {
                    do {
                        var old = try frame(v.entry, warnings: &warnings)
                        old["version"] = v.version.rawValue
                        old["recordID"] = v.recordID.uuidString
                        history.append(old)
                    } catch { warnings.append("\(session.name) · \(entry.label) 的一个历史版本无法读取。") }
                }
                row["history"] = history
                frames.append(row)
            } catch { warnings.append("\(session.name) · \(entry.label) 无法读取。\(error.localizedDescription)") }
        }
        result["frames"] = frames

        var photos = [Row]()
        var inputs = session.viewfinderStart?.photos ?? []
        if let first = session.viewfinderMedia?.firstPhoto { inputs.append(first) }
        if let original = session.pendingPhoto?.original { inputs.append(original) }
        inputs += session.pendingMultiPhoto?.inputs.map(\.original) ?? []
        for version in session.viewfinderStart?.textImages?.versions ?? [] {
            inputs += version.candidates?.map(\.original) ?? []
        }
        var seen = Set(entries.map(\.image))
        for input in inputs where seen.insert(input).inserted {
            do { photos.append(["label": (input as NSString).lastPathComponent, "image": try image(input)]) }
            catch { warnings.append("\(session.name) · 一张源图无法读取。\(error.localizedDescription)") }
        }
        result["photos"] = photos

        var splats = [Row]()
        for path in session.viewfinderMedia?.splatPaths ?? [] {
            do {
                let name = session.splatNames?[path] ?? (path as NSString).lastPathComponent
                splats.append(["name": name, "bytes": try data(path).base64EncodedString(),
                               "selected": session.viewfinderMedia?.splat == path])
            } catch { warnings.append("\(session.name) · 高斯素材无法读取。\(error.localizedDescription)") }
        }
        result["splats"] = splats
        if session.tool == .chisel {
            do {
                if let file = try storage.originalChiselDocument(session.id) {
                    result["chiselZip"] = try Data(contentsOf: file, options: .mappedIfSafe).base64EncodedString()
                }
            } catch { warnings.append("\(session.name) · 原版布景无法读取。\(error.localizedDescription)") }
        }
        var models = [String: String]()
        for path in Set(session.chisel?.objects.compactMap(\.assetPath) ?? []) {
            do {
                let key = try ChiselGLB.path(sessionID: session.id, name: path)
                let url = try storage.resource(key)
                models[path] = try Data(contentsOf: url, options: .mappedIfSafe).base64EncodedString()
            } catch { warnings.append("\(session.name) · 白模资源无法读取。\(error.localizedDescription)") }
        }
        result["modelAssets"] = models
        return result
    }
}
