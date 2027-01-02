// SCREEN-AGENT-01 P1: Girru's own macOS screen helper.
//
// One long-running process that the backend talks to over stdin/stdout, one JSON object per line.
// It reads the Accessibility tree of an app's front window as a short numbered list of things you can
// act on (buttons, links, fields), and acts on them by number. Acting by number through Accessibility
// is far faster and more exact than guessing pixel coordinates from a screenshot.
//
// Commands (all replies carry "ok"):
//   {"cmd":"ping"}
//   {"cmd":"apps"}                                      running apps with a window
//   {"cmd":"open","app":"Safari"}                       open or bring an app to the front
//   {"cmd":"open_url","url":"https://…","app":"Safari"} open a web address (app optional)
//   {"cmd":"elements","app":"Safari","max":120,"query":"search"}   numbered list of the front window
//   {"cmd":"press","id":7}                              press element #7
//   {"cmd":"set_text","id":3,"text":"…","submit":true}  put text in field #3, optionally press Return
//   {"cmd":"key","keys":"cmd+l"}                        a key or shortcut to the front app
//   {"cmd":"type","text":"…"}                           type text into whatever has focus
//   {"cmd":"scroll","amount":-5}                        scroll the front window (negative = down)
// Any acting command accepts "dry_run":true: it answers what it would do and does nothing.
//
// Never reads password fields (AXSecureTextField). Typed text is never written to any log.

import AppKit
import ApplicationServices
import Carbon.HIToolbox
import Foundation
import Security

setvbuf(stdout, nil, _IOLBF, 0)
let guarded = CommandLine.arguments.contains("--guarded")

// MARK: - Output

let replyLock = NSLock()
func reply(_ obj: [String: Any]) {
  replyLock.lock(); defer { replyLock.unlock() }
  guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
        let line = String(data: data, encoding: .utf8) else {
    print("{\"ok\":false,\"error\":\"Could not write the answer\"}")
    return
  }
  print(line)
}

func fail(_ message: String) { reply(["ok": false, "error": message]) }

/// Every event this helper makes carries this number, so the guard can tell it from a person's own input.
let girruEventMark: Int64 = 0x47_49_52_52_55
func girruEventSource() -> CGEventSource? {
  let source = CGEventSource(stateID: .hidSystemState)
  source?.userData = girruEventMark
  return source
}

// MARK: - Accessibility helpers

func attr(_ el: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(el, name as CFString, &value) == .success ? value : nil
}

func str(_ el: AXUIElement, _ name: String) -> String? {
  guard let v = attr(el, name) else { return nil }
  if let s = v as? String { return s.isEmpty ? nil : s }
  if let n = v as? NSNumber { return n.stringValue }
  return nil
}

func children(_ el: AXUIElement) -> [AXUIElement] {
  (attr(el, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

func frame(_ el: AXUIElement) -> CGRect? {
  guard let posRef = attr(el, kAXPositionAttribute), let sizeRef = attr(el, kAXSizeAttribute) else { return nil }
  var pos = CGPoint.zero, size = CGSize.zero
  guard CFGetTypeID(posRef) == AXValueGetTypeID(), CFGetTypeID(sizeRef) == AXValueGetTypeID() else { return nil }
  AXValueGetValue(posRef as! AXValue, .cgPoint, &pos)
  AXValueGetValue(sizeRef as! AXValue, .cgSize, &size)
  return CGRect(origin: pos, size: size)
}

func actions(_ el: AXUIElement) -> [String] {
  var names: CFArray?
  guard AXUIElementCopyActionNames(el, &names) == .success, let list = names as? [String] else { return [] }
  return list
}

let actionableRoles: Set<String> = [
  "AXButton", "AXLink", "AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXCheckBox",
  "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXTab", "AXDisclosureTriangle", "AXSlider",
  "AXMenuItem", "AXIncrementor", "AXCell",
]
let textRoles: Set<String> = ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox"]

/// The words a person would use for this element: its title, description, value or the text inside it.
func label(_ el: AXUIElement, role: String) -> String {
  for key in [kAXTitleAttribute, kAXDescriptionAttribute, "AXPlaceholderValue", kAXHelpAttribute] {
    if let s = str(el, key) { return s }
  }
  if !textRoles.contains(role), let s = str(el, kAXValueAttribute) { return s }
  // Links and cells often carry their words in a child static text.
  var found: [String] = []
  var queue = children(el)
  var steps = 0
  while !queue.isEmpty && steps < 40 && found.joined(separator: " ").count < 80 {
    let c = queue.removeFirst(); steps += 1
    if isSecure(c) { continue }
    if let s = str(c, kAXValueAttribute) ?? str(c, kAXTitleAttribute) ?? str(c, kAXDescriptionAttribute) { found.append(s) }
    queue.append(contentsOf: children(c))
  }
  return found.joined(separator: " ")
}

/// Password fields: native ones have the role, web ones (Safari, Chrome) only the subrole.
func isSecure(_ el: AXUIElement) -> Bool {
  str(el, kAXRoleAttribute) == "AXSecureTextField" || str(el, kAXSubroleAttribute) == "AXSecureTextField"
}

/// The element that has the keyboard right now, in any app.
func focusedElement() -> AXUIElement? {
  guard let f = attr(AXUIElementCreateSystemWide(), kAXFocusedUIElementAttribute),
        CFGetTypeID(f) == AXUIElementGetTypeID() else { return nil }
  return (f as! AXUIElement)
}

func clip(_ s: String, _ n: Int) -> String {
  let one = s.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
  return one.count > n ? String(one.prefix(n)) + "…" : one
}

// MARK: - Apps

func runningApp(named name: String?) -> NSRunningApplication? {
  guard let name = name, !name.isEmpty else { return NSWorkspace.shared.frontmostApplication }
  let lower = name.lowercased()
  return NSWorkspace.shared.runningApplications.first {
    ($0.localizedName?.lowercased() == lower) || ($0.bundleIdentifier?.lowercased() == lower)
  } ?? NSWorkspace.shared.runningApplications.first {
    ($0.localizedName?.lowercased().contains(lower) ?? false) && $0.activationPolicy == .regular
  }
}

/// Chrome and Electron apps build their web Accessibility tree only when asked.
func wakeWebAccessibility(_ app: AXUIElement) {
  AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
}

func frontWindow(_ app: AXUIElement) -> AXUIElement? {
  // Some apps answer with the app itself when they have no real window, so check the role.
  let isWindow = { (el: AXUIElement) in str(el, kAXRoleAttribute) == "AXWindow" }
  for name in [kAXFocusedWindowAttribute, kAXMainWindowAttribute] {
    if let w = attr(app, name), CFGetTypeID(w) == AXUIElementGetTypeID(), isWindow(w as! AXUIElement) {
      return (w as! AXUIElement)
    }
  }
  return ((attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []).first(where: isWindow)
}

// MARK: - Element table (kept between commands so "press 7" means the 7 from the last list)

struct Entry { let el: AXUIElement; let role: String; let label: String; let rect: CGRect; var full = "" }
var table: [Int: Entry] = [:]
var tableApp: String = ""

func listElements(appName: String?, max: Int, query: String?) {
  guard let running = runningApp(named: appName) else { return fail("That app is not open") }
  let app = AXUIElementCreateApplication(running.processIdentifier)
  wakeWebAccessibility(app)
  guard let window = frontWindow(app) else { return fail("\(running.localizedName ?? "The app") has no open window") }
  let winRect = frame(window) ?? .infinite
  let started = Date()
  var queue: [AXUIElement] = [window]
  var visited = 0
  var out: [[String: Any]] = []
  table = [:]
  tableApp = running.localizedName ?? ""
  let q = query?.lowercased()
  while !queue.isEmpty && visited < 6000 && out.count < max && Date().timeIntervalSince(started) < 2.5 {
    let el = queue.removeFirst(); visited += 1
    let role = str(el, kAXRoleAttribute) ?? ""
    if role == "AXMenuBar" || isSecure(el) { continue }
    if let hidden = attr(el, "AXHidden") as? Bool, hidden { continue }
    let rect = frame(el) ?? .zero
    let onScreen = rect.width > 1 && rect.height > 1 && rect.intersects(winRect)
    let acts = actions(el)
    let canAct = actionableRoles.contains(role) || acts.contains(kAXPressAction)
    if canAct && onScreen && role != "AXWindow" {
      let words = clip(label(el, role: role), 90)
      let matches = q == nil || words.lowercased().contains(q!) || role.lowercased().contains(q!)
      if (!words.isEmpty || textRoles.contains(role)) && matches {
        let id = out.count + 1
        table[id] = Entry(el: el, role: role, label: words, rect: rect)
        var row: [String: Any] = ["id": id, "role": role.replacingOccurrences(of: "AX", with: ""), "label": words]
        if textRoles.contains(role), let v = str(el, kAXValueAttribute) { row["value"] = clip(v, 60) }
        out.append(row)
      }
      // A link or button's own children are its words, not separate targets.
      if role == "AXLink" || role == "AXButton" { continue }
    }
    queue.append(contentsOf: children(el))
  }
  reply([
    "ok": true, "app": tableApp, "window": str(window, kAXTitleAttribute) ?? "",
    "count": out.count, "elements": out,
    "ms": Int(Date().timeIntervalSince(started) * 1000),
  ])
}

// MARK: - Acting

func clickCenter(_ rect: CGRect) {
  let p = CGPoint(x: rect.midX, y: rect.midY)
  let src = girruEventSource()
  for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: src, mouseType: type, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
    usleep(20_000)
  }
}

func press(id: Int, dry: Bool) {
  guard let e = table[id] else { return fail("There is no #\(id) in the last list; ask for the list again") }
  let what = "press #\(id) \(e.role.replacingOccurrences(of: "AX", with: "")) \"\(e.label)\""
  if dry { return reply(["ok": true, "dry_run": true, "would": what]) }
  if actions(e.el).contains(kAXPressAction), AXUIElementPerformAction(e.el, kAXPressAction as CFString) == .success {
    return reply(["ok": true, "did": what, "how": "accessibility"])
  }
  clickCenter(e.rect)
  reply(["ok": true, "did": what, "how": "click"])
}

let keyCodes: [String: CGKeyCode] = [
  "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51, "escape": 53, "esc": 53,
  "left": 123, "right": 124, "down": 125, "up": 126, "pageup": 116, "pagedown": 121, "home": 115, "end": 119,
  "a": 0, "b": 11, "c": 8, "d": 2, "e": 14, "f": 3, "g": 5, "h": 4, "i": 34, "j": 38, "k": 40, "l": 37, "m": 46,
  "n": 45, "o": 31, "p": 35, "q": 12, "r": 15, "s": 1, "t": 17, "u": 32, "v": 9, "w": 13, "x": 7, "y": 16, "z": 6,
  "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25, "k_space": 49,
]

/// Nil when the keys went out and nothing stays held. Else why not; `uncertain` means they may have arrived, so never send them again by yourself.
struct KeyProblem { let text: String; var uncertain = false }
let heldText = "Command, Option, Control or Shift is held down", uncertainText = "macOS still says a key is held, so it is not sure what arrived. Look at the screen before you go on"

func sendKeys(_ combo: String) -> KeyProblem? {
  var flags: CGEventFlags = []
  var key: CGKeyCode?
  for part in combo.lowercased().split(separator: "+").map({ $0.trimmingCharacters(in: .whitespaces) }) {
    switch part {
    case "cmd", "command", "meta": flags.insert(.maskCommand)
    case "ctrl", "control": flags.insert(.maskControl)
    case "alt", "option", "opt": flags.insert(.maskAlternate)
    case "shift": flags.insert(.maskShift)
    default: key = keyCodes[part]
    }
  }
  guard let code = key else { return KeyProblem(text: "Unknown key \(combo)") }
  // What the person holds is theirs: nothing is sent into it and nothing of it is released.
  guard heldModifiers().isEmpty else { return KeyProblem(text: heldText) }
  let src = girruEventSource()
  let releases = modifierKeys.filter { flags.contains($0.0) }.map { (flag, key) -> CGEvent? in
    let e = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: false); e?.type = .flagsChanged; return e
  }
  guard let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true), let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false),
        !releases.contains(where: { $0 == nil }) else { return KeyProblem(text: "macOS did not let Girru press a key") }
  down.flags = flags; up.flags = flags
  down.post(tap: .cghidEventTap); usleep(15_000); up.post(tap: .cghidEventTap)
  // A key sent with Command leaves macOS believing Command is still held, for our next letters and for the person's own
  // keys and clicks. So each one we used is released, whatever happened meanwhile, and we wait until macOS says so.
  for e in releases { e?.flags = heldModifiers().subtracting(flags); e?.post(tap: .cghidEventTap) }
  for _ in 0..<30 where !heldModifiers().isDisjoint(with: flags) { usleep(10_000) }
  return heldModifiers().isDisjoint(with: flags) ? nil : KeyProblem(text: uncertainText, uncertain: true)
}

