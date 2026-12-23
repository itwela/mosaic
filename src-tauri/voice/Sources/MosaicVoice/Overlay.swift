import AppKit
import SwiftUI
import MachO

/// The look of everything Voice floats over the screen. Mosaic sends its colours (the `look` command) whenever
/// the print or the theme changes, so the bubble and the cards always match the window. The last look is kept
/// for the next start. Colours arrive as in src/lib/prints.ts: press, link, paper.
final class Look: ObservableObject {
    static let shared = Look()
    @Published private(set) var press: UInt32 = 0x2F5FA6
    @Published private(set) var linkHex: UInt32 = 0x94B6EE
    @Published private(set) var paper: UInt32 = 0x090D15
    @Published private(set) var night = true

    var main: Color { Color(hex: press) }                                  // what you press
    var link: Color { Color(hex: linkHex) }                                // live marks: the voice bars, links
    var pane: Color { night ? Color(hex: Look.mix(paper, 0x22262D, 0.45)) : Color(hex: 0xF9FAFB) }
    var raise: Color { night ? Color(hex: Look.mix(paper, 0x4A505A, 0.5)) : Color(hex: 0xE4E8ED) }
    var line: Color { night ? Color(hex: 0xE2EAF8).opacity(0.16) : Color(hex: 0x141E30).opacity(0.16) }
    var ink: Color { Color(hex: night ? 0xEEF1F5 : 0x10151C) }
    var ink2: Color { Color(hex: night ? 0xB9C2CE : 0x353F4C) }

    static func mix(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        [16, 8, 0].reduce(UInt32(0)) { out, k in
            let x = Double((a >> UInt32(k)) & 0xFF), y = Double((b >> UInt32(k)) & 0xFF)
            return out | (UInt32((x + (y - x) * t).rounded()) << UInt32(k))
        }
    }

    private init() {
        Look.loadFonts()
        if let kept = UserDefaults.standard.dictionary(forKey: "look") { set(kept, keep: false) }
    }

    func set(_ o: [String: Any], keep: Bool = true) {
        func hex(_ k: String) -> UInt32? { (o[k] as? String).flatMap { UInt32($0.replacingOccurrences(of: "#", with: ""), radix: 16) } }
        guard let m = hex("press"), let l = hex("link"), let p = hex("paper"), let n = o["night"] as? Bool else { return }
        press = m; linkHex = l; paper = p; night = n
        if keep { UserDefaults.standard.set(["press": o["press"]!, "link": o["link"]!, "paper": o["paper"]!, "night": n], forKey: "look") }
    }

    /// Ranade, the app's reading face, travels inside the helper (see Package.swift).
    private static func loadFonts() {
        for name in ["__ranade_m", "__ranade_b"] {
            var size: UInt = 0
            guard let at = getsectiondata(#dsohandle.assumingMemoryBound(to: mach_header_64.self), "__TEXT", name, &size),
                  let data = CGDataProvider(data: Data(bytes: at, count: Int(size)) as CFData), let font = CGFont(data) else { continue }
            CTFontManagerRegisterGraphicsFont(font, nil)
        }
    }
}

extension Font {
    static func ranade(_ size: CGFloat, bold: Bool = false) -> Font { .custom(bold ? "Ranade-Bold" : "Ranade-Medium", fixedSize: size) }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// The small round "on" mark.
struct Dot: View {
    var color: Color
    var body: some View { Circle().fill(color).frame(width: 9, height: 9) }
}

/// A small round button inside the bubble.
struct RoundButton<Mark: View>: View {
    @ObservedObject private var look = Look.shared
    var fill: Color?
    var label: String
    var action: () -> Void
    @ViewBuilder var mark: () -> Mark
    var body: some View {
        Button(action: action) { mark().frame(width: 24, height: 24).background(Circle().fill(fill ?? look.raise)).contentShape(Circle()) }
            .buttonStyle(.plain).accessibilityLabel(label)
    }
}

enum BubbleMode: Equatable {
    case ready, listening, handsFree, writing, nothing
    case meeting(started: Date)
    /// The words are safe and can be copied. `pasted`: whether a text box had the cursor (nil: the app wouldn't say).
    case message(pasted: Bool?)
    case copied
}

final class BubbleModel: ObservableObject {
    @Published var mode: BubbleMode = .ready
    @Published var levels: [Double] = Array(repeating: 0.1, count: 14)
    @Published var hovering = false
    /// The last thing you said, kept until you say something else (in memory only).
    @Published var last: String?
    var onCopy: (() -> Void)?
    var onDismiss: (() -> Void)?
    var onCancel: (() -> Void)?
    var onStop: (() -> Void)?
    var onStopMeeting: (() -> Void)?

