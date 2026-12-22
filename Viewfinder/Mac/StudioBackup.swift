import Foundation
import CryptoKit
import Darwin
import SQLite3

/// Each published version is a normal, self-contained project. Only the file
/// system shares data between versions. No backup is required to open another.
enum StudioBackup {
    private static let fm = FileManager.default
    private static let workspace = ProjectStorage.workspaceKey
    private static let marker = "com.filmscene.studio.backup.v1"

    private struct Version: Codable, Equatable {
        let group: String
        let filename: String
        let date: Date
        let serial: UInt64
        let inode: UInt64
        let modified: Int
        let nanos: Int
        let size: Int64

        init(file: URL, group: String, filename: String, date: Date, serial: UInt64) throws {
            var info = stat()
            guard lstat(file.path, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_nlink == 1 else {
                throw CocoaError(.fileReadUnknown)
            }
            self.group = group
            self.filename = filename
            self.date = date
            self.serial = serial
            inode = info.st_ino
            modified = info.st_mtimespec.tv_sec
            nanos = info.st_mtimespec.tv_nsec
            size = info.st_size
        }

        // Finder copies inherit xattrs. Only the unmodified original at its
        // original name qualifies for automatic deletion or reuse.
        static func read(_ url: URL, group: String) -> Version? {
            let count = getxattr(url.path, marker, nil, 0, 0, XATTR_NOFOLLOW)
            guard count > 0, count <= 4096 else { return nil }
            var data = Data(count: count)
            guard data.withUnsafeMutableBytes({ getxattr(url.path, marker, $0.baseAddress, count, 0, XATTR_NOFOLLOW) }) == count,
                  let v = try? JSONDecoder().decode(Version.self, from: data),
                  v.group == group, v.filename == url.lastPathComponent,
                  let current = try? Version(file: url, group: group, filename: v.filename, date: v.date, serial: v.serial),
                  current == v, !hasJournal(url) else { return nil }
            return v
        }

        func mark(_ file: URL) throws {
            let data = try JSONEncoder().encode(self)
            if data.withUnsafeBytes({ setxattr(file.path, marker, $0.baseAddress, $0.count, 0, XATTR_NOFOLLOW) }) != 0 {
                // On a volume without extended attributes, still publish a
                // standalone file but never silently delete an unmarked copy.
                let code = errno
                if code != ENOTSUP { throw NSError(domain: NSPOSIXErrorDomain, code: Int(code)) }
            }
        }
    }

    private static func hasJournal(_ file: URL) -> Bool {
        ["-journal", "-wal", "-shm"].contains { fm.fileExists(atPath: file.path + $0) }
    }