let modifierKeys: [(CGEventFlags, CGKeyCode)] = [(.maskCommand, 55), (.maskShift, 56), (.maskAlternate, 58), (.maskControl, 59)]
/// Held for the keyboard or for this login; either one would change what a key does.
func heldModifiers() -> CGEventFlags {
  CGEventSource.flagsState(.hidSystemState).union(CGEventSource.flagsState(.combinedSessionState)).intersection([.maskCommand, .maskShift, .maskAlternate, .maskControl])
}

/// Letter by letter, only while the same place has the keyboard and nobody holds a key. Nil when every letter went out.
/// `known` is the place that was checked before; it must hold from the first letter on. Nil: the app named no place, and it must stay so.
func typeText(_ text: String, at known: AXUIElement?) -> KeyProblem? {
  let src = girruEventSource(), place = known
  for (n, chunk) in text.map({ String($0) }).enumerated() {
    let begun = n > 0
    if guarded && !guardState.mayType() { return KeyProblem(text: "It stopped while typing", uncertain: begun) }
    guard heldModifiers().isEmpty else { return KeyProblem(text: heldText + (begun ? "; only a part was typed" : ""), uncertain: begun) }
    // Before every letter: still the same place, and no password field (an app can move the keyboard by itself).
    let now = focusedElement(), same = place.map { p in now.map { CFEqual($0, p) } ?? false } ?? (now == nil)
    if !same { return KeyProblem(text: "Something else has the keyboard now" + (begun ? "; only a part was typed" : ""), uncertain: begun) }
    if guarded && (IsSecureEventInputEnabled() || now.map(isSecure) ?? false) { return KeyProblem(text: "A password field has the keyboard now", uncertain: begun) }
    let units = Array(chunk.utf16)
    guard let down = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: true), let up = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: false) else { return KeyProblem(text: "macOS did not let Girru type", uncertain: begun) }
    down.flags = []; up.flags = []   // never a shortcut
    down.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    up.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    down.post(tap: .cghidEventTap); up.post(tap: .cghidEventTap)
    usleep(4_000)
  }
  return nil
}
func replyProblem(_ p: KeyProblem) { reply(["ok": false, "error": p.text, "code": p.uncertain ? "uncertain" : "failed"]) }

