import SwiftUI
import UIKit
import WebKit

@MainActor struct WebAppView: View {
    @State private var failed = false
    @State private var retry = 0
    private let endpoint: WebAppEndpoint?

    init() {
        let value = Bundle.main.object(forInfoDictionaryKey: "WEB_APP_URL") as? String
        #if DEBUG
        endpoint = WebAppEndpoint(value, allowsHTTP: true)
        #else
        endpoint = WebAppEndpoint(value, allowsHTTP: false)
        #endif
    }

    var body: some View {
        ZStack {
            if let endpoint {
                WebAppSurface(endpoint: endpoint, failed: $failed, retry: retry)
                    .ignoresSafeArea(.keyboard, edges: .bottom)
                if failed {
                    status(t("暂时无法连接 YoTrip", "Could not connect to YoTrip.")) {
                        Button(t("重试", "Retry")) { failed = false; retry += 1 }
                            .buttonStyle(.borderedProminent)
                    }
                }
            } else {
                status(t("请在项目中设置 YoTrip 网站地址", "Configure the YoTrip website address in the project.")) { EmptyView() }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(OWVisual.bg.ignoresSafeArea())
    }

    private func status<Actions: View>(_ message: String, @ViewBuilder actions: () -> Actions) -> some View {
        VStack(spacing: 18) {
            Text(message).multilineTextAlignment(.center)
            actions()
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundStyle(OWVisual.ink)
        .background(OWVisual.bg)
    }

    private func t(_ zh: String, _ en: String) -> String {
        switch WorldStore.interfaceLocale {
        case "zh": return zh
        case "zh-TW": return ["Retry": "重試", "Could not connect to YoTrip.": "暫時無法連線至 YoTrip。"][en] ?? en
        case "es": return ["Retry": "Reintentar", "Could not connect to YoTrip.": "No se pudo conectar con YoTrip."][en] ?? en
        case "fr": return ["Retry": "Réessayer", "Could not connect to YoTrip.": "Connexion à YoTrip impossible."][en] ?? en
        case "de": return ["Retry": "Erneut versuchen", "Could not connect to YoTrip.": "Verbindung zu YoTrip fehlgeschlagen."][en] ?? en
        default: return en
        }
    }
}

@MainActor private struct WebAppSurface: UIViewRepresentable {
    let endpoint: WebAppEndpoint
    @Binding var failed: Bool
    let retry: Int

    func makeCoordinator() -> Coordinator { Coordinator(endpoint: endpoint, failed: $failed, retry: retry) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.isOpaque = false
        view.backgroundColor = UIColor(OWVisual.bg)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.load(URLRequest(url: endpoint.home))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard context.coordinator.retry != retry else { return }
        context.coordinator.retry = retry
        let url = view.url.flatMap { endpoint.contains($0) ? $0 : nil } ?? endpoint.home
        view.load(URLRequest(url: url))
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let endpoint: WebAppEndpoint
        @Binding var failed: Bool
        var retry: Int

        init(endpoint: WebAppEndpoint, failed: Binding<Bool>, retry: Int) {
            self.endpoint = endpoint
            _failed = failed
            self.retry = retry
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard action.targetFrame?.isMainFrame == true else { decisionHandler(.allow); return }
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if endpoint.contains(url) { decisionHandler(.allow); return }
            if action.navigationType == .linkActivated { openInBrowser(url) }
            decisionHandler(.cancel)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            guard action.targetFrame == nil, action.navigationType == .linkActivated,
                  let url = action.request.url else { return nil }
            if endpoint.contains(url) { webView.load(action.request) } else { openInBrowser(url) }
            return nil
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let status = (response.response as? HTTPURLResponse)?.statusCode, status >= 500 {
                failed = true
                decisionHandler(.cancel)
            } else { decisionHandler(.allow) }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { failed = false }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleFailure(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handleFailure(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed = true }

        private func handleFailure(_ error: Error) {
            let failure = error as NSError
            if failure.domain != NSURLErrorDomain || failure.code != NSURLErrorCancelled { failed = true }
        }

        private func openInBrowser(_ url: URL) {
            if url.scheme == "https" || url.scheme == "http" { UIApplication.shared.open(url) }
        }
    }
}
