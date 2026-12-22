import Foundation

/// Only idempotent reads enter this queue. A 429 suspends admission across the
/// entire session, including previously queued requests and retries.
actor AtlasReadPool {
    static let shared = AtlasReadPool()
    private let deadlineFile: URL?
    private var deadline = Date.distantPast
    private var wakeup: Task<Void,Never>?
    private var queue = [(id:UUID,priority:Bool,continuation:CheckedContinuation<Void,Error>)]()
    private var servedPriority = false
    private var active = 0
    private static let initialWindow = 8 // Atlas CLI starting concurrency.
    private var window = initialWindow
    private var successes = 0
    private var backoff:TimeInterval = 1

    init(deadlineFile: URL? = nil) {
        self.deadlineFile = deadlineFile
        if let deadlineFile, let data = try? Data(contentsOf:deadlineFile),
           let saved = try? JSONDecoder().decode(Date.self,from:data) {
            deadline = saved
        }
    }

    var retryAfter:TimeInterval { max(0,deadline.timeIntervalSinceNow) }

    static func retryDelay(_ header:String?, now:Date = Date()) -> TimeInterval? {
        guard let value = header?.trimmingCharacters(in:.whitespacesAndNewlines) else { return nil }
        if let seconds = TimeInterval(value), seconds.isFinite, seconds >= 0 { return seconds }
        let format = DateFormatter()
        format.locale = Locale(identifier:"en_US_POSIX")
        format.timeZone = TimeZone(secondsFromGMT:0)
        format.dateFormat = "EEE',' dd MMM yyyy HH':'mm':'ss z"
        return format.date(from:value).map { max(0,$0.timeIntervalSince(now)) }
    }

    private func pump() {
        guard !queue.isEmpty else {
            if active == 0 {
                // Discard growth after a burst, but keep the response to a throttle.
                window = min(window,Self.initialWindow)
                successes = 0
                servedPriority = false
            }
            return
        }
        let delay = retryAfter
        if delay > 0 {
            if wakeup == nil {
                wakeup = Task {
                    try? await Task.sleep(for:.seconds(delay))
                    wakeup = nil
                    pump()
                }
            }
            return
        }
        while active < window && !queue.isEmpty {
            active += 1
            // Retry early frames and consume freshly signed links promptly.
            // Alternate with ordinary work so repeated failures cannot starve it.
            let index = queue.firstIndex { $0.priority != servedPriority } ?? 0
            let next = queue.remove(at:index)
            servedPriority = next.priority
            next.continuation.resume()
        }
    }

    private func cancel(_ id:UUID) {
        if let index = queue.firstIndex(where:{ $0.id == id }) {
            queue.remove(at:index).continuation.resume(throwing:CancellationError())
        }
    }

    private func acquire(priority:Bool) async throws {
        try Task.checkCancellation()
        let id = UUID()
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                queue.append((id,priority,continuation))
                pump()
            }
        } onCancel: {
            Task { await self.cancel(id) }
        }
    }

    private func observe(_ http:HTTPURLResponse) {
        if http.statusCode == 429 {
            let now = Date()
            let delay = Self.retryDelay(http.value(forHTTPHeaderField:"Retry-After"),now:now)
                ?? Double.random(in:backoff...backoff*1.5)
            if deadline <= now {
                window = max(1,window/2)
                successes = 0
                servedPriority = false
                backoff = min(60,backoff*2)
            }
            let next = now.addingTimeInterval(delay)
            if next > deadline {
                deadline = next
                if let deadlineFile {
                    try? FileManager.default.createDirectory(at:deadlineFile.deletingLastPathComponent(),
                        withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
                    try? JSONEncoder().encode(next).write(to:deadlineFile,options:.atomic)
                }
            }
        } else if (200..<300).contains(http.statusCode), retryAfter == 0 {
            if queue.isEmpty || active < window {
                if active == 1 { backoff = 1 }
                return
            }
            successes += 1
            if successes >= window {
                successes = 0
                backoff = 1
                window += 1
            }
        }
    }

    func data(_ request:URLRequest, network:URLSession, priority:Bool = false) async throws -> (Data,URLResponse) {
        var urgent = priority
        var interruptions = 0
        while true {
            try await acquire(priority:urgent)
            do {
                defer { active -= 1; pump() }
                try Task.checkCancellation()
                let result = try await network.data(for:request)
                guard let http = result.1 as? HTTPURLResponse else { throw URLError(.badServerResponse) }
                observe(http)
                if http.statusCode != 429 { return result }
                interruptions = 0
            } catch let error as URLError where error.code == .timedOut || error.code == .networkConnectionLost {
                // Release the slot before backing off. A persistent outage
                // returns to the caller with all completed assets intact.
                guard interruptions < 3 else { throw error }
                let delay = Double(1 << interruptions) * Double.random(in:0.25...0.375)
                interruptions += 1
                try await Task.sleep(for:.seconds(delay))
            }
            urgent = true
        }
    }
}

/// Only an operation received over the authenticated Atlas connection supplies
/// links. Encoders deliberately omit these short-lived bearer URLs.
struct AtlasOutputLink {
    let url: URL?
    private enum Keys:String,CodingKey { case url,readUrl }
    init(from decoder:Decoder) throws {
        let values = try decoder.container(keyedBy:Keys.self)
        let raw = (try? values.decode(String.self,forKey:.url)) ?? (try? values.decode(String.self,forKey:.readUrl))
        url = raw.flatMap { URL(string:$0) }.flatMap { Self.valid($0) ? $0 : nil }
    }

    static func valid(_ url:URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.isEmpty == false && url.user == nil && url.password == nil
    }
}