func setText(id: Int, text: String, submit: Bool, dry: Bool) {
  guard let e = table[id] else { return fail("There is no #\(id) in the last list; ask for the list again") }
  if isSecure(e.el) { return fail("That is a password field; Girru never types into it") }
  let what = "put \(text.count) characters in #\(id) \"\(e.label)\"" + (submit ? " and press Return" : "")
  if dry { return reply(["ok": true, "dry_run": true, "would": what]) }
  AXUIElementSetAttributeValue(e.el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
  var how = "accessibility"
  // Web pages often ignore a value set from outside; typing after focus always reaches them.
  if AXUIElementSetAttributeValue(e.el, kAXValueAttribute as CFString, text as CFString) != .success
      || (str(e.el, kAXValueAttribute) ?? "") != text {
    if actions(e.el).contains(kAXPressAction) { AXUIElementPerformAction(e.el, kAXPressAction as CFString) } else { clickCenter(e.rect) }
    usleep(80_000)
    if let p = sendKeys("cmd+a") ?? typeText(text, at: focusedElement()) { return replyProblem(p) }
    how = "typing"
  }
  if submit { usleep(60_000); if let p = sendKeys("return") { return replyProblem(p) } }
  reply(["ok": true, "did": what, "how": how])
}

func scroll(_ amount: Int, dry: Bool) {
  if dry { return reply(["ok": true, "dry_run": true, "would": "scroll \(amount)"]) }
  CGEvent(scrollWheelEvent2Source: girruEventSource(), units: .line, wheelCount: 1, wheel1: Int32(amount), wheel2: 0, wheel3: 0)?
    .post(tap: .cghidEventTap)
  reply(["ok": true, "did": "scroll \(amount)"])
}

func openApp(_ name: String, dry: Bool) {
  if dry { return reply(["ok": true, "dry_run": true, "would": "open \(name)"]) }
  if let running = runningApp(named: name) {
    running.activate()
    return reply(["ok": true, "did": "brought \(running.localizedName ?? name) to the front"])
  }
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/bin/open")
  task.arguments = ["-a", name]
  do { try task.run(); task.waitUntilExit() } catch { return fail("Could not open \(name)") }
  task.terminationStatus == 0 ? reply(["ok": true, "did": "opened \(name)"]) : fail("No app called \(name)")
}

func openURL(_ raw: String, app: String?, dry: Bool) {
  guard let url = URL(string: raw), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else {
    return fail("Only web addresses (https) can be opened")
  }
  if dry { return reply(["ok": true, "dry_run": true, "would": "open \(raw)" + (app.map { " in \($0)" } ?? "")]) }
  let task = Process()
  task.executableURL = URL(fileURLWithPath: "/usr/bin/open")
  task.arguments = (app.map { ["-a", $0] } ?? []) + [url.absoluteString]
  do { try task.run(); task.waitUntilExit() } catch { return fail("Could not open the address") }
  reply(["ok": task.terminationStatus == 0, "did": "opened the address"])
}

// MARK: - Guarded use of chosen apps (SCREEN-SWITCH-01)

/// Apps that are never offered and never used: they could give the agent more rights than the owner chose.
let neverPrefixes = [
  "app.dpro.", "at.dpro.", "dev.girru.", "net.girru.", "com.github.Electron",
  // terminals, editors with a terminal, automation and launchers
  "com.apple.Terminal", "com.googlecode.iterm2", "dev.warp.", "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "org.alacritty", "io.alacritty",
  "com.github.wez", "co.zeit.hyper", "org.tabby", "com.microsoft.VSCode", "com.vscodium", "com.todesktop.", "com.exafunction.", "com.google.antigravity",
  "com.jetbrains.", "com.google.android.studio", "com.apple.dt.", "dev.zed.", "com.sublimetext.", "com.sublimehq.", "com.panic.Nova", "com.barebones.", "org.vim.", "org.gnu.Emacs",
  "com.apple.ScriptEditor", "com.apple.Automator", "com.apple.shortcuts", "com.raycast.", "com.runningwithcrayons.", "com.hegenberg.", "org.keyboardmaestro", "com.stairways.", "org.hammerspoon",
  // the system itself
  "com.apple.finder", "com.apple.MobileSMS", "com.apple.mail", "com.microsoft.Outlook", "com.readdle.", "com.superhuman.", "ch.protonmail.", "org.mozilla.thunderbird", "com.mimestream.", "com.freron.", "it.bloop.airmail", "com.apple.systempreferences", "com.apple.SystemSettings", "com.apple.SecurityAgent", "com.apple.coreservices.",
  "com.apple.installer", "com.apple.keychainaccess", "com.apple.Passwords", "com.apple.DiskUtility", "com.apple.ActivityMonitor", "com.apple.Console",
  "com.apple.DirectoryUtility", "com.apple.MigrateAssistant", "com.apple.bootcampassistant", "com.apple.appkit.xpc.", "com.apple.Spotlight", "com.apple.dock",
  "com.apple.controlcenter", "com.apple.notificationcenterui", "com.apple.loginwindow", "com.apple.ScreenSharing", "com.apple.AppStore", "com.apple.wallet", "com.apple.Passbook",
  "com.apple.apps.launcher", "com.apple.exposelauncher", "com.apple.screenshot", "com.apple.siri", "com.apple.campo", "com.apple.backup", "com.apple.airport", "com.apple.Bluetooth",
  "com.apple.VoiceOver", "com.apple.ScreenContinuity", "com.apple.FaceTime", "com.apple.mobilephone", "com.apple.Home", "org.pqrs.", "org.p0deje.", "phpstudy.",
  // networks and protection
  "ch.protonvpn.", "io.tailscale.", "com.fortinet.", "com.nordvpn.", "com.wireguard.", "com.cisco.", "net.mullvad.", "com.objective-see.", "at.obdev.",
  // passwords
  "com.1password.", "com.agilebits.", "com.bitwarden.", "com.dashlane.", "com.lastpass.", "org.keepassxc", "com.keepassium.", "in.sinew.", "com.nordpass.", "me.proton.pass", "com.authy.", "com.markmcguill.",
  // other AI programs and other computers
  "com.anthropic.", "com.openai.", "ai.perplexity.", "com.parallels.", "com.vmware.", "com.utmapp.", "org.virtualbox.", "com.teamviewer.", "com.philandro.anydesk", "com.microsoft.rdc", "com.realvnc.",
].map { $0.lowercased() }

func neverUse(_ id: String) -> Bool { let i = id.lowercased(); return i.isEmpty || neverPrefixes.contains { i.hasPrefix($0) } }

/// A program that opens web addresses is a browser, whatever its name.
func opensWeb(_ bundle: Bundle) -> Bool {
  let types = bundle.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
  return types.contains { ($0["CFBundleURLSchemes"] as? [String] ?? []).contains { ["http", "https"].contains($0.lowercased()) } }
}

/// Money, programming and programs without a window of their own are not offered either.
func otherwiseClosed(_ bundle: Bundle) -> Bool {
  let kind = (bundle.object(forInfoDictionaryKey: "LSApplicationCategoryType") as? String ?? "").lowercased()
  let hidden = ["LSUIElement", "LSBackgroundOnly"].contains { ["1", "true", "yes"].contains("\(bundle.object(forInfoDictionaryKey: $0) ?? "")".lowercased()) }
  return hidden || kind.hasSuffix(".finance") || kind.hasSuffix(".developer-tools")
}

/// The signature an app must still have later, so another program cannot take its place under the same name.
func requirement(of url: URL) -> String? {
  var code: SecStaticCode?, req: SecRequirement?, text: CFString?
  guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let c = code,
        SecCodeCopyDesignatedRequirement(c, [], &req) == errSecSuccess, let q = req,
        SecRequirementCopyString(q, [], &text) == errSecSuccess else { return nil }
  return text as String?
}

func running(_ app: NSRunningApplication, meets text: String) -> Bool {
  var code: SecCode?, req: SecRequirement?
  let who = [kSecGuestAttributePid: app.processIdentifier] as CFDictionary
  guard SecCodeCopyGuestWithAttributes(nil, who, [], &code) == errSecSuccess, let c = code,
        SecRequirementCreateWithString(text as CFString, [], &req) == errSecSuccess, let q = req else { return false }
  return SecCodeCheckValidity(c, [], q) == errSecSuccess
}

/// Installed apps the owner may choose from, with their real icons.
func installedApps() -> [[String: Any]] {
  let fm = FileManager.default
  var out: [[String: Any]] = [], seen = Set<String>()
  for dir in ["/Applications", "/System/Applications", "/System/Applications/Utilities", NSHomeDirectory() + "/Applications"] {
    var folders = [dir]
    for name in (try? fm.contentsOfDirectory(atPath: dir)) ?? [] where !name.hasSuffix(".app") && !name.hasPrefix(".") && name != "Utilities" {
      var isDir: ObjCBool = false
      if fm.fileExists(atPath: dir + "/" + name, isDirectory: &isDir), isDir.boolValue { folders.append(dir + "/" + name) }
    }
    for folder in folders {
      for name in (try? fm.contentsOfDirectory(atPath: folder)) ?? [] where name.hasSuffix(".app") && !name.hasPrefix(".") {
        let url = URL(fileURLWithPath: folder + "/" + name)
        guard let b = Bundle(url: url), let id = b.bundleIdentifier, !seen.contains(id), !neverUse(id), !opensWeb(b), !otherwiseClosed(b), let req = requirement(of: url) else { continue }
        seen.insert(id)
        var row: [String: Any] = ["id": id, "name": fm.displayName(atPath: url.path).replacingOccurrences(of: ".app", with: ""), "requirement": req]
        if let png = iconPNG(NSWorkspace.shared.icon(forFile: url.path)) { row["icon"] = png }
        out.append(row)
      }
    }
  }
  return out.sorted { ($0["name"] as! String).localizedCaseInsensitiveCompare($1["name"] as! String) == .orderedAscending }
}

func iconPNG(_ image: NSImage) -> String? {
  guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 48, pixelsHigh: 48, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  image.draw(in: NSRect(x: 0, y: 0, width: 48, height: 48))
  NSGraphicsContext.restoreGraphicsState()
  return rep.representation(using: .png, properties: [:])?.base64EncodedString()
}

func screenLocked() -> Bool {
  guard let s = CGSessionCopyCurrentDictionary() as? [String: Any] else { return true }
  return CGDisplayIsAsleep(CGMainDisplayID()) != 0 || (s["CGSSessionScreenIsLocked"] as? Bool ?? false) || !(s[kCGSessionOnConsoleKey as String] as? Bool ?? false)
}

/// Seconds since a person last touched the mouse or keyboard.
func quietSeconds() -> Double {
  [CGEventType.mouseMoved, .leftMouseDown, .keyDown, .scrollWheel].map { CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: $0) }.min() ?? .infinity
}

