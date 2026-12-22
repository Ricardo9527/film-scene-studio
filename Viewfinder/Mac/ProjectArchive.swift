import Foundation
import SQLite3

struct ProjectFileError: LocalizedError {
    let errorDescription: String?
    let isReadOnly: Bool
    init(_ message: String, isReadOnly: Bool = false) {
        errorDescription = message
        self.isReadOnly = isReadOnly
    }
}

// A completed save uses only the database file. SQLite owns the short-lived rollback journal.
final class ProjectArchive {
    enum Value { case text(String), blob(Data), integer(Int64) }
    private let db: OpaquePointer
    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private static let formatID = 0x4653434E // FSCN

    init(_ url: URL, writable: Bool = false, create: Bool = false) throws {
        var handle: OpaquePointer?
        let flags = create ? SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE
                           : (writable ? SQLITE_OPEN_READWRITE : SQLITE_OPEN_READONLY)
        let rc = sqlite3_open_v2(url.path, &handle, flags, nil)
        guard rc == SQLITE_OK, let handle else {
            let detail = handle.map { String(cString: sqlite3_errmsg($0)) } ?? url.lastPathComponent
            sqlite3_close(handle)
            throw ProjectFileError(detail)
        }
        db = handle
        try run("PRAGMA trusted_schema=OFF")
        if create {
            try run("PRAGMA journal_mode=DELETE")
            try run("PRAGMA application_id=\(Self.formatID)")
            try run("PRAGMA user_version=1")
            try run("CREATE TABLE manifest (key TEXT PRIMARY KEY, json BLOB NOT NULL)")
            try run("CREATE TABLE assets (path TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(path,part))")
        } else {
            guard try number("PRAGMA application_id") == Self.formatID,
                  try number("PRAGMA user_version") == 1 else {
                throw ProjectFileError("无法识别此 Film Scene 文件或格式版本。")
            }
        }
    }

    deinit { sqlite3_close(db) }

    private var failure: ProjectFileError {
        ProjectFileError(String(cString: sqlite3_errmsg(db)), isReadOnly: sqlite3_errcode(db) == SQLITE_READONLY)
    }