    func push(level: Float) {
        var l = levels
        l.removeFirst()
        l.append(Double(level))
        levels = l
    }
}

struct Pill<Content: View>: View {
    @ObservedObject private var look = Look.shared
    var height: CGFloat = 38
    @ViewBuilder var content: () -> Content
    var body: some View {
        content()
            .padding(.horizontal, 10)
            .frame(height: height)
            .background(Capsule().fill(look.pane))
            .overlay(Capsule().strokeBorder(look.line, lineWidth: 1))
            .padding(4)
    }
}

/// Your voice as a row of rounded bars.
struct VoiceBars: View {
    @ObservedObject private var look = Look.shared
    var levels: [Double]
    var body: some View {
        HStack(alignment: .center, spacing: 3) {
            ForEach(levels.indices, id: \.self) { i in
                Capsule().fill(look.link).opacity(0.45 + 0.55 * min(1, levels[i] * 1.6)).frame(width: 4, height: 4 + 20 * min(1, levels[i]))
            }
        }
        .frame(height: 26)
        .animation(.easeOut(duration: 0.08), value: levels)
    }
}

/// Mosaic is writing it down: a light passes along the bars.
struct WritingBars: View {
    @ObservedObject private var look = Look.shared
    var body: some View {
        TimelineView(.animation) { ctx in
            let t = ctx.date.timeIntervalSinceReferenceDate
            HStack(spacing: 4) {
                ForEach(0..<8, id: \.self) { i in
                    let d = abs(Double(i) - (sin(t * 2.4) * 0.5 + 0.5) * 7)
                    Circle().fill(look.link).opacity(max(0.25, 1 - d / 3.5)).frame(width: 6, height: 6)
                }
            }
        }
    }
}

struct BubbleView: View {
    @ObservedObject var model: BubbleModel
    @ObservedObject private var look = Look.shared
    var body: some View {
        Group {
            switch model.mode {
            case .ready:
                Pill(height: model.hovering ? 24 : 14) {
                    if model.hovering {
                        HStack(spacing: 10) {
                            Text("Hold fn to talk").font(.ranade(12)).foregroundStyle(look.ink)
                            if model.last != nil {
                                Button(action: { model.onCopy?() }) {
                                    Text("Copy last message").font(.ranade(12, bold: true)).foregroundStyle(look.link).frame(height: 24).contentShape(Rectangle())
                                }.buttonStyle(.plain)
                            }
                        }
                    } else {
                        HStack(spacing: 4) { ForEach(0..<5, id: \.self) { _ in Circle().fill(look.link).opacity(0.7).frame(width: 4, height: 4) } }
                    }
                }
            case .listening:
                Pill { VoiceBars(levels: model.levels).padding(.horizontal, 8) }
            case .handsFree:
                Pill {
                    HStack(spacing: 10) {
                        RoundButton(label: "Cancel", action: { model.onCancel?() }) { Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(look.ink2) }
                        VoiceBars(levels: model.levels)
                        RoundButton(fill: look.main, label: "Finish", action: { model.onStop?() }) { Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white) }
                    }
                }
            case .writing:
                Pill { WritingBars().padding(.horizontal, 8) }
            case .nothing:
                Pill { Text("Didn’t catch that").font(.ranade(13.5)).foregroundStyle(look.ink).padding(.horizontal, 6) }
            case .message(let pasted):
                Pill {
                    HStack(spacing: 10) {
                        RoundButton(label: "Close", action: { model.onDismiss?() }) { Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(look.ink2) }
                        Text(pasted == true ? "Pasted" : "Got your message").font(.ranade(13.5)).foregroundStyle(look.ink)
                        Button(action: { model.onCopy?() }) {
                            HStack(spacing: 5) {
                                Image(systemName: "doc.on.doc").font(.system(size: 11, weight: .semibold))
                                Text("Copy").font(.ranade(13.5, bold: true))
                            }
                            .foregroundStyle(pasted == true ? look.ink : .white)
                            .padding(.horizontal, 12).frame(height: 26)
                            .background(Capsule().fill(pasted == true ? look.raise : look.main)).contentShape(Capsule())
                        }.buttonStyle(.plain).accessibilityLabel("Copy your message")
                    }.padding(.horizontal, -3)
                }
            case .copied:
                Pill { Text("Copied. Paste it anywhere.").font(.ranade(13.5)).foregroundStyle(look.ink).padding(.horizontal, 6) }
            case .meeting(let started):
                Pill {
                    HStack(spacing: 10) {
                        Dot(color: look.link)
                        TimelineView(.periodic(from: .now, by: 1)) { ctx in
                            let s = max(0, Int(ctx.date.timeIntervalSince(started)))
                            Text("Taking notes  \(s / 60):\(String(format: "%02d", s % 60))")
                                .font(.ranade(13.5)).foregroundStyle(look.ink).monospacedDigit()
                        }
                        VoiceBars(levels: Array(model.levels.suffix(5)))
                        RoundButton(label: "Stop taking notes", action: { model.onStopMeeting?() }) { RoundedRectangle(cornerRadius: 2).fill(look.ink).frame(width: 8, height: 8) }
                    }.padding(.leading, 4)
                }
            }
        }
        .onHover { model.hovering = $0 }
        .fixedSize()
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }
}

/// A floating panel that never takes focus from the app you're typing in.
final class FloatingPanel: NSPanel {
    init(size: NSSize) {
        super.init(contentRect: NSRect(origin: .zero, size: size),
                   styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isFloatingPanel = true
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        backgroundColor = .clear
        isOpaque = false
        hasShadow = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
    }
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class Bubble {
    let model = BubbleModel()
    private let panel = FloatingPanel(size: NSSize(width: 320, height: 56))
    private var hideNothing: DispatchWorkItem?

    init() {
        panel.contentView = NSHostingView(rootView: BubbleView(model: model))
        place()
        panel.orderFrontRegardless()
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in self?.place() }
    }

    /// Bottom centre of the screen the mouse is on, just above the Dock.
    func place() {
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
        guard let vf = screen?.visibleFrame else { return }
        panel.setFrameOrigin(NSPoint(x: vf.midX - panel.frame.width / 2, y: vf.minY + 10))
    }

    func set(_ mode: BubbleMode) {
        DispatchQueue.main.async { [self] in
            hideNothing?.cancel()
            if mode == .listening || mode == .handsFree { place(); model.levels = Array(repeating: 0.1, count: 14) }
            model.mode = mode
            switch mode {
            case .nothing: rest(after: 2)
            case .copied: rest(after: 2.5)
            case .message(pasted: .some(true)): rest(after: 6)
            case .message(pasted: .none): rest(after: 20)
            default: break // a message with nowhere to go waits until you copy it, close it or talk again
            }
        }
    }

    /// Back to the small resting pill, but never out from under the pointer.
    private func rest(after seconds: TimeInterval) {
        let w = DispatchWorkItem { [weak self] in
            guard let self else { return }
            if self.model.hovering, case .message = self.model.mode { self.rest(after: 2) } else { self.model.mode = .ready }
        }
        hideNothing = w
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: w)
    }
}

// MARK: - Meeting cards (top right)

struct CardView: View {
    @ObservedObject private var look = Look.shared
    var title: String
    var line: String
    var primary: String
    var secondary: String?
    var onPrimary: () -> Void = {}
    var onSecondary: () -> Void = {}
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 10) {
                Text(title).font(.ranade(15, bold: true)).foregroundStyle(look.ink).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                RoundButton(fill: .clear, label: "Close", action: onSecondary) { Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(look.ink2) }
                    .padding(.top, -3).padding(.trailing, -6)
            }
            Text(line).font(.ranade(13.5)).foregroundStyle(look.ink2).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                Button(action: onPrimary) {
                    Text(primary).font(.ranade(13.5, bold: true)).foregroundStyle(.white)
                        .padding(.horizontal, 14).frame(height: 32).background(RoundedRectangle(cornerRadius: 9).fill(look.main))
                }.buttonStyle(.plain)
                if let secondary {
                    Button(action: onSecondary) {
                        Text(secondary).font(.ranade(13.5)).foregroundStyle(look.ink)
                            .padding(.horizontal, 14).frame(height: 32).background(RoundedRectangle(cornerRadius: 9).fill(look.raise))
                    }.buttonStyle(.plain)
                }
            }.padding(.top, 10)
        }
        .padding(18)
        .frame(width: 340, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(look.pane))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(look.line))
        .padding(3)
        .fixedSize()
    }
}