/// One approved task. Read and changed from the command thread and the window thread, always under the lock.
final class GuardState {
  private let lock = NSLock()
  private var active = false, stopped = false, pausedFor: String?
  private var asking = false, agent = "", began = Date(), graceUntil = Date()
  private var apps: [String: String] = [:]   // bundle id -> signature requirement
  private var target = "", moved: CGFloat = 0, lastPoint: CGPoint?
  static let longest: TimeInterval = 30 * 60

  func locked<T>(_ work: () -> T) -> T { lock.lock(); defer { lock.unlock() }; return work() }

  func begin(agent: String, apps: [String: String]) {
    onMain { lastEsc = .distantPast }
    locked { self.agent = agent; self.apps = apps; active = true; stopped = false; pausedFor = nil; asking = false; target = ""; began = Date(); graceUntil = Date().addingTimeInterval(1.5); moved = 0; lastPoint = nil }
  }
  func end() { locked { active = false; pausedFor = nil; apps = [:]; target = "" } }
  func stop() -> Bool { locked { let was = active; active = false; stopped = true; pausedFor = nil; apps = [:]; return was } }
  func pause(_ why: String) -> Bool { locked { guard active, pausedFor == nil else { return false }; pausedFor = why; return true } }
  func resume() { locked { pausedFor = nil; asking = false; moved = 0; lastPoint = nil; graceUntil = Date().addingTimeInterval(2.5) } }
  func ask(_ on: Bool) { locked { asking = on } }
  func setTarget(_ id: String) { locked { target = id } }
  var info: (active: Bool, stopped: Bool, paused: String?, asking: Bool, agent: String, target: String) { locked { (active, stopped, pausedFor, asking, agent, target) } }
  func requirement(_ id: String) -> String? { locked { active ? apps[id] : nil } }
  var tooLong: Bool { locked { active && Date().timeIntervalSince(began) > GuardState.longest } }
  func mayType() -> Bool { locked { active && !stopped && pausedFor == nil } }

  /// A person's own mouse or key. True when it should pause the work.
  func personActed(mouseTo p: CGPoint?) -> Bool {
    locked {
      guard active, pausedFor == nil, !asking else { lastPoint = p; return false }
      // A click, a drag, a scroll or a key always pauses at once.
      guard let p = p else { return true }
      // Right after the start or Continue the hand still leaves the button: moving alone does not pause yet.
      guard Date() > graceUntil else { lastPoint = p; return false }
      if let last = lastPoint { moved += abs(p.x - last.x) + abs(p.y - last.y) }
      lastPoint = p
      return moved > 14
    }
  }
}
let guardState = GuardState()
var bar: GuardBar!   // used on the main thread only
var inputTap: CFMachPort?

func onMain(_ work: @escaping () -> Void) { DispatchQueue.main.async(execute: work) }

func stopWork(_ why: String) {
  guard guardState.stop() else { return }
  reply(["event": "stopped", "why": why])
  onMain { inputTapOff(); bar.ring(nil); bar.show(.stopped) }
}

func pauseWork(_ why: String, front: String = "") {
  guard guardState.pause(why) else { return }
  reply(["event": "paused", "why": why])
  onMain { bar.ring(nil); bar.show(.paused(why, front)) }
}

/// Brings the allowed app back, then goes on. Only the bar's own button, pressed by a person, or an approved step calls it.
func resumeWork() {
  let id = guardState.info.target
  onMain {
    if let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first { bringForward(app) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
      guardState.resume(); reply(["event": "resumed"]); bar.show(.working)
    }
  }
}

func bringForward(_ app: NSRunningApplication) {
  guard let url = app.bundleURL else { return }
  let c = NSWorkspace.OpenConfiguration(); c.activates = true; c.createsNewApplicationInstance = false; c.addsToRecentItems = false
  NSWorkspace.shared.openApplication(at: url, configuration: c)
}

/// A button of the bar with the same room on both sides of its icon and words.
final class PillButton: NSButton {
  override var intrinsicContentSize: NSSize { let s = super.intrinsicContentSize; return NSSize(width: ceil(s.width) + 24, height: 30) }
}

/// A soft blue light along the edge of the screen: an agent is in control now. No light means the person is.
/// Clicks go through it, and it stays out of pictures of the screen where macOS allows that.
final class EdgeLight {
  private let panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
  private let view = NSView(), line = CALayer(), edges = (0..<4).map { _ in CAGradientLayer() }
  private var lit = false, turn = 0
  private let blue = NSColor(calibratedRed: 0.18, green: 0.45, blue: 1, alpha: 1)

  init() {
    panel.level = .screenSaver; panel.isOpaque = false; panel.backgroundColor = .clear; panel.hasShadow = false; panel.hidesOnDeactivate = false
    panel.ignoresMouseEvents = true; panel.sharingType = .none; panel.alphaValue = 0
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    view.wantsLayer = true; panel.contentView = view
    for (n, e) in edges.enumerated() {
      e.colors = [blue.withAlphaComponent(0.5).cgColor, blue.withAlphaComponent(0).cgColor]
      e.startPoint = [CGPoint(x: 0, y: 0.5), CGPoint(x: 1, y: 0.5), CGPoint(x: 0.5, y: 0), CGPoint(x: 0.5, y: 1)][n]
      e.endPoint = [CGPoint(x: 1, y: 0.5), CGPoint(x: 0, y: 0.5), CGPoint(x: 0.5, y: 1), CGPoint(x: 0.5, y: 0)][n]
      view.layer?.addSublayer(e)
    }
    line.borderColor = blue.withAlphaComponent(0.85).cgColor; view.layer?.addSublayer(line)
  }
  func set(_ on: Bool, on screen: NSScreen?) {
    if on, let f = screen?.frame, panel.frame != f || !lit {
      panel.setFrame(f, display: true)
      let strong = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast, w = f.width, h = f.height, d: CGFloat = 30
      CATransaction.begin(); CATransaction.setDisableActions(true)
      line.frame = CGRect(x: 0, y: 0, width: w, height: h); line.borderWidth = strong ? 6 : 3
      for (e, box) in zip(edges, [CGRect(x: 0, y: 0, width: d, height: h), CGRect(x: w - d, y: 0, width: d, height: h), CGRect(x: 0, y: 0, width: w, height: d), CGRect(x: 0, y: h - d, width: w, height: d)]) { e.frame = box; e.isHidden = strong }
      CATransaction.commit()
    }
    guard on != lit else { return }
    lit = on; turn += 1; let mine = turn
    if on { panel.orderFrontRegardless() }
    if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { panel.alphaValue = on ? 1 : 0; if !on { panel.orderOut(nil) }; return }
    NSAnimationContext.runAnimationGroup({ c in c.duration = 0.2; panel.animator().alphaValue = on ? 1 : 0 }, completionHandler: { [weak self] in
      if let me = self, me.turn == mine, !me.lit { me.panel.orderOut(nil) }
    })
  }
}

