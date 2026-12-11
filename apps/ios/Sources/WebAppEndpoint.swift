import Foundation

struct WebAppEndpoint {
    let home: URL

    init?(_ value: String?, allowsHTTP: Bool) {
        guard let value, var parts = URLComponents(string: value),
              let scheme = parts.scheme?.lowercased(), scheme == "https" || (allowsHTTP && scheme == "http"),
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/" else { return nil }
        parts.scheme = scheme
        parts.path = "/"
        guard let url = parts.url else { return nil }
        home = url
    }

    func contains(_ url: URL) -> Bool {
        guard let host = url.host, let homeHost = home.host, url.user == nil, url.password == nil else { return false }
        return url.scheme?.lowercased() == home.scheme && host.lowercased() == homeHost.lowercased()
            && (url.port ?? defaultPort) == (home.port ?? defaultPort)
    }

    private var defaultPort: Int { home.scheme == "https" ? 443 : 80 }
}
