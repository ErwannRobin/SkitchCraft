import AppKit
import WebKit
// app page.html : a borderless window at (100,100 from the top left) 640x600 with a web view
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let H = NSScreen.main!.frame.height
print("screen", NSScreen.main!.frame, "scale", NSScreen.main!.backingScaleFactor); fflush(stdout)
let w = NSWindow(contentRect: NSRect(x: 100, y: H - 100 - 600, width: 640, height: 600), styleMask: [.borderless], backing: .buffered, defer: false)
let v = WKWebView(frame: NSRect(x: 0, y: 0, width: 640, height: 600))
let u = URL(fileURLWithPath: CommandLine.arguments[1])
v.loadFileURL(u, allowingReadAccessTo: u.deletingLastPathComponent())
w.contentView = v
w.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
app.run()
