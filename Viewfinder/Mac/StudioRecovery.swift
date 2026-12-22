import Foundation

/// A managed backup is immutable from the editor's point of view. Open it
/// through a new document, including for Finder, Open Recent and launch resume.
enum StudioRecovery {
    static let marker = "unified/restored-copy"
    static func isBackup(_ file:URL, in directory:URL) -> Bool {
        let parent=file.standardizedFileURL.resolvingSymlinksInPath().deletingLastPathComponent()
        return parent.path == directory.standardizedFileURL.resolvingSymlinksInPath().path
    }

    static func copy(_ source: ProjectStorage, into directory:URL) throws -> URL {
        let folder=directory.standardizedFileURL.resolvingSymlinksInPath()
        let file=source.location
        guard file.deletingLastPathComponent().path != folder.path else {
            throw ProjectFileError("请在设置中选择备份文件夹以外的工程位置。")
        }
        var base=source.document.name.trimmingCharacters(in:.whitespacesAndNewlines)
        // Older managed backups carry the project filename only in the backup title.
        let parts=file.deletingPathExtension().lastPathComponent.components(separatedBy:" · ")
        if parts.first=="备份",parts.count>=3,UUID(uuidString:parts.last!) != nil {
            base=parts.dropFirst().dropLast().joined(separator:" · ")
        }
        base=base.replacingOccurrences(of:"/",with:"-").replacingOccurrences(of:":",with:"-")
        if base.isEmpty || base.hasPrefix(".") || base.utf8.count>200 {base="工程"}
        let fm=FileManager.default
        try fm.createDirectory(at:folder,withIntermediateDirectories:true)
        var n=1
        while true {
            let name=base+" · 恢复副本"+(n==1 ? "" : " \(n)")
            let target=folder.appendingPathComponent(name+".filmscene")
            if fm.fileExists(atPath:target.path) {n+=1;continue}
            // saveAs publishes exclusively. No existing user file may be overwritten.
            try source.saveAs(to:target){ copy in
                var doc=copy.document
                doc.id=UUID();doc.name=name;doc.createdAt=Date();doc.updatedAt=doc.createdAt
                // Until the new workspace has been saved, its embedded ZIP still
                // contains the old project's identity and online receipts.
                try copy.save(doc,preview:(marker,Data(doc.id.uuidString.utf8)))
            }
            return target
        }
    }
}