/// `mosaic-voice --looks <file.png>` draws every state of the bubble and both cards, to check a look by eye.
@MainActor func drawLooks(to path: String) {
    func bubble(_ m: BubbleMode, hover: Bool = false, last: String? = nil) -> some View {
        let model = BubbleModel(); model.mode = m; model.hovering = hover; model.last = last
        model.levels = [0.1, 0.2, 0.5, 0.9, 0.6, 0.3, 0.7, 1, 0.5, 0.2, 0.4, 0.8, 0.3, 0.15]
        return BubbleView(model: model).frame(width: 320, height: 50)
    }
    let sheet = VStack(spacing: 6) {
        bubble(.ready); bubble(.ready, hover: true); bubble(.listening); bubble(.handsFree); bubble(.writing); bubble(.nothing)
        bubble(.message(pasted: false)); bubble(.message(pasted: true)); bubble(.copied); bubble(.ready, hover: true, last: "x")
        bubble(.meeting(started: Date().addingTimeInterval(-754)))
        CardView(title: "Zoom is using your mic", line: "Take notes for this meeting?", primary: "Take notes", secondary: "Not now")
        CardView(title: "Notes are ready", line: "Weekly check-in, 42 min", primary: "Open in Mosaic")
    }.padding(20).background(Color(hex: 0x7C8794))
    let r = ImageRenderer(content: sheet); r.scale = 2
    guard let cg = r.cgImage else { return }
    try? NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
}

final class Card {
    private var panel: FloatingPanel?
    private var autoHide: DispatchWorkItem?

    func show(_ view: CardView, hideAfter: TimeInterval?) {
        DispatchQueue.main.async { [self] in
            close()
            let host = NSHostingView(rootView: view)
            let size = host.fittingSize
            let p = FloatingPanel(size: size)
            p.contentView = host
            let vf = (NSScreen.main ?? NSScreen.screens[0]).visibleFrame
            p.setFrameOrigin(NSPoint(x: vf.maxX - size.width - 16, y: vf.maxY - size.height - 12))
            p.orderFrontRegardless()
            panel = p
            if let hideAfter {
                let w = DispatchWorkItem { [weak self] in self?.close() }
                autoHide = w
                DispatchQueue.main.asyncAfter(deadline: .now() + hideAfter, execute: w)
            }
        }
    }

    func close() {
        autoHide?.cancel()
        panel?.orderOut(nil)
        panel = nil
    }
}