/// The screen where the controlled app's front window mostly stands; without one, the screen with the pointer.
func workScreen() -> NSScreen? {
  let screens = NSScreen.screens, mouse = NSEvent.mouseLocation, byMouse = screens.first { $0.frame.contains(mouse) } ?? NSScreen.main
  guard screens.count > 1, let top = screens.first?.frame.height, let app = NSRunningApplication.runningApplications(withBundleIdentifier: guardState.info.target).first,
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
        let window = list.first(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ($0[kCGWindowLayer as String] as? Int) == 0
          && (($0[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }.map { $0.width >= 50 && $0.height >= 50 } ?? false) }), // front to back: the first is the window in use
        let bounds = window[kCGWindowBounds as String] as? NSDictionary, let b = CGRect(dictionaryRepresentation: bounds) else { return byMouse }
  let box = CGRect(x: b.minX, y: top - b.maxY, width: b.width, height: b.height)
  func shared(_ s: NSScreen) -> CGFloat { let i = s.frame.intersection(box); return i.isNull ? 0 : i.width * i.height }
  guard let best = screens.max(by: { shared($0) < shared($1) }), shared(best) > 0 else { return byMouse }
  return best
}

/// The small bar above every window. It never takes the keyboard.
final class GuardBar: NSObject {
  enum State { case working, asking, paused(String, String), stopped, done(String) }
  private let panel: NSPanel, stack = NSStackView(), frameWindow: NSPanel, light = EdgeLight()
  private var generation = 0
  var words: [String: String] = [:]
  var step = ""