    static func write(origin: ProjectStorage?, upload: URL, name: String, directory: URL,
                      fallbackID: String, now: Date = Date()) throws -> URL {
        let identity = origin.map { $0.document.id.uuidString + "|" + $0.location.path } ?? "draft|" + fallbackID
        let group = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
        try fm.createDirectory(at: directory, withIntermediateDirectories: true)
        let existing = try fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
            .filter { $0.lastPathComponent.hasPrefix("备份 · ") && $0.pathExtension == "filmscene" }
            .compactMap { Version.read($0, group: group) }
            .sorted { ($0.date, $0.serial) > ($1.date, $1.serial) }

        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HH.mm.ss"
        var base = String(name.prefix(64)).components(separatedBy: CharacterSet(charactersIn: "/:").union(.controlCharacters))
            .joined(separator: "-")
        while base.utf8.count > 160 { base.removeLast() }
        let token = UUID().uuidString
        let filename = "备份 · \(base) · \(formatter.string(from: now)) · \(token.prefix(8)).filmscene"
        let target = directory.appendingPathComponent(filename)
        let staging = directory.appendingPathComponent(".backup-\(token).filmscene")
        defer { try? fm.removeItem(at: staging) }

        // Clone only a completed version, never a live SQLite database.
        if let latest = existing.first,
           clonefile(directory.appendingPathComponent(latest.filename).path, staging.path, UInt32(CLONE_NOFOLLOW)) == 0 {
            // CLONE_NOFOLLOW can clone a link if the source was swapped
            // during enumeration. Never open such a staging file for writes.
            guard try staging.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink == false else {
                throw CocoaError(.fileReadUnknown)
            }
            try populate(staging, origin: origin, upload: upload, name: name, now: now)
        } else {
            // First backup, manually removed predecessor, or no clone support.
            try ProjectStorage.createUnified(name: name, at: staging) { db in
                // Set up page reclamation while the new archive is still empty.
                // Removed blobs must not remain on SQLite's free list forever.
                let empty = try ProjectArchive(db.location, writable: true)
                try empty.run("PRAGMA auto_vacuum=FULL")
                try empty.run("VACUUM")
                try populate(db.location, origin: origin, upload: upload, name: name, now: now)
            }
        }
        _ = try ProjectStorage(open: staging)
        let latest = try Version(file: staging, group: group, filename: filename, date: now,
                                 serial: (existing.map(\.serial).max() ?? 0) &+ 1)
        try latest.mark(staging)
        guard !hasJournal(staging), !hasJournal(target),
              renamex_np(staging.path, target.path, UInt32(RENAME_EXCL)) == 0 else {
            throw ProjectFileError("无法安全写入备份。")
        }

        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        let cutoff = calendar.date(byAdding: .day, value: -6, to: today) ?? today
        var days = Set<Date>()
        for (index, version) in ([latest] + existing).enumerated() {
            let day = calendar.startOfDay(for: version.date)
            let daily = day >= cutoff && day <= today && days.insert(day).inserted
            guard index >= 6, !daily, version.date <= now else { continue }
            let file = directory.appendingPathComponent(version.filename)
            if Version.read(file, group: group) == version { _ = unlink(file.path) }
        }
        return target
    }

    private static func populate(_ file: URL, origin: ProjectStorage?, upload: URL, name: String, now: Date) throws {
        let db = try ProjectArchive(file, writable: true)
        try db.transaction {
            if let origin {
                let source = try ProjectArchive(origin.location)
                try source.transaction(write: false) {
                    let rows = try origin.backupManifest(source)
                    let previous = try db.manifest()
                    for key in previous.keys where rows[key] == nil {
                        try db.run("DELETE FROM manifest WHERE key=?", [.text(key)])
                    }
                    for (key, value) in rows where previous[key] != value { try db.set(key, value) }
                    try copyNativeAssets(source, into: db)
                }
            }
            try db.replaceWorkspace(workspace, from: upload)
        }
        let storage = try ProjectStorage(open: file)
        var document = storage.document
        document.name = name
        document.updatedAt = now
        try storage.save(document)
    }

    private static func copyNativeAssets(_ source: ProjectArchive, into db: ProjectArchive) throws {
        struct Part: Hashable { let path: String; let part: Int64 }
        var stale = Set<Part>()
        try db.run("SELECT path,part FROM assets WHERE path<>?", [.text(workspace)]) { row in
            stale.insert(Part(path: String(cString: sqlite3_column_text(row, 0)), part: sqlite3_column_int64(row, 1)))
        }
        try source.run("SELECT path,part,bytes FROM assets WHERE path<>?", [.text(workspace)]) { row in
            let path = String(cString: sqlite3_column_text(row, 0)), part = sqlite3_column_int64(row, 1)
            let count = Int(sqlite3_column_bytes(row, 2))
            let data = sqlite3_column_blob(row, 2).map { Data(bytes: $0, count: count) } ?? Data()
            try db.upsert(path: path, part: part, bytes: data)
            stale.remove(Part(path: path, part: part))
        }
        for part in stale {
            try db.run("DELETE FROM assets WHERE path=? AND part=?", [.text(part.path), .integer(part.part)])
        }
    }
}
