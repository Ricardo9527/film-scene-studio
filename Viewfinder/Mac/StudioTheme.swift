import SwiftUI

/// Film Scene workspace palette: neutral graphite in the Final Cut manner.
/// Only three functional colours exist, each with one meaning:
/// `select` marks a selection, `tally` marks work being generated, `go` fills the primary action.
enum StudioTheme {
    private static func hex(_ value: UInt32) -> Color {
        Color(red: Double(value >> 16 & 255) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }

    // MARK: - Graphite ladder

    static let seam = hex(0x0B0B0C)        // Dark seams between panes
    static let surround = hex(0x141415)    // Behind the viewer image
    static let well = hex(0x151516)        // Recessed fields: FOV strip, meters
    static let pane = hex(0x1F1F21)        // Pane body
    static let pane2 = hex(0x262628)       // Sections and controls inside a pane
    static let pane3 = hex(0x303033)       // Hover and pressed
    static let bar = hex(0x29292B)         // Window toolbar
    static let footer = hex(0x1B1B1D)      // Fixed action footer

    // MARK: - Text

    static let text1 = hex(0xECECEC)
    static let text2 = hex(0xA3A3A6)
    static let text3 = hex(0x6E6E72)
    static let text4 = hex(0x4C4C50)

    // MARK: - Functional colours

    static let select = hex(0xF2C230)      // Selected item, nothing else
    static let tally = hex(0xFF3B30)       // Generating / recording, nothing else
    static let go = hex(0xEDEDED)          // Primary action fill
    static let goText = hex(0x111111)
    /// Errors and stale data. Kept as the system warning hue, never decorative.
    static let warning = Color.orange
    /// Text of a destructive menu row; the same red as a `role: .destructive` button.
    static let destructive = Color(nsColor: .systemRed)
    /// Reference coverage meter only: below the suggested 12 references, and at or above it.
    static let coverageLow = Color.orange
    static let coverageReady = Color.green

    // MARK: - Legacy surface names, mapped onto the graphite ladder

    static let canvas = surround
    static let deck = pane
    static let inspector = pane
    static let panel = pane2
    static let control = pane2
    static let controlHover = pane3
    static let hud = pane.opacity(0.94)
    static let popover = hex(0x232325).opacity(0.98)

    // MARK: - Hairlines

    static let divider = Color.white.opacity(0.07)
    static let subtleDivider = Color.white.opacity(0.06)
    static let border = Color.white.opacity(0.12)
    static let borderHover = Color.white.opacity(0.24)
    /// Keyboard focus and an active drag on a field.
    static let focus = Color.white.opacity(0.50)

    // MARK: - Washes over graphite

    static let wash = Color.white.opacity(0.035)    // Resting fill of a flat control
    static let hover = Color.white.opacity(0.06)    // Pointer over a control
    static let active = Color.white.opacity(0.10)   // Pressed or open, never a selection
    static let field = hex(0x0E0E0F)                // Text entry well
    static let meter = hex(0x5E5E60)                // Filled part of a meter
    static let playhead = Color.white.opacity(0.92)
    static let switchOn = Color.white.opacity(0.62)
    static let knobOff = hex(0x999999)

    // MARK: - Over images

    static let image = Color.black                  // Letterbox behind a photo or video frame
    static let onImage = Color.white                // Glyphs drawn over a photo
    static let scrim = Color.black.opacity(0.55)    // Backing behind text on a photo
    static let scrimLight = Color.black.opacity(0.28)
    static let shadow = Color.black.opacity(0.40)

    // MARK: - Text on the light primary fill

    static let goText2 = hex(0x545454)
    static let goText3 = hex(0x787878)

    // MARK: - Tools on the home page and export overlays

    /// Identity colour of each workspace on the home page. Viewfinder uses the neutral primary fill.
    static func tool(_ tool: ToolKind) -> Color {
        switch tool {
        case .viewfinder: return go
        case .chisel: return hex(0x2BA88A)
        case .relight: return hex(0xC79929)
        case .splatToMesh: return hex(0xBD4D70)
        }
    }

    /// Glyph drawn on a tool's identity fill: dark on the light Viewfinder fill, white on the hues.
    static func onTool(_ tool: ToolKind) -> Color { tool == .viewfinder ? goText : onImage }

    /// CoreGraphics colours for the camera diagram burnt into exported video.
    enum Export {
        static let diagram = CGColor(red: 0.078, green: 0.078, blue: 0.082, alpha: 1)
        static let diagramInset = CGColor(red: 0.078, green: 0.078, blue: 0.082, alpha: 0.88)
        static let path = CGColor(gray: 0.64, alpha: 1)
        static let camera = CGColor(gray: 1, alpha: 1)
    }

    /// Categorical hues for usage charts, one per billing task. Data colours only, never chrome.
    static func chart(_ rgb: Int) -> Color { hex(UInt32(rgb)) }
    static let chartOther = hex(0x9E9E9E)
}

extension View {
    /// Flat strip floating over the viewer.
    func studioHudBar(radius: CGFloat = 7) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return self
            .background(StudioTheme.hud, in: shape)
            .clipShape(shape)
            .overlay {
                shape.strokeBorder(StudioTheme.border, lineWidth: 0.5)
                    .allowsHitTesting(false)
            }
    }

    /// Flat matte popover / modal container.
    func studioPopoverSurface(radius: CGFloat = 10) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return self
            .background(StudioTheme.popover, in: shape)
            .clipShape(shape)
            .overlay {
                shape.strokeBorder(Color.white.opacity(0.12), lineWidth: 0.5)
                    .allowsHitTesting(false)
            }
            .shadow(color: .black.opacity(0.45), radius: 18, y: 10)
    }
}

extension ToolKind {
    var accentColor: Color { StudioTheme.tool(self) }
}

enum DockStyle {
    static let border = StudioTheme.border
    static let actionHeight: CGFloat = 36
}

extension View {
    /// Primary action: light solid fill. Secondary: graphite with a hairline.
    @ViewBuilder
    func generationAction(filled:Bool = true) -> some View {
        let shape = RoundedRectangle(cornerRadius:7,style:.continuous)
        if filled {
            self.font(.system(size:13,weight:.semibold)).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.85)
                .frame(height:DockStyle.actionHeight)
                .foregroundStyle(StudioTheme.goText)
                .background(StudioTheme.go, in: shape)
                .clipShape(shape)
                .contentShape(shape)
        } else {
            self.font(.system(size:12,weight:.medium)).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.85)
                .frame(height:DockStyle.actionHeight)
                .foregroundStyle(StudioTheme.text1)
                .background(StudioTheme.pane3, in: shape)
                .clipShape(shape)
                .overlay { shape.strokeBorder(StudioTheme.border, lineWidth: 0.5).allowsHitTesting(false) }
                .contentShape(shape)
        }
    }
}