  override init() {
    let style: NSWindow.StyleMask = [.borderless, .nonactivatingPanel]
    panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 300, height: 42), styleMask: style, backing: .buffered, defer: false)
    frameWindow = NSPanel(contentRect: .zero, styleMask: style, backing: .buffered, defer: false)
    super.init()
    // A screen came or went: nothing is where it was, so the work waits.
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { _ in pauseWork("person") }
    for w in [panel, frameWindow] {
      w.level = .screenSaver; w.isOpaque = false; w.backgroundColor = .clear; w.hidesOnDeactivate = false
      w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    }
    panel.hasShadow = true; panel.becomesKeyOnlyIfNeeded = true
    let back = NSView(); back.wantsLayer = true
    back.layer?.backgroundColor = NSColor(calibratedRed: 0.11, green: 0.12, blue: 0.14, alpha: 0.98).cgColor
    back.layer?.cornerRadius = 14
    stack.orientation = .horizontal; stack.spacing = 10; stack.alignment = .centerY
    stack.edgeInsets = NSEdgeInsets(top: 9, left: 16, bottom: 9, right: 10)
    stack.translatesAutoresizingMaskIntoConstraints = false
    back.addSubview(stack)
    NSLayoutConstraint.activate([stack.leadingAnchor.constraint(equalTo: back.leadingAnchor), stack.trailingAnchor.constraint(equalTo: back.trailingAnchor),
      stack.topAnchor.constraint(equalTo: back.topAnchor), stack.bottomAnchor.constraint(equalTo: back.bottomAnchor)])
    panel.contentView = back
    frameWindow.ignoresMouseEvents = true
    let ring = NSView(); ring.wantsLayer = true; ring.layer?.borderWidth = 2.5; ring.layer?.cornerRadius = 6
    ring.layer?.borderColor = NSColor(calibratedRed: 0, green: 0.33, blue: 0.99, alpha: 1).cgColor
    frameWindow.contentView = ring
  }

  var screenFrame: NSRect { panel.isVisible ? panel.frame : .zero }

  private func word(_ key: String, _ english: String) -> String {
    let info = guardState.info
    let app = NSRunningApplication.runningApplications(withBundleIdentifier: info.target).first?.localizedName ?? ""
    return (words[key] ?? english).replacingOccurrences(of: "{agent}", with: info.agent).replacingOccurrences(of: "{app}", with: app)
  }
  private func text(_ s: String, strong: Bool) -> NSTextField {
    let t = NSTextField(labelWithString: s)
    t.font = .systemFont(ofSize: 13, weight: strong ? .semibold : .regular); t.textColor = strong ? .white : NSColor(white: 0.76, alpha: 1)
    t.lineBreakMode = .byTruncatingTail; t.setContentCompressionResistancePriority(strong ? .required : .defaultLow, for: .horizontal)
    t.widthAnchor.constraint(lessThanOrEqualToConstant: 380).isActive = true
    return t
  }
  private func icon(_ name: String) -> NSImageView {
    let v = NSImageView(image: NSImage(systemSymbolName: name, accessibilityDescription: nil) ?? NSImage()); v.contentTintColor = .white; return v
  }
  private func button(_ title: String, _ symbol: String, _ action: Selector) -> NSButton {
    let b = PillButton(title: " " + title, target: self, action: action)
    b.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil); b.imagePosition = .imageLeading; b.imageHugsTitle = true
    b.symbolConfiguration = .init(pointSize: 11, weight: .semibold)
    b.isBordered = false; b.contentTintColor = .white; b.wantsLayer = true; b.layer?.cornerRadius = 8
    b.layer?.backgroundColor = NSColor(white: 0.23, alpha: 1).cgColor
    b.attributedTitle = NSAttributedString(string: " " + title, attributes: [.foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: 13, weight: .medium)])
    b.setContentHuggingPriority(.required, for: .horizontal); b.setContentCompressionResistancePriority(.required, for: .horizontal)
    b.setAccessibilityLabel(title)
    return b
  }

  func show(_ state: State) {
    generation += 1; let mine = generation
    stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
    let stop = button(word("stop", "Stop"), "stop.fill", #selector(pressStop))
    let open = button(word("openGirru", "Open Girru"), "bubble.left", #selector(pressOpen))
    var parts: [NSView] = [], ends = false
    switch state {
    case .working:
      parts = [icon("cursorarrow"), text(word("using", "{agent} is using {app}"), strong: true)]
      if !step.isEmpty { parts.append(text(step, strong: false)) }
      parts += [text(word("escTwice", "Esc twice"), strong: false), stop]
    case .asking:
      parts = [icon("hand.raised"), text(word("asking", "{agent} asks you in Girru"), strong: true), open, stop]
    case .paused(let why, let front):
      let go = button(word("goOn", "Continue"), "play.fill", #selector(pressGo))
      if why == "password" {
        parts = [icon("lock"), text(word("yourTurn", "Your turn: type the password in {app}"), strong: true), button(word("typed", "I have typed it"), "checkmark", #selector(pressGo)), stop]
      } else if why == "other_app" {
        parts = [icon("exclamationmark.triangle"), text(word("waiting", "Waiting"), strong: true), text(word("inFront", "{front} is in front").replacingOccurrences(of: "{front}", with: front), strong: false), button(word("back", "Back to {app}"), "play.fill", #selector(pressGo)), stop]
      } else if why == "blind" {
        parts = [icon("exclamationmark.triangle"), text(word("blind", "Paused: macOS hides your keys from Girru right now"), strong: true), go, stop]
      } else {
        parts = [icon("pause.fill"), text(word("paused", "Paused"), strong: true), text(word("youUse", "you are using the Mac"), strong: false), go, stop]
      }
    case .stopped: parts = [icon("stop.fill"), text(word("stopped", "{agent} was stopped"), strong: true), open]; ends = true
    case .done(let line): parts = [icon("checkmark"), text(word("done", "{agent} is finished"), strong: true), text(line, strong: false), open]; ends = true
    }
    parts.forEach { stack.addArrangedSubview($0) }
    // The words and the buttons are two groups.
    if let first = parts.firstIndex(where: { $0 is PillButton }), first > 0 { stack.setCustomSpacing(18, after: parts[first - 1]) }
    for b in parts.dropLast() where b is PillButton { stack.setCustomSpacing(8, after: b) }
    let rtl = words["direction"] == "rtl"
    stack.userInterfaceLayoutDirection = rtl ? .rightToLeft : .leftToRight
    panel.contentView?.layoutSubtreeIfNeeded()
    // A centred row does not count its room above and below, so the height is set here.
    let size = NSSize(width: ceil(stack.fittingSize.width), height: 50)
    let screen = workScreen()
    if let screen = screen {
      panel.setFrame(NSRect(x: screen.visibleFrame.midX - size.width / 2, y: screen.visibleFrame.maxY - size.height - 10, width: size.width, height: size.height), display: true)
    }
    // Only while the agent really may act; paused, asking and finished have no light.
    if case .working = state { light.set(true, on: screen) } else { light.set(false, on: nil) }
    panel.orderFrontRegardless()
    if ends { DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in if self?.generation == mine { self?.panel.orderOut(nil) } } }
  }
  func hide() { generation += 1; panel.orderOut(nil); ring(nil); light.set(false, on: nil) }

  /// The frame around what is pressed next (Accessibility counts from the top, windows from the bottom).
  func ring(_ rect: CGRect?) {
    guard let r = rect, let first = NSScreen.screens.first else { frameWindow.orderOut(nil); return }
    frameWindow.setFrame(NSRect(x: r.minX - 4, y: first.frame.height - r.maxY - 4, width: r.width + 8, height: r.height + 8), display: true)
    frameWindow.orderFrontRegardless()
  }

  /// Only a person's own click counts, never one made by a program.
  private var byPerson: Bool {
    guard let e = NSApp.currentEvent, e.type == .leftMouseUp || e.type == .leftMouseDown, let c = e.cgEvent else { return false }
    return c.getIntegerValueField(.eventSourceUserData) == 0 && c.getIntegerValueField(.eventSourceUnixProcessID) == 0
  }
  @objc private func pressStop() { stopWork("button") }
  @objc private func pressGo() { if byPerson { resumeWork() } }
  @objc private func pressOpen() {
    let parent = NSRunningApplication.runningApplications(withBundleIdentifier: "app.dpro.desktop").first
    if let p = parent { bringForward(p) }
    if !guardState.info.active { hide() }
  }
}

/// Sees the person's own mouse and keys: Esc twice stops, anything else pauses. Nothing is stored or sent.
var lastEsc = Date.distantPast
func startInputTap() -> Bool {
  if let t = inputTap { if !CGEvent.tapIsEnabled(tap: t) { CGEvent.tapEnable(tap: t, enable: true) }; return CGEvent.tapIsEnabled(tap: t) }
  let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .leftMouseDragged, .scrollWheel, .keyDown]
  let mask = kinds.reduce(CGEventMask(0)) { $0 | (1 << CGEventMask($1.rawValue)) }
  guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput { pauseWork("blind"); if let t = inputTap { CGEvent.tapEnable(tap: t, enable: true) }; return Unmanaged.passUnretained(event) }
    if event.getIntegerValueField(.eventSourceUserData) == girruEventMark { return Unmanaged.passUnretained(event) }
    if type == .keyDown {
      if event.getIntegerValueField(.keyboardEventKeycode) == 53 {
        if Date().timeIntervalSince(lastEsc) < 1.2 { stopWork("esc"); return Unmanaged.passUnretained(event) }
        lastEsc = Date()
      }
      if guardState.personActed(mouseTo: nil) { pauseWork("person") }
      return Unmanaged.passUnretained(event)
    }
    let p = event.location
    let flipped = NSPoint(x: p.x, y: (NSScreen.screens.first?.frame.height ?? 0) - p.y)
    if bar.screenFrame.insetBy(dx: -6, dy: -6).contains(flipped) { return Unmanaged.passUnretained(event) }
    if guardState.personActed(mouseTo: type == .mouseMoved ? p : nil) { pauseWork("person") }
    return Unmanaged.passUnretained(event)
  }, userInfo: nil) else { return false }
  inputTap = tap
  CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
  CGEvent.tapEnable(tap: tap, enable: true)
  return CGEvent.tapIsEnabled(tap: tap)
}

/// No task, no watching: outside an approved task the person's input is not looked at.
func inputTapOff() { if let t = inputTap, !guardState.info.active { CGEvent.tapEnable(tap: t, enable: false) } }

/// The chosen app, running and still the same signed program; nil with an answer sent when it may not be used.
func allowedApp(_ id: String) -> NSRunningApplication? {
  let info = guardState.info
  func no(_ m: String, _ code: String) { reply(["ok": false, "error": m, "code": code]) }
  if info.stopped { no("The person stopped this", "stopped"); return nil }
  if !info.active { no("No approved task is open", "no_task"); return nil }
  if screenLocked() { stopWork("locked"); no("The screen is locked", "stopped"); return nil }
  if guardState.tooLong { stopWork("time"); no("The task took too long", "stopped"); return nil }
  if let why = info.paused { reply(["ok": false, "error": "Paused", "code": "paused", "paused": why]); return nil }
  guard !neverUse(id), let req = guardState.requirement(id) else { no("This app is not part of the allowed task", "not_allowed"); return nil }
  let open = NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { !$0.isTerminated }
  guard let app = open.first else { no("The app is not open", "not_open"); return nil }
  guard open.count == 1 else { no("The app is open more than once", "not_allowed"); return nil }
  guard running(app, meets: req) else { stopWork("changed"); no("The app is not the one the owner chose", "stopped"); return nil }
  return app
}

/// Right before every action: the app is in front, a person can still stop us, and no password field has the keyboard.
func readyToAct(_ id: String) -> NSRunningApplication? {
  guard let app = allowedApp(id) else { return nil }
  func paused(_ why: String, _ front: String = "") -> NSRunningApplication? {
    pauseWork(why, front: front); reply(["ok": false, "error": "Paused", "code": "paused", "paused": why]); return nil
  }
  var tap = false
  DispatchQueue.main.sync { tap = startInputTap() }
  if !tap { return paused("blind") }
  if let f = focusedElement(), isSecure(f) { return paused("password") }
  if IsSecureEventInputEnabled() { return paused("blind") }
  let front = NSWorkspace.shared.frontmostApplication
  if front?.processIdentifier != app.processIdentifier { return paused("other_app", front?.localizedName ?? "") }
  return app
}

func owner(_ el: AXUIElement) -> pid_t { var p: pid_t = 0; AXUIElementGetPid(el, &p); return p }

/// The number from the last list, still there, still the same words and still inside the chosen app.
func guardedEntry(_ msg: [String: Any], _ app: NSRunningApplication) -> Entry? {
  let id = msg["id"] as? Int ?? -1
  guard let e = table[id] else { fail("There is no #\(id) in the last list; ask for the list again"); return nil }
  guard owner(e.el) == app.processIdentifier else { fail("#\(id) does not belong to this app"); return nil }
  let role = str(e.el, kAXRoleAttribute) ?? ""
  guard role == e.role, label(e.el, role: role) == e.full, (msg["label"] as? String ?? "") == e.label, let now = frame(e.el), now.width > 1 else {
    reply(["ok": false, "error": "#\(id) changed since the last list; ask for the list again", "code": "changed"]); return nil
  }
  return Entry(el: e.el, role: e.role, label: e.label, rect: now, full: e.full)
}

/// A click at a point only when the chosen app really is what lies there.
func clickInside(_ e: Entry, _ app: NSRunningApplication) -> Bool {
  let rect = e.rect
  var hit: AXUIElement?
  guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(rect.midX), Float(rect.midY), &hit) == .success,
        let h = hit, owner(h) == app.processIdentifier else { return false }
  // What lies there is the checked element itself, or plain content inside it: never another button on top.
  var at = h
  for _ in 0..<12 {
    if CFEqual(at, e.el) { clickCenter(rect); return true }
    if actionableRoles.contains(str(at, kAXRoleAttribute) ?? "") || actions(at).contains(kAXPressAction) { return false }
    guard let up = attr(at, kAXParentAttribute), CFGetTypeID(up) == AXUIElementGetTypeID() else { return false }
    at = up as! AXUIElement
  }
  return false
}

/// Characters an app reads as a key (Return, Delete, arrows, function keys) instead of as text.
func isKeyScalar(_ s: Unicode.Scalar) -> Bool {
  s.properties.generalCategory == .control || s.value == 0x2028 || s.value == 0x2029 || (0xE000...0xF8FF).contains(s.value)
}

/// Keys that stay inside an app. Nothing that leaves it, reads the clipboard, quits or opens a file window.
let plainKeys: Set<String> = ["return", "enter", "tab", "space", "delete", "backspace", "escape", "esc", "left", "right", "down", "up", "pageup", "pagedown", "home", "end"]
let insideCombos: Set<String> = ["cmd+a", "cmd+b", "cmd+i", "cmd+u", "cmd+f", "cmd+z", "cmd+shift+z", "cmd+s", "cmd+n", "shift+tab", "cmd+left", "cmd+right", "cmd+up", "cmd+down", "shift+left", "shift+right", "shift+up", "shift+down", "alt+left", "alt+right"]

/// What has the keyboard in this app, and the button Return would press.
func keyboardPlace(_ app: NSRunningApplication) -> [String: String] {
  var out: [String: String] = [:]
  if let f = focusedElement(), owner(f) == app.processIdentifier { let role = str(f, kAXRoleAttribute) ?? ""; out["role"] = role.replacingOccurrences(of: "AX", with: ""); out["label"] = clip(label(f, role: role), 90) }
  if let w = frontWindow(AXUIElementCreateApplication(app.processIdentifier)), let d = attr(w, kAXDefaultButtonAttribute), CFGetTypeID(d) == AXUIElementGetTypeID() {
    out["defaultButton"] = clip(label(d as! AXUIElement, role: "AXButton"), 90)
  }
  return out
}

/// Keys and text go only where the caller last saw the keyboard; checked here, right before the first key.
/// The element itself is compared too: two fields can have the same name.
var seenPlace: AXUIElement?
func sameKeyboardPlace(_ msg: [String: Any], _ app: NSRunningApplication) -> Bool {
  if let seen = msg["expect"] as? [String: String], seen == keyboardPlace(app) {
    let now = focusedElement()
    if now == nil && seenPlace == nil { return true }
    if let now = now, let before = seenPlace, CFEqual(now, before) { return true }
  }
  reply(["ok": false, "error": "Something else has the keyboard now", "code": "changed"]); return false
}

struct FieldText: Equatable { let length: Int; let text: String? }
/// What a field holds now, to see whether typing arrived. Length is -1 when the app does not tell it.
func textLength(_ e: AXUIElement) -> FieldText {
  FieldText(length: (attr(e, kAXNumberOfCharactersAttribute) as? NSNumber)?.intValue ?? -1, text: attr(e, kAXValueAttribute) as? String)
}

/// Puts the keyboard in a text field and nothing else: no press, no click in its text.
func focusField(_ e: Entry) -> Bool {
  guard AXUIElementSetAttributeValue(e.el, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success else { return false }
  for _ in 0..<10 { if let f = focusedElement(), CFEqual(f, e.el) { return !isSecure(f) }; usleep(30_000) }
  return false
}

func guardedCommand(_ msg: [String: Any]) {
  let cmd = msg["cmd"] as? String ?? "", id = msg["app"] as? String ?? ""
  switch cmd {
  case "status":
    reply(["ok": true, "trusted": AXIsProcessTrusted(), "locked": screenLocked(), "quiet": Int(min(quietSeconds(), 1e6)), "active": guardState.info.active])
  case "installed": reply(["ok": true, "apps": installedApps()])
  case "request_access":
    _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: false] as CFDictionary)
    if let u = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") { NSWorkspace.shared.open(u) }
    reply(["ok": true])
  case "begin":
    let apps = (msg["apps"] as? [[String: String]] ?? []).reduce(into: [String: String]()) { if let i = $1["id"], let r = $1["requirement"], !neverUse(i) { $0[i] = r } }
    guard !apps.isEmpty else { return fail("No app was given") }
    guard AXIsProcessTrusted() else { return reply(["ok": false, "error": "Accessibility permission is off", "code": "accessibility"]) }
    guard !screenLocked() else { return reply(["ok": false, "error": "The screen is locked", "code": "away"]) }
    guard quietSeconds() < 120 else { return reply(["ok": false, "error": "Nobody is at the Mac", "code": "away"]) }
    var tap = false
    DispatchQueue.main.sync { tap = startInputTap() }
    guard tap else { return reply(["ok": false, "error": "Girru cannot see when a person wants to stop", "code": "blind"]) }
    guardState.begin(agent: clip(msg["agent"] as? String ?? "An agent", 40), apps: apps); table = [:]; seenPlace = nil
    DispatchQueue.main.sync { bar.words = msg["words"] as? [String: String] ?? [:]; bar.step = ""; bar.show(.working) }
    reply(["ok": true])
  case "step": let s = clip(msg["text"] as? String ?? "", 60); onMain { bar.step = s; if guardState.mayType() { bar.show(.working) } }; reply(["ok": true])
  case "asking":
    guardState.ask(true)
    let around = (msg["id"] as? Int).flatMap { table[$0] }.flatMap { frame($0.el) }
    onMain { if guardState.info.active { bar.show(.asking); bar.ring(around) } }; reply(["ok": true])
  case "asked": guardState.ask(false); onMain { bar.ring(nil); if guardState.mayType() { bar.show(.working) } }; reply(["ok": true])
  case "finish":
    let s = clip(msg["text"] as? String ?? "", 60), was = guardState.info.active
    DispatchQueue.main.sync { if was { bar.ring(nil); bar.show(.done(s)) }; guardState.end(); inputTapOff() }
    table = [:]; reply(["ok": true])
  case "stop": stopWork("owner"); reply(["ok": true])
  case "open":
    // An app that is not open yet is started only when its file is the signed one the owner chose.
    let info = guardState.info
    if info.active, info.paused == nil, let req = guardState.requirement(id), !neverUse(id), NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty {
      guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id), requirement(of: url) == req else { return reply(["ok": false, "error": "The app is not the one the owner chose", "code": "not_allowed"]) }
      let c = NSWorkspace.OpenConfiguration(); c.activates = true; c.addsToRecentItems = false
      NSWorkspace.shared.openApplication(at: url, configuration: c)
      for _ in 0..<50 where NSRunningApplication.runningApplications(withBundleIdentifier: id).first?.isFinishedLaunching != true { usleep(100_000) }
    }
    guard let app = allowedApp(id) else { return }
    guardState.setTarget(id); bringForward(app)
    for _ in 0..<40 where guardState.mayType() && NSWorkspace.shared.frontmostApplication?.processIdentifier != app.processIdentifier { usleep(75_000) }
    guard allowedApp(id) != nil else { return }
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier else { return fail("The app did not come to the front") }
    onMain { if guardState.mayType() { bar.show(.working) } }
    reply(["ok": true, "did": "opened \(app.localizedName ?? id)"])
  case "elements":
    guard let app = allowedApp(id) else { return }
    guardedList(app, max: msg["max"] as? Int ?? 150, query: msg["query"] as? String)
  case "read":
    guard let app = allowedApp(id), let e = guardedEntry(msg, app) else { return }
    guard !isSecure(e.el) else { return fail("That is a password field") }
    reply(["ok": true, "text": String((str(e.el, kAXValueAttribute) ?? e.label).prefix(20_000))])
  case "focus":
    guard let app = readyToAct(id) else { return }
    seenPlace = focusedElement()
    reply((keyboardPlace(app) as [String: Any]).merging(["ok": true]) { a, _ in a })
  case "press":
    guard let app = readyToAct(id), let e = guardedEntry(msg, app) else { return }
    onMain { bar.ring(e.rect) }; usleep(350_000); onMain { bar.ring(nil) }
    guard let still = readyToAct(id), still.processIdentifier == app.processIdentifier, let e = guardedEntry(msg, app) else { return }
    // A text field gets the keyboard; nothing in its text (a link, a tick box) is clicked.
    if textRoles.contains(e.role) {
      return !isSecure(e.el) && focusField(e) ? reply(["ok": true, "did": "put the keyboard in the text field"]) : reply(["ok": false, "error": "The field did not take the keyboard", "code": "no_field"])
    }
    if actions(e.el).contains(kAXPressAction), AXUIElementPerformAction(e.el, kAXPressAction as CFString) == .success { return reply(["ok": true, "did": "pressed \"\(e.label)\""]) }
    clickInside(e, app) ? reply(["ok": true, "did": "clicked \"\(e.label)\""]) : fail("Another window covers it")
  case "set_text":
    guard let app = readyToAct(id), let e = guardedEntry(msg, app) else { return }
    guard !isSecure(e.el) else { pauseWork("password"); return reply(["ok": false, "error": "Paused", "code": "paused", "paused": "password"]) }
    guard textRoles.contains(e.role) else { return fail("#\(msg["id"] as? Int ?? -1) is not a field") }
    onMain { bar.ring(e.rect) }; usleep(350_000); onMain { bar.ring(nil) }
    guard let still = readyToAct(id), still.processIdentifier == app.processIdentifier, let e = guardedEntry(msg, app) else { return }
    guard !isSecure(e.el), textRoles.contains(e.role) else { return fail("That is not a text field any more") }
    AXUIElementSetAttributeValue(e.el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    let text = msg["text"] as? String ?? ""
    AXUIElementSetAttributeValue(e.el, kAXValueAttribute as CFString, text as CFString)
    if (str(e.el, kAXValueAttribute) ?? "") != text { return fail("The field did not take the text. Press it, then use type") }
    reply(["ok": true, "did": "filled \"\(e.label)\""])
  case "key":
    let k = (msg["keys"] as? String ?? "").lowercased().replacingOccurrences(of: " ", with: "")
    guard plainKeys.contains(k) || insideCombos.contains(k) else { return fail("This key is not allowed here") }
    guard let app = readyToAct(id), sameKeyboardPlace(msg, app) else { return }
    if let p = sendKeys(k) { return replyProblem(p) }
    reply(["ok": true, "did": "pressed \(k)"])
  case "type":
    guard let app = readyToAct(id), sameKeyboardPlace(msg, app) else { return }
    let text = msg["text"] as? String ?? ""
    guard !text.isEmpty else { return fail("There is no text") }
    guard !text.unicodeScalars.contains(where: isKeyScalar) else { return fail("This text holds keys, not only words") }
    let field = focusedElement().flatMap { textRoles.contains(str($0, kAXRoleAttribute) ?? "") ? $0 : nil }, before = field.map(textLength)
    /// Once a letter has gone out the answer is never "paused": that one is sent again after Continue, and the text would stand there twice.
    func tookOver(_ sent: String?) {
      let info = guardState.info
      if info.stopped || !info.active { return reply(["ok": false, "error": "The owner stopped it", "code": "stopped"]) }
      if let sent = sent { return reply(["ok": false, "error": sent, "code": "uncertain"]) }
      reply(["ok": false, "error": "Paused", "code": "paused", "paused": info.paused ?? "person"])
    }
    if let p = typeText(text, at: seenPlace) {
      if guardState.mayType() { return replyProblem(p) }
      return tookOver(p.uncertain ? "Only a part was typed before the owner took over" : nil)
    }
    // An app can have a field that takes no text (an empty place, a locked note): say so instead of "typed".
    if guardState.mayType(), let field = field, let before = before {
      guard before.length >= 0 || before.text != nil else { return reply(["ok": true, "did": "typed \(text.count) characters, but this app does not say whether they arrived; read the screen again"]) }
      var arrived = false
      for _ in 0..<20 { if textLength(field) != before { arrived = true; break }; usleep(50_000) }
      if !arrived { return reply(["ok": false, "error": "The text did not arrive in the field", "code": "not_typed"]) }
    }
    guardState.mayType() ? reply(["ok": true, "did": "typed \(text.count) characters"]) : tookOver("All letters were sent, then the owner took over")
  case "scroll":
    guard readyToAct(id) != nil else { return }
    scroll(Swift.max(-50, Swift.min(50, msg["amount"] as? Int ?? -5)), dry: false)
  default: fail("Unknown command")
  }
}

