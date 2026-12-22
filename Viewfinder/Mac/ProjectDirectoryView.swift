import AppKit
import SwiftUI

struct DirectoryRow: View {
    let directory: URL
    let title: String
    let select: (URL) -> Void

    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: "folder.fill").foregroundStyle(.secondary)
            Text(verbatim: (directory.path as NSString).abbreviatingWithTildeInPath)
                .lineLimit(1).truncationMode(.middle)
                .help(directory.path)
                .accessibilityLabel(directory.path)
            Spacer(minLength: 4)
            Button("更改…") {
                let panel = NSOpenPanel()
                panel.title = title
                panel.prompt = "选择"
                panel.canChooseFiles = false
                panel.canChooseDirectories = true
                panel.canCreateDirectories = true
                panel.allowsMultipleSelection = false
                if FileManager.default.fileExists(atPath: directory.path) { panel.directoryURL = directory }
                if panel.runModal() == .OK, let url = panel.url { select(url) }
            }
        }
        .font(.system(size: 13))
        .padding(12)
        .background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(.white.opacity(0.09), lineWidth: 0.5) }
    }
}

#if !STUDIO_APP
struct NewProjectSheet: View {
    @ObservedObject var store: AppStore
    @State private var name = ""
    @State private var location: URL?
    @State private var error: String?
    @FocusState private var editingName: Bool
    @Environment(\.dismiss) private var dismiss

    private var directory: URL { location ?? store.projectDirectory }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("新建项目").font(.system(size: 17, weight: .semibold))
            VStack(alignment: .leading, spacing: 7) {
                Text("项目名称").font(.callout).foregroundStyle(.secondary)
                TextField("输入项目名称", text: $name)
                    .accessibilityLabel("项目名称")
                    .textFieldStyle(.roundedBorder).controlSize(.large)
                    .focused($editingName)
                    .onChange(of: name) { _, _ in error = nil }
            }
            VStack(alignment: .leading, spacing: 7) {
                Text("保存位置").font(.callout).foregroundStyle(.secondary)
                DirectoryRow(directory: directory, title: "选择本次保存位置") { chosen in
                    location = chosen
                    error = nil
                    editingName = true
                }
            }
            if let message = error ?? (location == nil ? store.projectDirectoryIssue : nil) {
                Label(message, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.orange).font(.callout).fixedSize(horizontal: false, vertical: true)
            }
            HStack {
                Spacer()
                Button("取消") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("创建") {
                    do {
                        try store.createProject(named: name, in: directory)
                        dismiss()
                    } catch {
                        self.error = error.localizedDescription
                        editingName = true
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(22).frame(width: 448)
        .preferredColorScheme(.dark)
        .onAppear { editingName = true }
    }
}
#endif