    func run(_ sql: String, _ values: [Value] = [], row: ((OpaquePointer) throws -> Void)? = nil) throws {
        var raw: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &raw, nil) == SQLITE_OK, let stmt = raw else { throw failure }
        defer { sqlite3_finalize(stmt) }
        for (offset, value) in values.enumerated() {
            let index = Int32(offset + 1)
            let rc: Int32
            switch value {
            case .text(let s): rc = sqlite3_bind_text(stmt, index, s, -1, Self.transient)
            case .integer(let i): rc = sqlite3_bind_int64(stmt, index, i)
            case .blob(let data):
                rc = data.isEmpty ? sqlite3_bind_zeroblob(stmt, index, 0) : data.withUnsafeBytes {
                    sqlite3_bind_blob64(stmt, index, $0.baseAddress, UInt64($0.count), Self.transient)
                }
            }
            guard rc == SQLITE_OK else { throw failure }
        }
        while true {
            switch sqlite3_step(stmt) {
            case SQLITE_ROW: try row?(stmt)
            case SQLITE_DONE: return
            default: throw failure
            }
        }
    }

    private func number(_ sql: String) throws -> Int {
        var result = 0
        try run(sql) { result = Int(sqlite3_column_int64($0, 0)) }
        return result
    }

    func transaction<T>(write: Bool = true, _ body: () throws -> T) throws -> T {
        try run(write ? "BEGIN IMMEDIATE" : "BEGIN")
        do {
            let value = try body()
            try run("COMMIT")
            return value
        } catch {
            try? run("ROLLBACK")
            throw error
        }
    }

    private func data(_ stmt: OpaquePointer, _ column: Int32) -> Data {
        guard let bytes = sqlite3_column_blob(stmt, column) else { return Data() }
        return Data(bytes: bytes, count: Int(sqlite3_column_bytes(stmt, column)))
    }

    func manifest() throws -> [String: Data] {
        var records = [String: Data]()
        try run("SELECT key,json FROM manifest") { stmt in
            records[String(cString: sqlite3_column_text(stmt, 0))] = self.data(stmt, 1)
        }
        return records
    }

    /// Read the project header and verify the required tables without loading session or asset data.
    func projectHeader() throws -> (json: Data, sessionKeys: Set<String>) {
        try transaction(write: false) {
            var json: Data?
            try run("SELECT json FROM manifest WHERE key='project'") { json = self.data($0, 0) }
            guard let json else { throw CocoaError(.fileReadCorruptFile) }
            try run("SELECT path,part,bytes FROM assets LIMIT 0")
            var keys = Set<String>()
            try run("SELECT key FROM manifest WHERE key<>'project'") { statement in
                guard let bytes = sqlite3_column_text(statement, 0) else { throw CocoaError(.fileReadCorruptFile) }
                keys.insert(String(cString: bytes))
            }
            return (json, keys)
        }
    }

    func set(_ key: String, _ json: Data) throws {
        try run("INSERT INTO manifest VALUES (?,?) ON CONFLICT(key) DO UPDATE SET json=excluded.json",
                [.text(key), .blob(json)])
    }

    // A file without this table predates write revisions. Opening it is
    // read-only. Its first successful save creates the row atomically.
    struct SaveRevision: Equatable {
        let id: UUID
        let hasWorkspace: Bool
    }

    // Values are connection-local. Hold this exact connection idle (no
    // transaction or lock) until the next save, backup or copy.
    struct Observation {
        private let archive: ProjectArchive
        private let version: Int

        init(_ archive: ProjectArchive) throws {
            self.archive = archive
            version = try archive.number("PRAGMA data_version")
        }

        func isCurrent() throws -> Bool {
            var moved: Int32 = 0
            let result = sqlite3_file_control(archive.db, "main", SQLITE_FCNTL_HAS_MOVED, &moved)
            guard result == SQLITE_OK, moved == 0 else { return false }
            return try archive.number("PRAGMA data_version") == version
        }
    }

    func saveRevision() throws -> SaveRevision? {
        guard try number("SELECT count(*) FROM sqlite_master WHERE name='save_revision'") > 0 else { return nil }
        var result: SaveRevision?
        try run("SELECT token,workspace FROM save_revision WHERE id=1") { stmt in
            guard let text = sqlite3_column_text(stmt, 0),
                  let id = UUID(uuidString:String(cString:text)),
                  sqlite3_column_type(stmt, 1) == SQLITE_INTEGER,
                  (0...1).contains(sqlite3_column_int64(stmt, 1)) else { throw CocoaError(.fileReadCorruptFile) }
            result = SaveRevision(id:id, hasWorkspace:sqlite3_column_int64(stmt, 1) == 1)
        }
        guard let result else { throw CocoaError(.fileReadCorruptFile) }
        return result
    }

    func setSaveRevision(_ revision: SaveRevision) throws {
        try run("CREATE TABLE IF NOT EXISTS save_revision (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL, workspace INTEGER NOT NULL)")
        try run("INSERT OR REPLACE INTO save_revision(id,token,workspace) VALUES (1,?,?)",
                [.text(revision.id.uuidString), .integer(revision.hasWorkspace ? 1 : 0)])
    }

    // The (path, part) index covers this query. Do not read the ZIP blobs
    // just to distinguish a legacy document from a damaged workspace.
    func partCount(_ path: String) throws -> Int64 {
        var count: Int64 = 0
        try run("SELECT part FROM assets WHERE path=? ORDER BY part", [.text(path)]) { stmt in
            guard sqlite3_column_type(stmt, 0) == SQLITE_INTEGER,
                  sqlite3_column_int64(stmt, 0) == count else { throw ProjectFileError("素材分块损坏：\(path)") }
            count += 1
        }
        return count
    }

    func contains(_ path: String) throws -> Bool {
        try partCount(path) > 0
    }

    // Parts allow large files to stream without depending on SQLite's per-value size limit.
    func insert(_ path: String, from url: URL) throws {
        let input = try FileHandle(forReadingFrom: url)
        defer { try? input.close() }
        var part: Int64 = 0
        while true {
            let bytes = try input.read(upToCount: 1 << 20) ?? Data()
            if bytes.isEmpty && part > 0 { break }
            try run("INSERT INTO assets VALUES (?,?,?)", [.text(path), .integer(part), .blob(bytes)])
            if bytes.isEmpty { break }
            part += 1
        }
    }

    func upsert(path: String, part: Int64, bytes: Data) throws {
        try run("""
            INSERT INTO assets(path,part,bytes) VALUES (?,?,?)
            ON CONFLICT(path,part) DO UPDATE SET bytes=excluded.bytes WHERE bytes<>excluded.bytes
            """, [.text(path), .integer(part), .blob(bytes)])
    }

    /// ProjectArchive concatenates consecutive parts without interpreting their
    /// sizes. Keep fflate's timestamped local headers in their own rows so that
    /// repacking a ZIP leaves the large media blobs untouched.
    func replaceWorkspace(_ workspace: String, from upload: URL) throws {
        let input = try FileHandle(forReadingFrom: upload)
        defer { try? input.close() }
        let size = try input.seekToEnd()
        guard size > 0 else { throw CocoaError(.fileReadCorruptFile) }
        try input.seek(toOffset: 0)
        var remaining = Int64(size), part: Int64 = 0
        // Remember the part occupied by each ZIP member before a deletion.
        // Empty parts concatenate to zero bytes and keep later media aligned.
        var previous = [Data: Int64]()
        try run("""
            SELECT h.part,n.bytes FROM assets AS h JOIN assets AS n
              ON n.path=h.path AND n.part=h.part+1
            WHERE h.path=? AND length(h.bytes)=30 AND substr(h.bytes,1,4)=x'504b0304'
              AND length(n.bytes) BETWEEN 1 AND 131070
              AND h.part BETWEEN 0 AND (SELECT count(*) FROM assets WHERE path=?)
            """, [.text(workspace), .text(workspace)]) { row in
            if let value = sqlite3_column_blob(row, 1) {
                previous[Data(bytes: value, count: Int(sqlite3_column_bytes(row, 1)))] = sqlite3_column_int64(row, 0)
            }
        }
        func append(_ data: Data) throws {
            try upsert(path: workspace, part: part, bytes: data)
            part += 1
            remaining -= Int64(data.count)
        }
        func copy(_ length: Int64) throws {
            var left = length
            while left > 0 {
                let count = Int(min(1 << 20, left))
                guard let bytes = try input.read(upToCount: count), bytes.count == count else {
                    throw CocoaError(.fileReadCorruptFile)
                }
                try append(bytes)
                left -= Int64(count)
            }
        }
        // The manifest also contains inline base64 EXR and confidence maps.
        // A change to an earlier caption must not shift every later media part.
        // Partition by long quoted byte runs without parsing or rewriting JSON.
        func copyManifest(_ length: Int64) throws {
            let offset = Int(try input.offset())
            guard let mapped = try? Data(contentsOf: upload, options: .alwaysMapped),
                  offset <= mapped.count, length <= mapped.count - offset else {
                return try copy(length)
            }
            try mapped.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
                guard let start = bytes.baseAddress?.advanced(by: offset) else { return try copy(length) }
                var cursor = 0, written = 0
                while cursor < length,
                      let quote = memchr(start.advanced(by: cursor), 34, Int(length) - cursor) {
                    let end = start.distance(to: UnsafeRawPointer(quote))
                    if end - cursor >= 4096 {
                        try copy(Int64(cursor - written))
                        try copy(Int64(end - cursor))
                        written = end
                    }
                    cursor = end + 1
                }
                try copy(length - Int64(written))
            }
        }
        // Only preserve holes for a subsequence of the old members. Anchoring
        // to old indices across reorders would grow a new gap on every save.
        var members = [(header: Data, name: Data, length: Int64, manifest: Bool)]()
        var offset: Int64 = 0, lastStart: Int64 = -1
        while Int64(size) - offset >= 30 {
            try input.seek(toOffset: UInt64(offset))
            guard let header = try input.read(upToCount: 30), header.count == 30 else { throw CocoaError(.fileReadCorruptFile) }
            func field<T: FixedWidthInteger>(_ offset: Int) -> T {
                header.withUnsafeBytes { T(littleEndian: $0.loadUnaligned(fromByteOffset: offset, as: T.self)) }
            }
            let magic: UInt32 = field(0), flags: UInt16 = field(6), length: UInt32 = field(18)
            let filename: UInt16 = field(26), extra: UInt16 = field(28)
            let tail = Int64(filename) + Int64(extra)
            guard magic == 0x04034b50, flags & 8 == 0, tail > 0, 30 + tail + Int64(length) <= Int64(size) - offset else { break }
            guard let name = try input.read(upToCount: Int(tail)), name.count == tail else {
                throw CocoaError(.fileReadCorruptFile)
            }
            if let start = previous[name], start > lastStart { lastStart = start }
            else { previous.removeAll() }
            let method: UInt16 = field(8)
            let manifest = method == 0 && name.prefix(Int(filename)) == Data("manifest.json".utf8)
            members.append((header, name, Int64(length), manifest))
            offset += 30 + tail + Int64(length)
        }
        for member in members {
            if let start = previous[member.name] {
                while part < start { try append(Data()) }
            }
            try append(member.header)
            try append(member.name)
            try input.seek(toOffset: size - UInt64(remaining))
            if member.manifest { try copyManifest(member.length) }
            else { try copy(member.length) }
        }
        // Central directory or unfamiliar ZIP layout. Preserve all bytes.
        try input.seek(toOffset: size - UInt64(remaining))
        try copy(remaining)
        try run("DELETE FROM assets WHERE path=? AND part>=?", [.text(workspace), .integer(part)])
    }

    func replace(_ path: String, bytes: Data) throws {
        try run("DELETE FROM assets WHERE path=? AND part>0", [.text(path)])
        try upsert(path: path, part: 0, bytes: bytes)
    }

    func extract(_ path: String, to url: URL) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let tmp = url.deletingLastPathComponent().appendingPathComponent(UUID().uuidString)
        try Data().write(to: tmp, options: .withoutOverwriting)
        defer { try? fm.removeItem(at: tmp) }
        let out = try FileHandle(forWritingTo: tmp)
        var count: Int64 = 0
        try run("SELECT part,bytes FROM assets WHERE path=? ORDER BY part", [.text(path)]) { stmt in
            guard sqlite3_column_int64(stmt, 0) == count else { throw ProjectFileError("素材分块损坏：\(path)") }
            try out.write(contentsOf: self.data(stmt, 1))
            count += 1
        }
        try out.close()
        guard count > 0 else { throw ProjectFileError("缺少素材：\(path)") }
        try fm.moveItem(at: tmp, to: url)
    }

    func copy(into destination: ProjectArchive) throws {
        guard let backup = sqlite3_backup_init(destination.db, "main", db, "main") else { throw destination.failure }
        let step = sqlite3_backup_step(backup, -1)
        let finish = sqlite3_backup_finish(backup)
        guard step == SQLITE_DONE, finish == SQLITE_OK else { throw destination.failure }
    }
}