/// Like listElements, for one running app: with its plain text, and with things that have no name (they always ask first).
func guardedList(_ running: NSRunningApplication, max: Int, query: String?) {
  let app = AXUIElementCreateApplication(running.processIdentifier)
  wakeWebAccessibility(app)
  guard let window = frontWindow(app) else { return fail("\(running.localizedName ?? "The app") has no open window") }
  let winRect = frame(window) ?? .infinite, started = Date(), q = query?.lowercased()
  var queue: [AXUIElement] = [window], visited = 0, out: [[String: Any]] = []
  table = [:]; tableApp = running.localizedName ?? ""
  while !queue.isEmpty && visited < 6000 && out.count < max && Date().timeIntervalSince(started) < 3 {
    let el = queue.removeFirst(); visited += 1
    let role = str(el, kAXRoleAttribute) ?? ""
    if role == "AXMenuBar" || isSecure(el) || owner(el) != running.processIdentifier { continue }
    if let hidden = attr(el, "AXHidden") as? Bool, hidden { continue }
    let rect = frame(el) ?? .zero, onScreen = rect.width > 1 && rect.height > 1 && rect.intersects(winRect)
    let canAct = actionableRoles.contains(role) || actions(el).contains(kAXPressAction), isText = role == "AXStaticText"
    if (canAct || isText) && onScreen && role != "AXWindow" {
      let full = label(el, role: role), name = clip(full, 90)
      if q == nil || name.lowercased().contains(q!) || role.lowercased().contains(q!), !(isText && name.isEmpty) {
        let id = out.count + 1
        table[id] = Entry(el: el, role: role, label: name, rect: rect, full: full)
        var row: [String: Any] = ["id": id, "role": role.replacingOccurrences(of: "AX", with: ""), "label": name, "acts": canAct]
        if textRoles.contains(role), let v = str(el, kAXValueAttribute) { row["value"] = clip(v, 300) }
        out.append(row)
      }
      if role == "AXLink" || role == "AXButton" { continue }
    }
    queue.append(contentsOf: children(el))
  }
  reply(["ok": true, "app": tableApp, "window": clip(str(window, kAXTitleAttribute) ?? "", 90), "elements": out])
}

