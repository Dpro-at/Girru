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
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

// MARK: - Output

func reply(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
        let line = String(data: data, encoding: .utf8) else {
    print("{\"ok\":false,\"error\":\"Could not write the answer\"}")
    return
  }
  print(line)
}

func fail(_ message: String) { reply(["ok": false, "error": message]) }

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

struct Entry { let el: AXUIElement; let role: String; let label: String; let rect: CGRect }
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
  let src = CGEventSource(stateID: .hidSystemState)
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

func sendKeys(_ combo: String) -> Bool {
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
  guard let code = key else { return false }
  let src = CGEventSource(stateID: .hidSystemState)
  let down = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: true)
  let up = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: false)
  down?.flags = flags; up?.flags = flags
  down?.post(tap: .cghidEventTap); usleep(15_000); up?.post(tap: .cghidEventTap)
  return true
}

func typeText(_ text: String) {
  let src = CGEventSource(stateID: .hidSystemState)
  for chunk in text.map({ String($0) }) {
    let units = Array(chunk.utf16)
    let down = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: true)
    let up = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: false)
    down?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    up?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
    down?.post(tap: .cghidEventTap); up?.post(tap: .cghidEventTap)
    usleep(4_000)
  }
}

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
    _ = sendKeys("cmd+a")
    typeText(text)
    how = "typing"
  }
  if submit { usleep(60_000); _ = sendKeys("return") }
  reply(["ok": true, "did": what, "how": how])
}

func scroll(_ amount: Int, dry: Bool) {
  if dry { return reply(["ok": true, "dry_run": true, "would": "scroll \(amount)"]) }
  CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1, wheel1: Int32(amount), wheel2: 0, wheel3: 0)?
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

// MARK: - Main loop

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
    else { sendKeys(k) ? reply(["ok": true, "did": "key \(k)"]) : fail("Unknown key \(k)") }
  case "type":
    let t = (msg["text"] as? String) ?? ""
    if let f = focusedElement(), isSecure(f) { fail("A password field has the keyboard; Girru never types into it") }
    else if dry { reply(["ok": true, "dry_run": true, "would": "type \(t.count) characters"]) }
    else { typeText(t); reply(["ok": true, "did": "typed \(t.count) characters"]) }
  case "scroll": scroll((msg["amount"] as? Int) ?? -5, dry: dry)
  default: fail("Unknown command \(cmd)")
  }
}
