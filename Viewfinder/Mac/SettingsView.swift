import AppKit
import SwiftUI

struct AtlasAPISettingsTab: View {
    @ObservedObject var store: AppStore

    @State private var draftKey = ""
    @State private var revealKey = false
    @State private var connectionResult: AtlasAPIClient.ConnectionResult = .idle
    @State private var localNotice: String?
    @State private var showRemoveConfirm = false

    private var trimmedDraft: String {
        draftKey.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                Circle()
                    .fill(statusDotColor)
                    .frame(width: 8, height: 8)

                VStack(alignment: .leading, spacing: 2) {
                    Text(store.hasAPIKey ? "Atlas API Key 已配置" : "尚未配置 Atlas API Key")
                        .font(.system(size: 13, weight: .semibold))
                    if let source = store.keySource {
                        Text("当前来源：\(source.rawValue)")
                            .font(.system(size: 11.5))
                            .monospaced()
                            .foregroundStyle(StudioTheme.text2)
                    } else {
                        Text(store.keyReadError ?? "可先在本地取景，调用云端功能前再配置。")
                            .font(.system(size: 11.5))
                            .foregroundStyle(StudioTheme.text2)
                    }
                }
                Spacer()
                if store.keySource == .settings || store.keyReadError != nil {
                    Button("移除专用 Key", role: .destructive) {
                        showRemoveConfirm = true
                    }
                    .controlSize(.small)
                }
            }
            .padding(14)
            .background(StudioTheme.pane2, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .strokeBorder(StudioTheme.border, lineWidth: 0.5)
            )

            // Input & actions
            VStack(alignment: .leading, spacing: 8) {
                Text("项目 API Key")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(StudioTheme.text2)

                HStack(spacing: 8) {
                    Group {
                        if revealKey {
                            TextField("粘贴 World Labs Atlas 项目 Key", text: $draftKey)
                        } else {
                            SecureField("粘贴 World Labs Atlas 项目 Key", text: $draftKey)
                        }
                    }
                    .textFieldStyle(.plain)
                    .font(.system(size: 12, design: .monospaced))
                    .padding(.horizontal, 9).frame(height: 28)
                    .background(StudioTheme.field, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(StudioTheme.border, lineWidth: 0.5))

                    Button {
                        revealKey.toggle()
                    } label: {
                        Image(systemName: revealKey ? "eye.slash" : "eye")
                            .frame(width: 24)
                    }
                    .help(revealKey ? "隐藏 Key" : "显示 Key")
                }

                HStack(spacing: 10) {
                    Button {
                        saveDraftKey()
                    } label: {
                        Text(store.keySource == .settings ? "更新 Key" : "保存 Key")
                            .padding(.horizontal, 16).generationAction()
                    }
                    .buttonStyle(.plain)
                    .disabled(trimmedDraft.isEmpty).opacity(trimmedDraft.isEmpty ? 0.45 : 1)

                    let testable = !isTesting && trimmedDraft.isEmpty && store.hasAPIKey
                    Button {
                        Task { await testCurrentKey() }
                    } label: {
                        Text("测试连接").padding(.horizontal, 14).generationAction(filled: false)
                    }
                    .buttonStyle(.plain)
                    .disabled(!testable).opacity(testable ? 1 : 0.45)

                    Spacer()
                }
                .help("保存 Key 后可测试连接。")
                .padding(.top, 4)
            }

            // Feedback banner
            feedbackBanner

            Divider()

            // Security & billing notes
            VStack(alignment: .leading, spacing: 6) {
                Text("优先使用此处保存的专用 Key；未设置时自动读取 ~/.codex/secrets/atlas.env 中的 WLT_API_KEY。")
                    .font(.system(size: 11.5))
                    .foregroundStyle(StudioTheme.text2)

                HStack(spacing: 14) {
                    Link("获取 Atlas API Key", destination: URL(string: "https://atlas.worldlabs.ai/developers")!)
                    Link("账号、余额与计费说明", destination: URL(string: "https://docs.atlas.worldlabs.ai/billing")!)
                }
                .font(.system(size: 11.5))
                .foregroundStyle(StudioTheme.text1)
            }
        }
        .padding(22)
        .tint(StudioTheme.text1)
        .onAppear { store.refreshAPIKeyStatus() }
        .alert("移除 Film Scene 专用 Key？", isPresented: $showRemoveConfirm) {
            Button("取消", role: .cancel) {}
            Button("移除", role: .destructive) {
                removeStoredKey()
            }
        } message: {
            Text("移除 Film Scene 专用 Key 后，将自动使用 atlas.env 中可用的 WLT_API_KEY。")
        }
    }

    private var isTesting: Bool {
        if case .testing = connectionResult { return true }
        return false
    }

    private var statusDotColor: Color {
        switch connectionResult {
        case .success:
            return StudioTheme.text1
        case .failure:
            return StudioTheme.warning
        case .idle, .testing:
            return store.hasAPIKey ? StudioTheme.text1 : StudioTheme.text4
        }
    }

    @ViewBuilder
    private var feedbackBanner: some View {
        switch connectionResult {
        case .testing:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("正在测试与 Atlas 服务的连接…")
                    .font(.system(size: 12))
                    .foregroundStyle(StudioTheme.text2)
            }
        case .success(let message):
            Label(message, systemImage: "checkmark.circle.fill")
                .font(.system(size: 12))
                .foregroundStyle(StudioTheme.text1)
        case .failure(let message):
            Label(message, systemImage: "exclamationmark.triangle.fill")
                .font(.system(size: 12))
                .foregroundStyle(StudioTheme.warning)
        case .idle:
            if let localNotice {
                Label(localNotice, systemImage: "info.circle.fill")
                    .font(.system(size: 12))
                    .foregroundStyle(StudioTheme.text2)
            }
        }
    }

    private func saveDraftKey() {
        do {
            try AtlasKeyStore.local.saveKey(trimmedDraft)
            store.refreshAPIKeyStatus()
            revealKey = false
            draftKey = ""
            connectionResult = .idle
            localNotice = "已保存至本机。"
        } catch {
            connectionResult = .failure(error.localizedDescription)
        }
    }

    private func removeStoredKey() {
        do {
            try AtlasKeyStore.local.deleteKey()
            store.refreshAPIKeyStatus()
            revealKey = false
            draftKey = ""
            connectionResult = .idle
            localNotice = "已移除 Film Scene 专用 Key。"
        } catch {
            connectionResult = .failure(error.localizedDescription)
        }
    }

    private func testCurrentKey() async {
        localNotice = nil
        connectionResult = .testing
        connectionResult = await AtlasAPIClient.testConnection()
        store.refreshAPIKeyStatus()
    }
}
