import Foundation

/// An Agent task belongs to a source picture and a scene. Manual editing and
/// legacy archives do not need a plan. Camera moves never re-price a photo.
struct BlockoutPlan: Codable, Equatable {
    enum Mode: String, Codable { case photo, text, style }
    let mode: Mode
    var referenceID: String?
    var cameraID: String?
    var review: Review?

    struct Region: Codable, Equatable {
        enum Surface: String, Codable { case slope, vertical, horizontal, any }
        let label, group: String
        let box: [Int]
        var surface: Surface?
        var nodeIDs: [String]?
    }

    struct Review: Codable, Equatable {
        struct Acceptance: Codable, Equatable {
            let reviewID, sceneRevision, note: String
        }
        let regions: [Region]
        var acceptance: Acceptance?
    }

    var needsRegions: Bool { mode == .photo && review?.regions.isEmpty != false }
    var needsAcceptance: Bool { mode == .photo && (needsRegions || review?.acceptance == nil) }

    var visualReview: [String:Any]? {
        guard mode == .photo else { return nil }
        var state: [String:Any] = [
            "stage": needsRegions ? "plan" : needsAcceptance ? "coarse" : "detail",
            "regionCount": review?.regions.count ?? 0,
            "tool": "review_film_scene_blockout",
            "hint": needsRegions ? "估深就绪后用 source 查看裁切原图，用 plan 登记完整构件清单。"
                : needsAcceptance ? "完成一组粗模后用 check 对照原图，修正布局并逐区复核后用 accept 进入细节。"
                : "粗模已验收。细化后可再次用 check 对照原图。"
        ]
        if let accepted = review?.acceptance {
            state["acceptedSceneRevision"] = accepted.sceneRevision
            state["reviewID"] = accepted.reviewID
            state["note"] = accepted.note
        }
        return state
    }

    static func photo(referenceID: String, cameraID: String, previous: Self?) -> Self {
        if let previous, previous.mode == .photo, previous.referenceID == referenceID, previous.cameraID == cameraID {
            return previous
        }
        return Self(mode:.photo,referenceID:referenceID,cameraID:cameraID)
    }

    mutating func planRegions(_ regions: [Region], width: Int, height: Int) throws {
        guard mode == .photo, !regions.isEmpty else { throw ProjectFileError("请提供非空的照片构件清单。") }
        var labels = Set<String>()
        for region in regions {
            let label = region.label.trimmingCharacters(in:.whitespacesAndNewlines), box = region.box
            guard !label.isEmpty, labels.insert(label).inserted,
                  !region.group.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  region.nodeIDs?.allSatisfy({ !$0.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty }) != false
            else { throw ProjectFileError("区域标签必须唯一，标签、分组与节点编号不能为空。") }
            guard box.count == 4, box[0] >= 0, box[1] >= 0, box[2] > 0, box[3] > 0,
                  box[0] <= width - box[2], box[1] <= height - box[3]
            else { throw ProjectFileError("区域「\(label)」需要裁切图内的整数像素框 [x,y,w,h]。") }
        }
        review = Review(regions:regions)
    }

    private static func key(_ id: UUID) -> String {
        ProjectStorage.sessionPrefix(id) + "chisel/agent-blockout.json"
    }

    static func load(_ storage: ProjectStorage, session: UUID) -> Self? {
        let key = key(session)
        guard storage.containsAsset(key) else { return nil }
        // A damaged or incomplete association must never become a free build.
        return (try? JSONDecoder().decode(Self.self, from: Data(contentsOf:storage.resource(key))))
            ?? Self(mode:.photo)
    }

    func save(_ storage: ProjectStorage, session: UUID) throws {
        // ProjectStorage replaces a small, named asset atomically and evicts
        // its extracted copy. The user's scene archive is never rewritten here.
        try storage.save(storage.document, preview:(Self.key(session), try JSONEncoder().encode(self)))
    }

    static func createsGeometry(_ op: [String:ChiselMCPValue]) -> Bool {
        guard case let .string(action)? = op["action"] else { return false }
        switch action {
        case "createGroup", "addEmptyGroup", "addPrimitive", "addShape", "createProcedural",
             "addRoom", "addWall", "addRoof", "addCurve", "addOpening", "duplicateNode",
             "createScatterCurve", "scatterOnCurve", "createInstance", "linkInstance":
            return true
        case "setRepetition":
            if case let .array(axes)? = op["mirror"], !axes.isEmpty { return true }
            if case let .string(axis)? = op["radialAxis"], axis != "none" { return true }
            return op["path"] != nil || op["radialCount"] != nil
        case "property","customField":
            guard case let .string(key)? = op["key"], let field = key.split(separator:"/").last else { return false }
            return ["mirror","radialAxis","pathArray","radialCount","pathCount","pathSpacing","pathMode","pathSkinRows"].contains(String(field))
        default: return false
        }
    }
}
