// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import AppKit
import WebKit
import UserNotifications
import UniformTypeIdentifiers

@main
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var resources: URL!
    private var practiceWindow: NSWindow?
    private var practiceView: WKWebView?
    private var backtestWindow: NSWindow?
    private var backtestView: WKWebView?
    private var pendingReview: String?
    private var lastTestExport: URL?
    private let practiceTesting = CommandLine.arguments.contains("--practice-window-test")
    private let testing = ["--self-test","--backtest-test","--practice-window-test"].contains { CommandLine.arguments.contains($0) }
    private var smokeStarted = false

    static func main() {
        let application = NSApplication.shared
        let delegate = AppDelegate()
        application.delegate = delegate
        application.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { application.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
        makeMenu()
        if practiceTesting {
            Task {
                try await Task.sleep(for:.seconds(12))
                finishSmoke(["ok":false,"error":"Practice window navigation timed out"])
            }
            showPractice();return
        }
        Task {
            let settings = await UNUserNotificationCenter.current().notificationSettings()
            if CommandLine.arguments.contains("--backtest-only") || CommandLine.arguments.contains("--backtest-test") { showBacktest() }
            else { makeWindow(permission: permission(settings.authorizationStatus)) }
        }
    }

    func application(_ application:NSApplication, open urls:[URL]) {
        for url in urls where url.scheme == "candledock" {
            if url.host == "backtest" { showBacktest() }
            if url.host == "chart" { showChart() }
            if url.host == "practice" { showPractice() }
        }
    }

    private func permission(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .provisional, .ephemeral: "granted"
        case .denied: "denied"
        default: "default"
        }
    }

    private func makeMenu() {
        let bar = NSMenu()
        let applicationItem = NSMenuItem()
        let applicationMenu = NSMenu()
        applicationMenu.addItem(withTitle:tr("CandleDock 정보", "About CandleDock"), action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent:"")
        applicationMenu.addItem(.separator())
        applicationMenu.addItem(withTitle:tr("CandleDock 종료", "Quit CandleDock"), action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        applicationItem.submenu = applicationMenu
        bar.addItem(applicationItem)
        let editItem = NSMenuItem(title:tr("편집", "Edit"), action:nil, keyEquivalent:"")
        let edit = NSMenu(title:tr("편집", "Edit"))
        edit.addItem(withTitle:tr("실행 취소", "Undo"), action:Selector(("undo:")), keyEquivalent:"z")
        edit.addItem(withTitle:tr("잘라내기", "Cut"), action:#selector(NSText.cut(_:)), keyEquivalent:"x")
        edit.addItem(withTitle:tr("복사", "Copy"), action:#selector(NSText.copy(_:)), keyEquivalent:"c")
        edit.addItem(withTitle:tr("붙여넣기", "Paste"), action:#selector(NSText.paste(_:)), keyEquivalent:"v")
        edit.addItem(withTitle:tr("모두 선택", "Select All"), action:#selector(NSText.selectAll(_:)), keyEquivalent:"a")
        editItem.submenu = edit
        bar.addItem(editItem)
        let viewItem = NSMenuItem(title:tr("보기", "View"), action:nil, keyEquivalent:"")
        let view = NSMenu(title:tr("보기", "View"))
        view.addItem(withTitle:tr("가상매매 전용 창", "Paper Trading Window"), action:#selector(showPractice), keyEquivalent:"")
        view.addItem(withTitle:tr("백테스트 전용 창", "Backtest Window"), action:#selector(showBacktest), keyEquivalent:"b")
        view.addItem(withTitle:tr("차트 창", "Chart Window"), action:#selector(showChart), keyEquivalent:"n")
        view.addItem(withTitle:tr("새로고침", "Reload"), action:#selector(reload), keyEquivalent:"r")
        viewItem.submenu = view
        bar.addItem(viewItem)
        NSApplication.shared.mainMenu = bar
    }

    private func makeChartView(permission: String) -> WKWebView {
        guard let root = Bundle.main.resourceURL else { fatalError(tr("앱 리소스를 찾지 못했습니다.", "App resources not found.")) }
        resources = root.appendingPathComponent("Web", isDirectory:true)
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = testing ? .nonPersistent() : .default()
        configuration.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"desktop")
        let bridge = (try? String(contentsOf:root.appendingPathComponent("bridge.js"), encoding:.utf8)) ?? ""
        let script = "window.__funnestPermission = '\(permission)';window.__funnestSelfTest = \(testing);\n" + bridge
        configuration.userContentController.addUserScript(WKUserScript(source:script, injectionTime:.atDocumentStart, forMainFrameOnly:true))
        configuration.preferences.isElementFullscreenEnabled = true
        let view = WKWebView(frame:.zero, configuration:configuration)
        view.navigationDelegate = self
        view.isInspectable = testing
        return view
    }

    private func makeWindow(permission: String) {
        webView = makeChartView(permission:permission)
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1440,height:900)
        let size = NSSize(width:min(1440,screen.width-40), height:min(1000,screen.height-60))
        window = NSWindow(contentRect:NSRect(origin:.zero,size:size), styleMask:[.titled,.closable,.miniaturizable,.resizable], backing:.buffered, defer:false)
        window.title = "CandleDock"
        window.minSize = NSSize(width:800,height:600)
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps:true)
        webView.loadFileURL(resources.appendingPathComponent("index.html"), allowingReadAccessTo:resources)
    }

    @objc private func showChart() {
        if window == nil { makeWindow(permission:"default") }
        else { window.makeKeyAndOrderFront(nil) }
    }
    @objc private func showPractice() {
        openPractice(symbol:nil,resolution:nil)
    }

    private func openPractice(symbol:String?,resolution:String?) {
        if let practiceWindow {
            practiceWindow.makeKeyAndOrderFront(nil)
            NSApplication.shared.activate(ignoringOtherApps:true)
            return
        }
        let view = makeChartView(permission:"default")
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1440,height:900)
        let frame = NSRect(x:0,y:0,width:min(1460,screen.width-40),height:min(1000,screen.height-50))
        let child = NSWindow(contentRect:frame,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        child.title = tr("CandleDock · 가상매매", "CandleDock · Paper Trading")
        child.minSize = NSSize(width:820,height:620)
        child.isReleasedWhenClosed = false
        child.delegate = self
        child.contentView = view
        practiceWindow = child
        practiceView = view
        let launchOptions = ["symbol":symbol ?? "BINANCE-PERP:BTCUSDT","resolution":resolution ?? "15"]
        if let data = try? JSONEncoder().encode(launchOptions),let json=String(data:data,encoding:.utf8) {
            view.configuration.userContentController.addUserScript(WKUserScript(
                source:"window.__funnestPracticeWindow = \(json);",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        view.loadFileURL(resources.appendingPathComponent("index.html"),allowingReadAccessTo:resources)
        child.center()
        child.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps:true)
    }

    func windowWillClose(_ notification:Notification) {
        guard let closing=notification.object as? NSWindow,closing===practiceWindow else{return}
        practiceView?.configuration.userContentController.removeScriptMessageHandler(forName:"desktop",contentWorld:.page)
        closing.contentView=nil
        practiceView=nil
        practiceWindow=nil
    }

    @objc private func showBacktest() {
        if let backtestWindow { backtestWindow.makeKeyAndOrderFront(nil);return }
        guard let root=Bundle.main.resourceURL else { return }
        resources=root.appendingPathComponent("Web",isDirectory:true)
        let configuration=WKWebViewConfiguration()
        configuration.websiteDataStore=testing ? .nonPersistent() : .default()
        configuration.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"desktop")
        let bridge=((try? String(contentsOf:root.appendingPathComponent("bridge.js"),encoding:.utf8)) ?? "") + (testing ? "\nwindow.__legacyErrors=[];addEventListener('error',e=>__legacyErrors.push(e.message));" : "")
        configuration.userContentController.addUserScript(WKUserScript(source:bridge,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        let view=WKWebView(frame:.zero,configuration:configuration)
        view.navigationDelegate=self;view.isInspectable=testing
        let screen=NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1400,height:950)
        let frame=NSRect(x:0,y:0,width:min(1360,screen.width-40),height:min(960,screen.height-50))
        let child=NSWindow(contentRect:frame,styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        child.title=tr("CandleDock · 백테스트", "CandleDock · Backtest");child.minSize=NSSize(width:900,height:650)
        child.isReleasedWhenClosed=false;child.contentView=view;child.center();child.makeKeyAndOrderFront(nil)
        backtestWindow=child;backtestView=view
        view.loadFileURL(resources.appendingPathComponent("backtest/general.html"),allowingReadAccessTo:resources)
        NSApplication.shared.activate(ignoringOtherApps:true)
    }
    @objc private func reload() {
        if NSApplication.shared.keyWindow === practiceWindow { practiceView?.reload() }
        else if NSApplication.shared.keyWindow === backtestWindow { backtestView?.reload() }
        else { webView?.reload() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        BacktestWorker.terminateAll()
        practiceView?.configuration.userContentController.removeScriptMessageHandler(forName:"desktop",contentWorld:.page)
        backtestView?.configuration.userContentController.removeScriptMessageHandler(forName:"desktop",contentWorld:.page)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName:"desktop",contentWorld:.page)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              message.frameInfo.request.url?.path.hasPrefix(resources.path + "/") == true,
              let body = message.body as? [String:Any], let action = body["action"] as? String else {
            replyHandler(nil,tr("앱 내부 요청만 허용됩니다.", "Only in-app requests are allowed."))
            return
        }
        Task {
            do {
                switch action {
                case "openPractice":
                    openPractice(symbol:body["symbol"] as? String,resolution:body["resolution"] as? String)
                    replyHandler(true,nil)
                case "openBacktest": showBacktest();replyHandler(true,nil)
                case "openChart": showChart();replyHandler(true,nil)
                case "backtest":
                    let input=try JSONSerialization.data(withJSONObject:body)
                    guard let executable=Bundle.main.resourceURL?.appendingPathComponent("Backtest/BacktestWorker") else { throw MarketAPI.RequestError.invalidRequest }
                    let directory=testing ? URL(fileURLWithPath:"/private/tmp/candledock-backtest-test") : FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("CandleDock/Backtest")
                    let output=try await BacktestWorker.run(input,executable:executable,dataDirectory:directory)
                    replyHandler(try JSONSerialization.jsonObject(with:output),nil)
                case "reviewBacktest":
                    guard let result=body["result"] as? [String:Any] else { throw MarketAPI.RequestError.invalidRequest }
                    let data=try JSONSerialization.data(withJSONObject:result)
                    guard data.count <= 50_000_000,let json=String(data:data,encoding:.utf8) else { throw MarketAPI.RequestError.invalidRequest }
                    let wasReady=webView != nil
                    pendingReview=json;showChart()
                    if wasReady { deliverReview() }
                    replyHandler(true,nil)
                case "exportFile":
                    guard let encoded=body["data"] as? String,encoded.count<=40_000_000,let data=Data(base64Encoded:encoded) else { throw MarketAPI.RequestError.invalidRequest }
                    if testing {
                        let target=URL(fileURLWithPath:"/private/tmp/candledock-legacy-export.csv")
                        try data.write(to:target,options:.atomic);lastTestExport=target;replyHandler(true,nil);return
                    }
                    let save=NSSavePanel()
                    save.nameFieldStringValue=String((body["name"] as? String ?? "backtest.csv").replacingOccurrences(of:"/",with:"-").prefix(120))
                    let response=await withCheckedContinuation { continuation in
                        save.beginSheetModal(for:message.webView?.window ?? window) { continuation.resume(returning:$0) }
                    }
                    if response == .OK,let url=save.url { try data.write(to:url,options:.atomic);replyHandler(true,nil) }
                    else { replyHandler(false,nil) }
                case "market":
                    guard let path = body["path"] as? String else { throw MarketAPI.RequestError.invalidRequest }
                    replyHandler(try await (path.hasPrefix("/api/crypto/") ? CryptoAPI.fetch(path:path) : MarketAPI.fetch(path:path)),nil)
                case "requestPermission":
                    _ = try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound,.badge])
                    let settings = await UNUserNotificationCenter.current().notificationSettings()
                    replyHandler(permission(settings.authorizationStatus),nil)
                case "readFile":
                    if testing,let sample=Bundle.main.url(forResource:"trade-import-example",withExtension:"csv") {
                        replyHandler(["name":"trade-import-example.csv","text":try String(contentsOf:sample,encoding:.utf8)],nil)
                        return
                    }
                    let picker=NSOpenPanel()
                    picker.allowedContentTypes=[.commaSeparatedText,.json,.plainText]
                    picker.allowsMultipleSelection=false
                    picker.canChooseDirectories=false
                    let response=await withCheckedContinuation { continuation in
                        picker.beginSheetModal(for:message.webView?.window ?? window) { result in continuation.resume(returning:result) }
                    }
                    guard response == .OK,let url=picker.url else { replyHandler(nil,nil);return }
                    let text=try await NativeFileReader.read(url)
                    replyHandler(["name":url.lastPathComponent,"text":text],nil)
                case "saveFile":
                    guard let text = body["content"] as? String, text.utf8.count <= 5_000_000 else { throw MarketAPI.RequestError.invalidRequest }
                    if testing {
                        try text.write(to:URL(fileURLWithPath:"/private/tmp/funnest-native-export.csv"),atomically:true,encoding:.utf8)
                        replyHandler(true,nil)
                        return
                    }
                    let save = NSSavePanel()
                    save.allowedContentTypes = [.commaSeparatedText]
                    save.nameFieldStringValue = String((body["name"] as? String ?? "practice.csv").replacingOccurrences(of:"/",with:"-").prefix(120))
                    let response = await withCheckedContinuation { continuation in
                        save.beginSheetModal(for:message.webView?.window ?? window) { result in continuation.resume(returning:result) }
                    }
                    if response == .OK, let url=save.url { try text.write(to:url,atomically:true,encoding:.utf8);replyHandler(true,nil) }
                    else { replyHandler(false,nil) }
                case "telegramInbox", "telegramInboxDismiss":
                    guard message.webView === webView, !testing else { replyHandler([],nil);return }
                    let folder = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
                        .appendingPathComponent("CandleDock/MCP Alerts",isDirectory:true)
                    if action == "telegramInboxDismiss" {
                        guard let id=body["id"] as? String, UUID(uuidString:id) != nil else { throw MarketAPI.RequestError.invalidRequest }
                        try FileManager.default.removeItem(at:folder.appendingPathComponent(id+".json"))
                        replyHandler(true,nil)
                    } else {
                        let files = (try? FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:[.isRegularFileKey,.fileSizeKey,.isSymbolicLinkKey])) ?? []
                        var drafts: [[String:Any]] = []
                        for file in files.sorted(by:{$0.lastPathComponent < $1.lastPathComponent}).prefix(48) {
                            let id=file.deletingPathExtension().lastPathComponent
                            guard file.pathExtension=="json", UUID(uuidString:id) != nil,
                                let values=try? file.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey,.isSymbolicLinkKey]),
                                values.isRegularFile == true, values.isSymbolicLink != true, (values.fileSize ?? 4097) <= 4096,
                                let data=try? Data(contentsOf:file),data.count <= 4096,
                                var draft=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else {continue}
                            draft["id"]=id
                            drafts.append(draft)
                        }
                        replyHandler(drafts,nil)
                    }
                case "telegramStatus", "telegramSave", "telegramRemove", "telegramSend":
                    guard message.webView === webView else { throw MarketAPI.RequestError.invalidRequest }
                    switch action {
                    case "telegramStatus":
                        replyHandler(try TelegramAlerts.stored() != nil,nil)
                    case "telegramSave":
                        guard let token=body["token"] as? String, let chatID=body["chatID"] as? String else { throw TelegramAlerts.Failure.invalidCredentials }
                        try TelegramAlerts.save(token:token,chatID:chatID)
                        replyHandler(true,nil)
                    case "telegramRemove":
                        try TelegramAlerts.remove()
                        replyHandler(true,nil)
                    default:
                        guard let text=body["text"] as? String else { throw TelegramAlerts.Failure.invalidMessage }
                        try await TelegramAlerts.send(text)
                        replyHandler(true,nil)
                    }
                case "notify":
                    let content = UNMutableNotificationContent()
                    content.title = String((body["title"] as? String ?? "CandleDock").prefix(160))
                    content.body = String((body["body"] as? String ?? "").prefix(2000))
                    content.sound = .default
                    let identifier = body["tag"] as? String ?? UUID().uuidString
                    try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier:identifier, content:content, trigger:nil))
                    replyHandler(true,nil)
                default: replyHandler(nil,tr("지원하지 않는 앱 요청입니다.", "Unsupported app request."))
                }
            } catch {
                if action == "market" { replyHandler(["status":502,"body":["error":error.localizedDescription]],nil) }
                else { replyHandler(nil,error.localizedDescription) }
            }
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner,.sound] }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel);return }
        if url.isFileURL && url.path.hasPrefix(resources.path + "/") { decisionHandler(.allow) }
        else {
            if navigationAction.navigationType == .linkActivated && ["https","http"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        }
    }
    private func deliverReview() {
        guard let json=pendingReview, !webView.isLoading else { return }
        webView.evaluateJavaScript("typeof window.receiveLegacyBacktest==='function' ? (void window.receiveLegacyBacktest(\(json)), true) : false") { [weak self] result,error in
            guard error == nil,result as? Bool == true,self?.pendingReview == json else { return }
            self?.pendingReview=nil
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === self.webView { deliverReview() }

        if practiceTesting {
            guard webView === practiceView,!smokeStarted else{return}
            smokeStarted=true
            Task { await practiceWindowSmokeTest(webView) }
            return
        }
        if testing && !smokeStarted {
            smokeStarted = true
            Task { if CommandLine.arguments.contains("--backtest-test") { await backtestSmokeTest() } else { await smokeTest() } }
        }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        if testing { finishSmoke(["ok":false,"error":error.localizedDescription]) }
    }

    private func evaluate(_ source: String) async throws -> Any {
        try await webView.evaluateJavaScript(source) ?? NSNull()
    }
    private func waitForChart(symbol: String? = nil) async throws {
        for _ in 0..<160 {
            let check = "Boolean(window.chart && chart.bars.length > 365" + (symbol.map { " && chart.symbolInfo?.symbol === '\($0)'" } ?? "") + ")"
            if (try? await evaluate(check)) as? Bool == true { return }
            try await Task.sleep(for:.milliseconds(250))
        }
        let detail = (try? await evaluate("JSON.stringify({text:document.body.innerText.slice(0,1600),ready:document.readyState,native:window.__funnestDesktop,url:location.href})")) ?? "unknown"
        throw NSError(domain:"ChartSmoke",code:1,userInfo:[NSLocalizedDescriptionKey:"Chart timeout: \(detail)"])
    }
    private func waitFor(_ condition: String, attempts: Int = 80) async throws {
        for _ in 0..<attempts {
            if (try? await evaluate(condition)) as? Bool == true { return }
            try await Task.sleep(for:.milliseconds(150))
        }
        let detail=(try? await evaluate("document.getElementById('practice-message')?.textContent || document.body.innerText.slice(0,1000)")) ?? "unknown"
        throw NSError(domain:"ChartSmoke",code:3,userInfo:[NSLocalizedDescriptionKey:"Condition timeout: \(condition) · \(detail)"])
    }
    private func smokeTest() async {
        do {
            try await waitForChart()
            let initial = try await evaluate("JSON.stringify({symbol:chart.symbolInfo.symbol,bars:chart.bars.length,indicators:chart.getIndicators().map(c=>c.type),native:window.__funnestDesktop,permission:Notification.permission,url:location.href})")
            _ = try await evaluate("if(!document.getElementById('extended-hours').disabled)throw Error('daily button');void widget.setSymbol('AAPL','3')")
            try await waitFor("chart.currentResolution==='3' && chart.bars.length>80 && chart.bars.every(b=>b.time%180000===0)")
            _ = try await evaluate("void widget.setSymbol('AAPL','60')")
            try await waitFor("chart.currentResolution==='60' && !document.getElementById('extended-hours').disabled")
            let regularCount = try await evaluate("chart.bars.length") as? Int ?? 0
            _ = try await evaluate("document.getElementById('extended-hours').click()")
            try await waitFor("!document.getElementById('extended-hours').disabled && chart.bars.some(b=>b.marketSession==='pre') && chart.bars.some(b=>b.marketSession==='post')")
            let extendedCount = try await evaluate("chart.bars.length") as? Int ?? 0
            guard extendedCount > regularCount else {
                throw NSError(domain:"ChartSmoke",code:4,userInfo:[NSLocalizedDescriptionKey:"Extended hours did not add candles"])
            }
            _ = try await evaluate("document.getElementById('extended-hours').click()")
            try await waitFor("!document.getElementById('extended-hours').disabled && chart.bars.every(b=>!b.marketSession) && localStorage.getItem('fnc-extended-hours')==='off'")
            _ = try await evaluate("void widget.setSymbol('AAPL','1D')")
            try await waitFor("chart.currentResolution==='1D' && document.getElementById('extended-hours').disabled")

            _ = try await evaluate("document.getElementById('macd-toggle').click(); if(chart.getIndicators().find(c=>c.type==='macd-strategy').visible!==false)throw Error('toggle'); document.getElementById('macd-toggle').click();")
            _ = try await evaluate("document.getElementById('price-lines').click();document.getElementById('line-price').value='333';document.getElementById('line-name').value='연습 지지선';document.getElementById('line-color').value='#16a34a';document.getElementById('line-dash').value='dashed';document.getElementById('line-width').value='4';document.getElementById('line-form').requestSubmit();document.getElementById('line-close').click();if(!chart.getDrawings().some(d=>d.style?.text==='연습 지지선'&&d.points[0].price===333&&d.style.width===4&&d.style.dash==='dashed'))throw Error('price line');")
            _ = try await evaluate("const c=chart.getIndicators().find(c=>c.type==='custom-five-ma');chart.updateIndicator(c.id,{params:{...c.params,p1:7}})")
            webView.reload()
            try await Task.sleep(for:.milliseconds(700))
            try await waitForChart()
            try await waitFor("chart.getIndicators().some(c=>c.type==='custom-five-ma'&&c.params.p1===7)&&chart.getDrawings().some(d=>d.style?.text==='연습 지지선')")
            _ = try await evaluate("const c=chart.getIndicators().find(c=>c.type==='custom-five-ma');chart.updateIndicator(c.id,{params:{...c.params,p1:5}});document.getElementById('backtest-toggle').click();document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("document.getElementById('practice-strategy').value='macd-risk';document.getElementById('practice-strategy').dispatchEvent(new Event('change'));document.getElementById('practice-size-mode').value='amount';document.getElementById('practice-size-mode').dispatchEvent(new Event('change'));document.getElementById('practice-size-amount').value='10';document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("if(chart.trading.executionList.filter(f=>f.side==='buy').some(f=>Math.abs(f.price*f.quantity-10)>.00001))throw Error('fixed amount');document.getElementById('practice-size-mode').value='allocation';document.getElementById('practice-size-mode').dispatchEvent(new Event('change'));")
            _ = try await evaluate("document.getElementById('practice-strategy').value='rules';document.getElementById('practice-strategy').dispatchEvent(new Event('change'));document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("document.getElementById('practice-strategy').value='code';document.getElementById('practice-strategy').dispatchEvent(new Event('change'));document.getElementById('practice-code').value=\"if(ctx.index%20===0)return 'long';if(ctx.index%20===10)return 'flat';return 'hold';\";document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            try await waitFor("chart.trading.executionList.length>0")
            let codeFills = try await evaluate("chart.trading.executionList.length")
            _ = try await evaluate("document.getElementById('practice-export').click()")
            try await waitFor("/CSV를 저장|CSV saved/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("document.getElementById('practice-code').value='while(true){}';document.getElementById('practice-backtest').click();")
            try await waitFor("/5초|5 seconds/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("document.getElementById('practice-toggle').click();document.getElementById('practice-buy').click();if(chart.trading.executionList.length!==1)throw Error('manual buy');document.getElementById('practice-flat').click();if(chart.trading.executionList.length!==2)throw Error('manual flat');")
            _ = try await evaluate("document.getElementById('practice-order-mode').value='amount';document.getElementById('practice-order-mode').dispatchEvent(new Event('change'));document.getElementById('practice-amount').value='10';document.getElementById('practice-buy').click();const fill=chart.trading.executionList.at(-1);if(Math.abs(fill.price*fill.quantity-10)>.00001)throw Error('manual amount');document.getElementById('practice-flat').click();document.getElementById('practice-order-mode').value='quantity';document.getElementById('practice-order-mode').dispatchEvent(new Event('change'));")
            _ = try await evaluate("void widget.setSymbol('005930.KS','1D')")
            try await waitForChart(symbol:"005930.KS")
            let koreanBars = try await evaluate("chart.bars.length")
            _ = try await evaluate("void widget.setSymbol('BINANCE:BTCUSDT','1D')")
            try await waitForChart(symbol:"BINANCE:BTCUSDT")
            let binanceBars = try await evaluate("chart.bars.length")
            _ = try await evaluate("void widget.setSymbol('BINANCE:BTCUSDT','3')")
            try await waitFor("chart.symbolInfo?.symbol==='BINANCE:BTCUSDT' && chart.currentResolution==='3' && chart.bars.length>100 && chart.bars.every(b=>b.time%180000===0)")
            _ = try await evaluate("void widget.setSymbol('BINANCE:BTCUSDT','1M')")
            try await waitFor("chart.symbolInfo?.symbol==='BINANCE:BTCUSDT' && chart.currentResolution==='1M' && chart.bars.length>24 && chart.bars.length<40")
            _ = try await evaluate("void widget.setSymbol('HYPERLIQUID:BTC','1D')")
            try await waitForChart(symbol:"HYPERLIQUID:BTC")
            let hyperliquidBars = try await evaluate("chart.bars.length")
            _ = try await evaluate("void widget.setSymbol('HYPERLIQUID:BTC','3')")
            try await waitFor("chart.symbolInfo?.symbol==='HYPERLIQUID:BTC' && chart.currentResolution==='3' && chart.bars.length>100 && chart.bars.every(b=>b.time%180000===0)")
            _ = try await evaluate("void widget.setSymbol('HYPERLIQUID:BTC','1W')")
            try await waitFor("chart.symbolInfo?.symbol==='HYPERLIQUID:BTC' && chart.currentResolution==='1W' && chart.bars.length>100 && chart.bars.length<750")
            _ = try await evaluate("void widget.setSymbol('AAPL','1W')")
            try await waitFor("chart.symbolInfo?.symbol==='AAPL' && chart.currentResolution==='1W' && chart.bars.length>450 && chart.bars.length<550")
            _ = try await evaluate("void widget.setSymbol('AAPL','1M')")
            try await waitFor("chart.symbolInfo?.symbol==='AAPL' && chart.currentResolution==='1M' && chart.bars.length>110 && chart.bars.length<130")
            _ = try await evaluate("document.getElementById('backtest-toggle').click();document.getElementById('practice-strategy').value='macd';document.getElementById('practice-strategy').dispatchEvent(new Event('change'));document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("void widget.setSymbol('AAPL','1D')")
            try await waitForChart(symbol:"AAPL")
            _ = try await evaluate("document.getElementById('practice-strategy').value='macd';document.getElementById('practice-strategy').dispatchEvent(new Event('change'));document.getElementById('practice-backtest').click();")
            try await waitFor("/백테스트 완료|Backtest complete/.test(document.getElementById('practice-message').textContent)")
            _ = try await evaluate("document.getElementById('trade-review-toggle').click();document.getElementById('review-file').click();")
            try await waitFor("document.getElementById('review-dataset').options.length>0")
            _ = try await evaluate("document.getElementById('review-symbol').value='AAPL';document.getElementById('review-apply').click()")
            try await waitFor("/3건 표시|3 shown/.test(document.getElementById('review-message').textContent)")
            _ = try await evaluate("document.querySelector('#review-rows tr').click();if(chart.trading.executionList.length!==3||tradeReview.readState().mode!=='import'||tradeReview.readState().closed[0].entry.price!==300)throw Error('CSV markers');")
            try await Task.sleep(for:.milliseconds(250))
            if let screenshot = argument(after:"--screenshot") {
                let image = try await webView.takeSnapshot(configuration:nil)
                if let tiff=image.tiffRepresentation,let bitmap=NSBitmapImageRep(data:tiff),let png=bitmap.representation(using:.png,properties:[:]) {try png.write(to:URL(fileURLWithPath:screenshot))}
            }
            finishSmoke(["ok":true,"initial":initial,"koreanBars":koreanBars,"binanceBars":binanceBars,"hyperliquidBars":hyperliquidBars,"settingsRestored":true,"priceLines":true,"paperManual":true,"amountOrders":true,"macdRisk":true,"weeklyMonthly":true,"threeMinuteBars":true,"regularHourlyBars":regularCount,"extendedHourlyBars":extendedCount,"macdAndRulesBacktest":true,"codeStrategyFills":codeFills,"runawayCodeTimeout":true,"csvTradeOverlay":true])
        } catch { finishSmoke(["ok":false,"error":error.localizedDescription]) }
    }
    private func practiceWindowSmokeTest(_ view:WKWebView) async {
        do {
            let loaded = try await view.evaluateJavaScript("document.body.dataset.workspace==='practice' && !document.getElementById('practice-panel').hidden && Boolean(document.querySelector('#futures-activity'))")
            guard loaded as? Bool == true, let first=practiceWindow else {
                finishSmoke(["ok":false,"error":"Practice workspace did not load"]);return
            }
            showPractice()
            guard practiceWindow === first else { finishSmoke(["ok":false,"error":"Duplicate practice window"]);return }
            finishSmoke(["ok":true,"standalonePractice":true,"singlePracticeWindow":true])
        } catch { finishSmoke(["ok":false,"error":error.localizedDescription]) }
    }

    private func backtestSmokeTest() async {
        do {
            guard let view=backtestView else { throw MarketAPI.RequestError.invalidRequest }
            for name in ["general","special-genesis","special-raore_infinite","special-raore_vr","special-raore_vr_fix_buy","special-raore_vr_v2","special-v2_ma","compare","portfolios","dashboard"] {
                view.loadFileURL(resources.appendingPathComponent("backtest/\(name).html"),allowingReadAccessTo:resources)
                for _ in 0..<100 {
                    try await Task.sleep(for:.milliseconds(100))
                    if (try? await view.evaluateJavaScript("location.pathname.endsWith('/\(name).html') && document.readyState==='complete' && Boolean(document.getElementById('legacy-review'))")) as? Bool == true { break }
                }
                let errors=try await view.evaluateJavaScript("JSON.stringify(window.__legacyErrors||[])") as? String
                guard errors == "[]" else { throw NSError(domain:"BacktestSmoke",code:1,userInfo:[NSLocalizedDescriptionKey:"\(name): \(errors ?? "missing")"]) }
            }
            view.loadFileURL(resources.appendingPathComponent("backtest/general.html"),allowingReadAccessTo:resources)
            try await Task.sleep(for:.seconds(1))
            let script="""
            window.__backtestDone=false;window.__backtestError='';
            void (async()=>{
              try{
                const payload={strategy_type:'accumulate',tickers:['AAPL'],amounts:[100],seed_amount:1000,frequency:'1W',start_date:'2024-01-01',end_date:'2024-07-01',price_basis:'open',reinvest_dividend:true};
                const result=await (await fetch('/api/backtest/general',{method:'POST',body:JSON.stringify(payload)})).json();
                if(!result.ok||!result.results[0]?.chart_data?.length||!result.results[0]?.trades?.length)throw Error(JSON.stringify(result));
                window._lastResult=result;renderResult(result);window.__backtestDone=true;
              }catch(e){window.__backtestError=String(e);}
            })();
            """
            _=try await view.evaluateJavaScript(script)
            var ready=false
            for _ in 0..<1200 {
                try await Task.sleep(for:.milliseconds(200))
                let error=(try? await view.evaluateJavaScript("window.__backtestError")) as? String ?? ""
                if !error.isEmpty { throw NSError(domain:"BacktestSmoke",code:2,userInfo:[NSLocalizedDescriptionKey:error]) }
                if (try? await view.evaluateJavaScript("window.__backtestDone")) as? Bool == true { ready=true;break }
            }
            guard ready else { throw NSError(domain:"BacktestSmoke",code:3,userInfo:[NSLocalizedDescriptionKey:"Backtest timeout"]) }
            if let path=argument(after:"--screenshot"),let image=try? await view.takeSnapshot(configuration:nil),let data=image.tiffRepresentation,let rep=NSBitmapImageRep(data:data),let png=rep.representation(using:.png,properties:[:]) { try png.write(to:URL(fileURLWithPath:path)) }
            _=try await view.evaluateJavaScript("downloadDailyCSV()")
            for _ in 0..<50 {
                try await Task.sleep(for:.milliseconds(100))
                if lastTestExport != nil { break }
            }
            let exportedCSV=try lastTestExport.map { try String(contentsOf:$0,encoding:.utf8) }
            guard let csv=exportedCSV,csv.contains("날짜") || csv.contains("Date") else { throw NSError(domain:"BacktestSmoke",code:5,userInfo:[NSLocalizedDescriptionKey:"Native CSV export failed"]) }
            _=try await view.evaluateJavaScript("document.getElementById('legacy-review').click()")
            for _ in 0..<200 {
                try await Task.sleep(for:.milliseconds(200))
                if webView != nil,(try? await evaluate("Boolean(chart?.symbolInfo?.symbol.startsWith('BACKTEST:') && chart.bars.length>100 && tradeReview.readState().sourceCount>0)")) as? Bool == true {
                    let detail=try await evaluate("JSON.stringify({bars:chart.bars.length,fills:tradeReview.readState().sourceCount,firstClose:chart.bars[0].close,priceBasis:chart.symbolInfo.exchange})")
                    webView.reload()
                    _=try await view.evaluateJavaScript("document.getElementById('legacy-review').click()")
                    var restored=false
                    for _ in 0..<200 {
                        try await Task.sleep(for:.milliseconds(150))
                        if (try? await evaluate("Boolean(chart?.symbolInfo?.symbol.startsWith('BACKTEST:') && tradeReview.readState().sourceCount>0)")) as? Bool == true { restored=true;break }
                    }
                    guard restored else { throw NSError(domain:"BacktestSmoke",code:6,userInfo:[NSLocalizedDescriptionKey:"Review delivery during reload failed"]) }
                    finishSmoke(["ok":true,"pages":10,"standalone":true,"nativeCSVExport":true,"reviewDuringReload":true,"bundledWorker":true,"liveBacktest":true,"chartReview":detail]);return
                }
            }
            throw NSError(domain:"BacktestSmoke",code:4,userInfo:[NSLocalizedDescriptionKey:"Chart review timeout"])
        } catch { finishSmoke(["ok":false,"error":error.localizedDescription]) }
    }
    private func argument(after name: String) -> String? {
        guard let index=CommandLine.arguments.firstIndex(of:name),index+1<CommandLine.arguments.count else { return nil }
        return CommandLine.arguments[index+1]
    }
    private func finishSmoke(_ result: [String:Any]) {
        if let path=argument(after:"--report"),let data=try? JSONSerialization.data(withJSONObject:result,options:[.prettyPrinted,.sortedKeys]) { try? data.write(to:URL(fileURLWithPath:path)) }
        NSApplication.shared.terminate(nil)
    }
}