func runGuarded() -> Never {
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  bar = GuardBar()
  let parent = getppid()
  Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
    if getppid() != parent { exit(0) }
    guard guardState.info.active else { return }
    if screenLocked() { stopWork("locked") } else if !AXIsProcessTrusted() { stopWork("accessibility") } else if guardState.tooLong { stopWork("time") }
  }
  Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
      autoreleasepool {
        guard let data = line.data(using: .utf8), let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { fail("Could not read the command"); return }
        guardedCommand(msg)
      }
    }
    exit(0) // Girru closed: nothing stays behind.
  }
  app.run()
  exit(0)
}

// MARK: - Main loop

// The owner's switch (SCREEN-SWITCH-01) starts the helper with --guarded: only the apps the owner chose, a bar with
// Stop above every window, and nothing at all before an approved task begins. It never returns to the loop below.
if guarded { runGuarded() }

while let line = readLine(strippingNewline: true) {
  guard let data = line.data(using: .utf8),
        let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let cmd = msg["cmd"] as? String else { fail("Could not read the command"); continue }
  let dry = (msg["dry_run"] as? Bool) ?? false
  let needsAX: Set<String> = ["elements", "press", "set_text", "key", "type", "scroll"]
  if needsAX.contains(cmd) && !AXIsProcessTrusted() {
    reply(["ok": false, "error": "Accessibility permission is off", "permission": "accessibility"]); continue
  }
  switch cmd {
  case "ping": reply(["ok": true, "trusted": AXIsProcessTrusted()])
  case "apps":
    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
      .compactMap { $0.localizedName }
    reply(["ok": true, "apps": apps, "front": NSWorkspace.shared.frontmostApplication?.localizedName ?? ""])
  case "open": openApp((msg["app"] as? String) ?? "", dry: dry)
  case "open_url": openURL((msg["url"] as? String) ?? "", app: msg["app"] as? String, dry: dry)
  case "elements": listElements(appName: msg["app"] as? String, max: (msg["max"] as? Int) ?? 120, query: msg["query"] as? String)
  case "press": press(id: (msg["id"] as? Int) ?? -1, dry: dry)
  case "set_text": setText(id: (msg["id"] as? Int) ?? -1, text: (msg["text"] as? String) ?? "", submit: (msg["submit"] as? Bool) ?? false, dry: dry)
  case "key":
    let k = (msg["keys"] as? String) ?? ""
    if dry { reply(["ok": true, "dry_run": true, "would": "key \(k)"]) }
    else if let p = sendKeys(k) { replyProblem(p) }
    else { reply(["ok": true, "did": "key \(k)"]) }
  case "type":
    let t = (msg["text"] as? String) ?? ""
    if let f = focusedElement(), isSecure(f) { fail("A password field has the keyboard; Girru never types into it") }
    else if dry { reply(["ok": true, "dry_run": true, "would": "type \(t.count) characters"]) }
    else if let p = typeText(t, at: focusedElement()) { replyProblem(p) }
    else { reply(["ok": true, "did": "typed \(t.count) characters"]) }
  case "scroll": scroll((msg["amount"] as? Int) ?? -5, dry: dry)
  default: fail("Unknown command \(cmd)")
  }
}
