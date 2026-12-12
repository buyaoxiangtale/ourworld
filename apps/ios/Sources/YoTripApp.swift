import SwiftUI
import Combine
import WebKit
import PhotosUI
import UniformTypeIdentifiers
import CoreText
import UIKit

let sky = Color(hex: "eef4f5")
let night = OWVisual.space
let nightSurface = OWVisual.surface
let moon = OWVisual.ink
let moonMuted = OWVisual.inkMuted
let paper = OWVisual.bg
let ink = OWVisual.ink
let coral = OWVisual.accent
extension Color { init(hex: String) { let value = UInt64(hex.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0x193936; self.init(red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255) } }

@MainActor func ourFont(_ size: CGFloat, display: Bool = false) -> Font {
    let chinese = WorldStore.interfaceLocale.hasPrefix("zh")
    let family = chinese ? "Noto" : "Manrope"
    if let match = UIFont.familyNames.first(where: { $0.localizedCaseInsensitiveContains(family) }), let name = UIFont.fontNames(forFamilyName: match).first { return .custom(name, size: size, relativeTo: display ? .title : .body) }
    return .system(size: size, design: .default)
}
@MainActor private struct InterfaceLanguageMenu: View {
    @EnvironmentObject var store: WorldStore
    var body: some View {
        Menu(WorldStore.names[store.language] ?? "English") {
            Picker(store.t("界面语言", "Interface language"), selection: Binding(get: { store.language }, set: store.setLanguage)) {
                ForEach(WorldStore.languages, id: \.self) { code in
                    Text(WorldStore.names[code] ?? code).tag(code)
                }
            }
        }
    }
}
@main @MainActor struct YoTripApp: App {
#if YOTRIP_NATIVE_UI
    @StateObject private var store = WorldStore()
    init() { for name in ["Manrope", "Newsreader", "NotoSansSC"] { if let file = Bundle.main.url(forResource: name, withExtension: "ttf", subdirectory: "Resources/fonts") ?? Bundle.main.url(forResource: name, withExtension: "ttf", subdirectory: "fonts") { CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil) } } }
    var body: some Scene { WindowGroup { WorldRoot().environmentObject(store).tint(ink).font(ourFont(16)) } }
#else
    var body: some Scene { WindowGroup { WebAppView().preferredColorScheme(.dark) } }
#endif
}

@MainActor struct WorldRoot: View {
    @EnvironmentObject var s: WorldStore
    @State private var keyboardVisible = false
    private var needsBirthDate: Bool { s.user?.flag("birthDateRequired") == true }
    private var globePage: Bool { !needsBirthDate && s.tab == 0 && ["", "city", "country", "people"].contains(s.route) }
    private var showsNavigation: Bool { !needsBirthDate && s.route != "conversation" && s.route != "public" }
    var body: some View {
        VStack(spacing: 0) {
            ZStack(alignment: .top) {
                ExploreView().opacity(globePage ? 1 : 0).allowsHitTesting(globePage && s.route != "people")
                Group { switch (needsBirthDate ? "auth" : s.route) {
                    case "auth": AuthView()
                    case "people": PeopleView()
                    case "public": PublicProfileView()
                    case "conversation": ChatView()
                    case "profile-gallery": ProfileCardEditorView(section: "gallery")
                    case "profile-prompts": ProfileCardEditorView(section: "prompts")
                    case "profile-cities": ServiceCitiesView()
                    case "settings": SettingsView()
                    case "packages": PackagesView()
                    case "verification": VerificationView()
                    case "posts": StoriesView()
                    default: if s.tab == 1 { ConversationsView() } else if s.tab == 2 { OwnProfileView() } else if s.tab == 3 { StoriesView(cityScoped: false) }
                } }.frame(maxWidth: .infinity, maxHeight: .infinity)
                if s.busy && !globePage { EarthLoading().frame(maxWidth: .infinity).padding(5) }
                if !s.error.isEmpty { banner(s.error, error: true) { s.error = "" } }
            }
            if showsNavigation && !keyboardVisible { Spacer(minLength: 0).frame(height: OWVisual.spacing_touch) }
        }.starlight().foregroundStyle(ink).preferredColorScheme(.dark)
        .overlay {
            if showsNavigation {
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    HStack {
                        nav(0, s.t("地球", "Earth"))
                        nav(3, s.t("社区", "Community"))
                        nav(1, s.t("聊天", "Chat"))
                        nav(2, s.t("我的", "Profile"))
                    }.padding(.horizontal, OWVisual.spacing_gutter).background(OWVisual.space)
                }.ignoresSafeArea(.keyboard, edges: .bottom)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardVisible = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in keyboardVisible = false }
        .overlay(alignment: .bottom) { if !s.notice.isEmpty { Text(s.notice).font(ourFont(14)).padding(16).background(nightSurface).foregroundStyle(moon).clipShape(RoundedRectangle(cornerRadius: 16)).padding(.horizontal, 16).padding(.bottom, s.route == "conversation" ? 80 : 64).allowsHitTesting(false) } }
        .task(id: s.notice) { let value = s.notice; if !value.isEmpty { try? await Task.sleep(nanoseconds: 3_200_000_000); if !Task.isCancelled && s.notice == value { s.notice = "" } } }
        .sheet(isPresented: Binding(get: { s.route == "city" || s.route == "country" }, set: { if !$0 && ["city", "country"].contains(s.route) { s.route = "" } })) {
            Group { if s.route == "country" { CountryView() } else { CityView() } }.environmentObject(s).foregroundStyle(ink).tint(ink).preferredColorScheme(.dark).presentationDetents(s.route == "country" ? [.fraction(0.85), .large] : [.fraction(0.67), .large]).presentationDragIndicator(.visible)
        }
    }
    private func nav(_ index: Int, _ label: String) -> some View {
        Button {
            if index == 3 { s.enterCommunity() }
            s.notice = ""; s.tab = index; s.route = ""
            if index == 1 { s.newConversation = false; if s.requireLogin() { s.run { try await s.refreshConversations() } } }
            if index == 2 { s.ownProfile() }
        } label: {
            PlanetIcon(tab: index, selected: s.tab == index)
                .overlay(alignment: .topTrailing) {
                    if index == 1 && s.newConversation { Circle().fill(OWVisual.accent).frame(width: 7, height: 7) }
                }
                .frame(maxWidth: .infinity, minHeight: OWVisual.spacing_touch)
                .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(label)
            .accessibilityAddTraits(s.tab == index ? .isSelected : [])
    }
    private func banner(_ value: String, error: Bool, dismiss: @escaping () -> Void) -> some View { HStack { Text(value).font(.footnote); Spacer(); Button(action: dismiss) { Image(systemName: "xmark") } }.padding(12).background(error ? Color(hex: "efc6c2") : Color(hex: "cbe8d4")) }
}

@MainActor struct Page<Content: View>: View {
    @EnvironmentObject var s: WorldStore
    let title: String
    let showBack: Bool
    let location: String?
    let content: Content
    init(_ title: String, showBack: Bool = true, location: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title; self.showBack = showBack; self.location = location; self.content = content()
    }
    var body: some View {
        VStack(spacing: 0) {
            HStack {
                if showBack { Button(action: s.back) { Image(systemName: "arrow.left").padding(8) } }
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(ourFont(25, display: true))
                    if let location, !location.isEmpty {
                        Label(location, systemImage: "mappin.and.ellipse")
                            .font(.footnote)
                            .foregroundStyle(OWVisual.inkMuted)
                    }
                }
                Spacer()
                InterfaceLanguageMenu()
            }.padding()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) { content }
                    .padding(20)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }.starlight()
    }
}
@MainActor struct Action: View { let title: String; var disabled = false; let action: () -> Void; init(_ title: String, disabled: Bool = false, action: @escaping () -> Void) { self.title = title; self.disabled = disabled; self.action = action }; var body: some View { Button(action: action) { Text(title).fontWeight(.semibold).frame(maxWidth: .infinity).padding(15).background(ink).foregroundStyle(paper).clipShape(Capsule()) }.disabled(disabled).opacity(disabled ? 0.5 : 1) } }
@MainActor struct Input: View { let label: String; @Binding var value: String; var body: some View { TextField(label, text: $value, axis: .vertical).textFieldStyle(.roundedBorder).padding(.vertical, 2) } }
@MainActor struct Photo: View {
    @EnvironmentObject var s: WorldStore
    let url: String
    var height: CGFloat = 180
    var cornerRadius: CGFloat = OWVisual.radii_card
    @State private var image: UIImage?
    @State private var failed = false
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFill() }
            else { Rectangle().fill(OWVisual.raised).overlay { if failed { Image(systemName: "photo").foregroundStyle(OWVisual.inkMuted).accessibilityLabel(s.t("照片暂不可用", "Photo unavailable")) } else { EarthLoading() } } }
        }.frame(maxWidth: .infinity).frame(height: height).clipped().clipShape(RoundedRectangle(cornerRadius: cornerRadius))
        .task(id: url) {
            image = nil; failed = false
            guard !url.isEmpty, let location = nativeMediaURL(url, base: s.api.base) else { failed = true; return }
            var request = URLRequest(url: location)
            if let base = URL(string: s.api.base), sameMediaOrigin(location, base: base) { request.setValue("Bearer \(s.api.session.get("access"))", forHTTPHeaderField: "Authorization") }
            do {
                let (data, response) = try await URLSession.shared.data(for: request)
                guard !Task.isCancelled else { return }
                guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode), let decoded = UIImage(data: data) else { failed = true; return }
                image = decoded
            } catch { if !Task.isCancelled { failed = true } }
        }
    }
}

@MainActor struct ExploreView: View {
    @EnvironmentObject var s: WorldStore
    @FocusState private var searchFocused: Bool
    var body: some View {
        ZStack(alignment: .top) {
            GlobeView(store: s).background(OWVisual.space).ignoresSafeArea(edges: .top)
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    TextField("", text: Binding(get: { s.query }, set: { s.updateSearch($0) }), prompt: Text(s.t("搜索国家或城市", "Search countries or cities")).foregroundColor(moonMuted))
                        .focused($searchFocused).submitLabel(.search).autocorrectionDisabled().textInputAutocapitalization(.never)
                        .accessibilityLabel(s.t("搜索国家或城市", "Search countries or cities"))
                        .onSubmit { s.search(); searchFocused = false }
                    if !s.query.isEmpty { Button { s.updateSearch("") } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(moonMuted).frame(width: OWVisual.spacing_searchButton, height: OWVisual.spacing_searchButton) }.accessibilityLabel(s.t("清除搜索", "Clear search")) }
                    Button { s.search(); searchFocused = false } label: {
                        Image(systemName: "magnifyingglass").frame(width: OWVisual.spacing_searchButton, height: OWVisual.spacing_searchButton).background(OWVisual.raised, in: Circle())
                    }.accessibilityLabel(s.t("搜索", "Search"))
                }.padding(.leading, OWVisual.spacing_gutter).padding(.trailing, 6)
                    .frame(minHeight: OWVisual.spacing_searchHeight).background(nightSurface, in: Capsule())
                    .overlay(Capsule().stroke(searchFocused ? moon : OWVisual.line, lineWidth: 1))
                if !s.query.isEmpty && (s.searching || s.searchCompleted) {
                    VStack(spacing: 0) {
                        if s.searching { EarthLoading().padding(12) }
                        if s.searchCompleted && s.results.isEmpty { Text(s.t("没有找到，试试其他名称", "No matches. Try another name.")).padding(20).frame(maxWidth: .infinity, alignment: .leading) }
                        if !s.results.isEmpty {
                            ScrollView {
                                VStack(spacing: 0) {
                                    ForEach(Array(s.results.enumerated()), id: \.offset) { _, place in
                                        Button { searchFocused = false; s.select(place) } label: {
                                            HStack {
                                                VStack(alignment: .leading, spacing: 3) {
                                                    Text(place.localized("name", s.locale)).font(ourFont(16))
                                                    Text(place.str("kind") == "country" ? s.t("国家", "Country") : place.str("kind") == "city" ? s.t("城市", "City") : s.t("景点", "Place")).font(ourFont(12)).foregroundStyle(moonMuted)
                                                }
                                                Spacer(); Image(systemName: "chevron.right").font(.footnote)
                                            }.padding(.horizontal, 18).frame(height: 62).contentShape(Rectangle())
                                        }.buttonStyle(.plain)
                                    }
                                }
                            }.frame(height: min(CGFloat(s.results.count) * 62, 310))
                        }
                    }.background(nightSurface.opacity(0.97)).clipShape(RoundedRectangle(cornerRadius: 22))
                }
            }.padding(.horizontal, OWVisual.spacing_gutter).padding(.top, OWVisual.spacing_gutter).foregroundStyle(moon).tint(moon).opacity(s.tab == 0 && ["", "country", "city"].contains(s.route) ? 1 : 0).allowsHitTesting(s.tab == 0 && ["", "country", "city"].contains(s.route))
        }
        .task(id: s.query) { guard !s.query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }; try? await Task.sleep(nanoseconds: 300_000_000); if !Task.isCancelled { s.search() } }
    }
}

@MainActor struct GlobeView: UIViewRepresentable {
    @ObservedObject var store: WorldStore
    @Environment(\.scenePhase) private var scenePhase
    func makeCoordinator() -> Coordinator { Coordinator(store) }
    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration(); configuration.userContentController.add(context.coordinator, name: "globe")
        let view = WKWebView(frame: .zero, configuration: configuration); view.isOpaque = false; view.backgroundColor = UIColor(red: 5/255, green: 8/255, blue: 13/255, alpha: 1); view.scrollView.isScrollEnabled = false; view.navigationDelegate = context.coordinator; context.coordinator.web = view
        if let url = globeResource("index", withExtension: "html") {
            view.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            view.loadHTMLString("<body style='background:#05080d;color:#f5f5f5;padding:40px'>Globe resources are not bundled. Run the shared globe build.</body>", baseURL: nil)
        }
        return view
    }
    func updateUIView(_ uiView: WKWebView, context: Context) { context.coordinator.markers(); context.coordinator.inForeground = scenePhase == .active; context.coordinator.activity(); if let command = store.globeCommand, let raw = try? JSONSerialization.data(withJSONObject: command, options: .sortedKeys), let text = String(data: raw, encoding: .utf8), text != context.coordinator.lastNativeCommand { context.coordinator.lastNativeCommand = text; context.coordinator.send(command) } }
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) { coordinator.send(["bridgeVersion": 1, "event": "setActive", "data": ["active": false]]); uiView.configuration.userContentController.removeScriptMessageHandler(forName: "globe"); uiView.stopLoading() }
    @MainActor final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let store: WorldStore; weak var web: WKWebView?; var lastCommand = ""; var lastMarkers = ""; var lastNativeCommand = ""; var lastActive: Bool?; var inForeground = true
        init(_ store: WorldStore) { self.store = store }
        func send(_ value: JSON) { guard let data = try? JSONSerialization.data(withJSONObject: value), let text = String(data: data, encoding: .utf8), text != lastCommand else { return }; lastCommand = text; web?.evaluateJavaScript("window.YoTripGlobe&&window.YoTripGlobe.receive(\(text));") }
        func activity() { let active = inForeground && store.tab == 0 && ["", "city", "country"].contains(store.route); if lastActive != active { lastActive = active; send(["bridgeVersion": 1, "event": "setActive", "data": ["active": active]]) } }
        func markers() { let value: JSON = ["bridgeVersion": 1, "event": "setMarkers", "data": ["places": store.places, "favoriteIds": Array(store.favorites), "locale": store.language]]; guard let raw = try? JSONSerialization.data(withJSONObject: value, options: .sortedKeys), let text = String(data: raw, encoding: .utf8), text != lastMarkers else { return }; lastMarkers = text; send(value) }
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) { guard message.frameInfo.isMainFrame else { return }; let event: JSON; if let value = message.body as? JSON { event = value } else if let text = message.body as? String, let value = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? JSON { event = value } else { return }; guard event.int("bridgeVersion") == 1 else { return }; if event.str("event") == "rendererReady" { lastMarkers = ""; lastCommand = ""; lastActive = nil; markers(); activity(); if let camera = store.savedCamera { send(["bridgeVersion": 1, "event": "restoreCamera", "data": camera]) } }
            let value = event.obj("data")
            if event.str("event") == "cameraChanged" {
                store.savedCamera = value
                if value["centerCountry"] != nil { store.rememberGlobePlace(value["centerCity"] as? JSON ?? value.obj("centerCountry")) }
            }
            if ["countryLocked", "placeSelected"].contains(event.str("event")) {
                store.rememberGlobePlace(value.obj("place"))
            }
            if event.str("event") == "placeSelected" { let id = value.str("placeId", value.str("id", value.obj("place").str("id"))); if let place = store.places.first(where: { $0.str("id") == id }) { store.select(place) } else if !value.obj("place").str("id").isEmpty { store.select(value.obj("place")) } else if !value.str("geoName").isEmpty { store.showUnlistedCountry(value) } } }
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) { let url = navigationAction.request.url; decisionHandler(url?.isFileURL == true || url?.absoluteString == "about:blank" ? .allow : .cancel) }
    }
}

@MainActor struct CountryView: View {
    @EnvironmentObject var s: WorldStore
    var body: some View {
        Page(s.country?.localized("name", s.locale) ?? "") {
            if let country = s.country {
                VStack(alignment: .leading, spacing: 6) {
                    Photo(url: country.str("image"), height: 220)
                    let credit = country.obj("imageCredit")
                    if let source = URL(string: credit.str("source")), source.scheme == "https",
                       let license = URL(string: credit.str("licenseUrl")), license.scheme == "https" {
                        HStack(alignment: .top, spacing: 10) {
                            Link(credit.localized("title", s.locale) + " · " + credit.str("author"), destination: source)
                            Link(credit.str("license"), destination: license).fixedSize()
                        }.font(.caption).foregroundStyle(OWVisual.inkMuted)
                    }
                }
                Text(country.localized("description", s.locale)).lineSpacing(6)
                Text(s.t("探索城市", "Explore cities")).font(ourFont(24, display: true))
                ForEach(Array(s.countryCities.enumerated()), id: \.offset) { _, place in
                    Button { s.select(place) } label: {
                        VStack(alignment: .leading, spacing: 12) {
                            Photo(url: place.str("image"), height: 140)
                            Text(place.localized("name", s.locale)).font(ourFont(22, display: true))
                            Text(place.localized("description", s.locale)).lineLimit(2)
                        }.padding(14).frame(maxWidth: .infinity, alignment: .leading).background(OWVisual.surface).clipShape(RoundedRectangle(cornerRadius: 22))
                    }.buttonStyle(.plain)
                }
                VStack(spacing: 12) {
                    Image(systemName: "lock").foregroundStyle(OWVisual.accent).accessibilityHidden(true)
                    Text(s.t("更多城市待解锁", "More cities coming soon")).font(ourFont(22, display: true))
                }.padding(32).frame(maxWidth: .infinity).background(OWVisual.surface)
                    .clipShape(RoundedRectangle(cornerRadius: 22))
            }
        }
    }
}

@MainActor struct CityView: View { @EnvironmentObject var s: WorldStore; @Environment(\.dismiss) var dismiss; var body: some View { ScrollView { VStack(alignment: .leading, spacing: 20) { if let city = s.city { HStack { Text(city.localized("name", s.locale)).font(ourFont(32, display: true)); Spacer(); InterfaceLanguageMenu() }; Photo(url: city.str("image"), height: 220); Text(city.localized("description", s.locale)); Action(s.t("寻觅当地人", "Meet a local")) { dismiss(); s.startPeople() }; Action(s.favorites.contains(city.str("id")) ? s.t("取消收藏", "Remove saved city") : s.t("收藏城市", "Save city"), action: s.favorite); Button(s.t("城市手记", "City stories")) { dismiss(); s.loadPosts() } } }.padding(24) }.starlight() } }

@MainActor struct PeopleView: View { var body: some View { TravelPeopleView() } }
@MainActor struct MultiCityView: View {
    @EnvironmentObject var s: WorldStore
    @Environment(\.dismiss) var dismiss
    @State private var selected: Set<String> = []
    @State private var coverage = "any"
    var body: some View {
        NavigationStack {
            Form {
                Picker(s.t("服务范围", "Coverage"), selection: $coverage) {
                    Text(s.t("分别找人", "Find separately")).tag("any")
                    Text(s.t("一人覆盖全部", "One person, all cities")).tag("all")
                }.pickerStyle(.segmented)
                ForEach(Array(s.places.filter { $0.str("kind") == "city" }.enumerated()), id: \.offset) { _, place in
                    Button {
                        if selected.contains(place.str("id")) { selected.remove(place.str("id")) } else { selected.insert(place.str("id")) }
                    } label: {
                        HStack { Text(place.localized("name", s.locale)); Spacer(); Image(systemName: selected.contains(place.str("id")) ? "checkmark.circle.fill" : "circle") }
                    }
                }
            }.scrollContentBackground(.hidden).starlight().navigationTitle(s.t("选择城市", "Choose cities"))
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button(s.t("取消", "Cancel")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button(s.t("开始", "Start")) { s.feedCities = selected; s.coverage = coverage; s.restartPeople(); dismiss() }.disabled(selected.isEmpty) }
                }
        }.onAppear { selected = s.feedCities; coverage = s.coverage }
    }
}

@MainActor struct ConversationsView: View { var body: some View { TravelConversationsView() } }
@MainActor struct ChatView: View { var body: some View { TravelChatView() } }

@MainActor func blockTitle(_ type: String, _ s: WorldStore) -> String { switch type { case "intro": return s.t("关于我", "About"); case "gallery": return s.t("照片", "Gallery"); case "experiences": return s.t("旅行经历", "Experiences"); case "skills": return s.t("特长与兴趣", "Skills"); case "cities": return s.t("服务城市", "Cities"); case "packages": return s.t("服务套餐", "Services"); case "posts": return s.t("我的动态", "Stories"); default: return s.t("社交链接", "Social") } }
func layoutRows(_ blocks: [JSON]) -> [[JSON]] { var rows: [[JSON]] = []; var half: JSON?; for block in blocks { if block.int("span") == 2 { if let half { rows.append([half]) }; half = nil; rows.append([block]) } else if let other = half { rows.append([other, block]); half = nil } else { half = block } }; if let half { rows.append([half]) }; return rows }

@MainActor struct ProfileRenderer: View { @EnvironmentObject var s: WorldStore; let resource: JSON; var custom: JSON?; var publicView = false; var body: some View { let layout = custom ?? resource.obj("layout"); let rows = layoutRows(layout.rows("blocks").filter { !publicView || visibleProfileBlock(resource, $0) }); VStack(spacing: 12) { ForEach(Array(rows.enumerated()), id: \.offset) { _, row in HStack(alignment: .top, spacing: 12) { ForEach(Array(row.enumerated()), id: \.offset) { _, block in ProfileBlockView(block: block, resource: resource, layout: layout, publicView: publicView).frame(maxWidth: .infinity) }; if row.count == 1 && row[0].int("span") == 1 { Color.clear.frame(maxWidth: .infinity) } } } } } }
@MainActor struct ProfileBlockView: View { @EnvironmentObject var s: WorldStore; let block: JSON; let resource: JSON; let layout: JSON; var publicView = false; var body: some View { let user = resource.obj("user"); VStack(alignment: .leading, spacing: 10) { Text(block.str("title", blockTitle(block.str("type"), s))).font(ourFont(18, display: true)).foregroundStyle(Color(hex: layout.str("accent", "ce795f"))); switch block.str("type") {
    case "intro": Text(block.str("content", user.str("bio")))
    case "gallery": ForEach(block.strings("refs"), id: \.self) { Photo(url: $0) }
    case "experiences": Text(block.str("content", s.t("添加旅行经历", "Add your travel story")))
    case "skills": Text(user.strings("tags").joined(separator: " · "))
    case "cities": Text(referencedResources(resource.rows("places").filter { user.strings("cityIds").contains($0.str("id")) }, refs: block.strings("refs")).map { $0.localized("name", s.locale) }.joined(separator: " · "))
    case "packages": ForEach(Array(referencedResources(resource.rows("packages"), refs: block.strings("refs")).enumerated()), id: \.offset) { _, item in Text(item.str("title")).font(ourFont(18, display: true)); Text(item.str("description")); Text(item.str("price") + " " + item.str("currency") + " / " + item.str("unit")) }
    case "posts": ForEach(Array(referencedResources(resource.rows("posts"), refs: block.strings("refs")).enumerated()), id: \.offset) { _, item in Text(item.str("title")).font(ourFont(18, display: true)); Text(item.str("body")) }
    case "social": ForEach(Array(user.rows("socialLinks").enumerated()), id: \.offset) { _, item in if let url = URL(string: item.str("url")), ["https", "http"].contains(url.scheme ?? "") { Link(item.str("label"), destination: url) } }
    default: EmptyView()
    } }.frame(maxWidth: .infinity, alignment: .leading).padding(publicView ? 0 : block.str("size") == "expanded" ? 24 : 16).background(publicView && layout.str("theme") == "nocturne" ? Color.clear : OWVisual.bg).clipShape(RoundedRectangle(cornerRadius: 24)) } }

@MainActor struct OwnProfileView: View { @EnvironmentObject var s: WorldStore; var body: some View { if s.user == nil { AuthView() } else if s.profile.obj("user").str("id") != s.user?.str("id") { EarthLoading().frame(maxWidth: .infinity, maxHeight: .infinity).task { s.ownProfile() } } else { TravelOwnerProfileView() } } }
@MainActor struct PublicProfileView: View { var body: some View { TravelPublicProfileView() } }

@MainActor struct AuthView: View {
    @EnvironmentObject var s: WorldStore
    @State private var email = ""
    @State private var password = ""
    @State private var name = ""
    @State private var code = ""
    @State private var mode = "login"
    @State private var birthDate = ""
    private var adult: Bool {
        guard birthDate.count == 10 else { return false }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        guard let date = formatter.date(from: birthDate), formatter.string(from: date) == birthDate else { return false }
        let today = formatter.string(from: Date())
        let years = (Int(today.prefix(4)) ?? 0) - (Int(birthDate.prefix(4)) ?? 0)
        return years > 18 || (years == 18 && today.suffix(5) >= birthDate.suffix(5))
    }

    var body: some View {
        let required = s.user?.flag("birthDateRequired") == true
        Page(s.t("欢迎来到 YoTrip", "Welcome to YoTrip"), showBack: !required) {
            if required || mode == "register" {
                TextField(s.t("出生日期", "Date of birth") + " (YYYY-MM-DD)", text: $birthDate)
                    .keyboardType(.numbersAndPunctuation).textFieldStyle(.roundedBorder)
                Text(s.t("须年满 18 周岁。出生日期不会公开，提交后无法自行修改。", "You must be 18 or older. Your birth date stays private and cannot be edited."))
            }
            if s.tab == 2 && s.user == nil {
                Text(s.t("示例主页", "Example profiles")).font(ourFont(24, display: true))
                Button(s.t("巴黎 · 演示当地人", "Paris · Demo local")) { s.openProfile("city-local-5898aa39e52faaa6a240dca8a91f336e-1") }
                Button(s.t("东京 · 演示当地人", "Tokyo · Demo local")) { s.openProfile("city-local-cd934bdcf89a16b472f18f6bdd65af79-1") }
                Divider()
            }
            if required {
                Action(s.t("确认并继续", "Confirm and continue"), disabled: s.busy || !adult) {
                    s.run {
                        _ = try await s.api.call("/me/birth-date", method: "POST", body: ["birthDate": birthDate])
                        try await s.resumeAccount()
                    }
                }
                Button(s.t("退出登录", "Sign out"), action: s.logout)
            } else if let user = s.user, !user.flag("verified") {
                Text(user.str("email"))
                EmailCodeInput(code: $code) { _ = try await s.api.call("/me/email/code", method: "POST") }
                Action(s.t("验证邮箱", "Verify email"), disabled: s.busy || code.count != 6) {
                    s.run {
                        _ = try await s.api.call("/me/email/verify", method: "POST", body: ["code": code])
                        try await s.refreshVerification()
                    }
                }
                Button(s.t("切换账号", "Use another account"), action: s.logout)
            } else {
                TextField("Email", text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                    .textFieldStyle(.roundedBorder).onChange(of: email) { _ in code = "" }
                if mode == "register" { Input(label: s.t("姓名", "Name"), value: $name) }
                if mode != "login" {
                    EmailCodeInput(code: $code, canSend: !email.isEmpty && (mode != "register" || adult)) {
                        _ = try await s.api.call(mode == "register" ? "/auth/register/code" : "/auth/forgot",
                            method: "POST", body: mode == "register" ? ["email": email, "birthDate": birthDate] : ["email": email])
                    }
                }
                SecureField(mode == "reset" ? s.t("新密码", "New password") : s.t("密码", "Password"), text: $password)
                    .textFieldStyle(.roundedBorder)
                Action(mode == "register" ? s.t("创建账号", "Create account") : mode == "reset" ? s.t("更新密码", "Update password") : s.t("登录", "Sign in"),
                       disabled: s.busy || (mode == "register" && !adult) || (mode != "login" && code.count != 6)) {
                    s.run {
                        if mode == "register" {
                            try await s.signedIn(s.api.call("/auth/register", method: "POST",
                                body: ["email": email, "password": password, "name": name, "code": code, "birthDate": birthDate]))
                        } else if mode == "reset" {
                            _ = try await s.api.call("/auth/reset", method: "POST", body: ["email": email, "password": password, "code": code])
                            password = ""; code = ""; mode = "login"
                            s.notice = s.t("密码已更新，请登录", "Password updated. Please sign in.")
                        } else {
                            code = ""
                            try await s.signedIn(s.api.call("/auth/login", method: "POST", body: ["email": email, "password": password]))
                        }
                    }
                }
                HStack {
                    Button(s.t("注册 / 登录", "Register / Sign in")) { mode = mode == "login" ? "register" : "login"; code = ""; birthDate = "" }
                    Spacer()
                    if mode == "login" {
                        Button(s.t("忘记密码", "Forgot password")) { mode = "reset"; code = ""; password = "" }
                    }
                }.disabled(s.busy)
            }
        }
    }
}

@MainActor private struct EmailCodeInput: View {
    @EnvironmentObject var s: WorldStore
    @Binding var code: String
    var canSend = true
    var send: () async throws -> Void

    var body: some View {
        TextField(s.t("邮箱验证码", "Email verification code"), text: $code)
            .textContentType(.oneTimeCode).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
            .onChange(of: code) { value in
                let digits = String(value.filter { "0123456789".contains($0) }.prefix(6))
                if digits != value { code = digits }
            }
        Button(s.t("发送验证码", "Send code")) {
            s.run {
                try await send()
                s.notice = s.t("请查收邮箱，验证码 10 分钟内有效。", "Check your email. Codes are valid for 10 minutes.")
            }
        }.disabled(!canSend || s.busy)
    }
}

private enum AccountEmailAction: String, Identifiable {
    case verify, password, close
    var id: String { rawValue }
}

@MainActor private struct AccountEmailView: View {
    @EnvironmentObject var s: WorldStore
    @Environment(\.dismiss) var dismiss
    let action: AccountEmailAction
    let email: String
    @State private var code = ""
    @State private var password = ""
    @State private var confirmed = false

    private var title: String {
        switch action {
        case .verify: s.t("验证邮箱", "Verify email")
        case .password: s.t("修改密码", "Change password")
        case .close: s.t("注销账号", "Close account")
        }
    }

    var body: some View {
        Page(title) {
            Text(email)
            if action == .close {
                Text(s.t("注销后无法恢复，公开内容将下线，历史聊天记录会保留。", "Closing is permanent. Public content will be taken down. Chat history is retained."))
            }
            EmailCodeInput(code: $code) {
                switch action {
                case .verify: _ = try await s.api.call("/me/email/code", method: "POST")
                case .close: _ = try await s.api.call("/me/closure/code", method: "POST")
                case .password: _ = try await s.api.call("/auth/forgot", method: "POST", body: ["email": email])
                }
            }
            if action == .password {
                SecureField(s.t("新密码", "New password"), text: $password).textContentType(.newPassword).textFieldStyle(.roundedBorder)
            }
            if action == .close { Toggle(s.t("我确认注销此账号", "I confirm account closure"), isOn: $confirmed) }
            Action(action == .close ? s.t("确认注销", "Confirm closure") : title,
                   disabled: s.busy || code.count != 6 || (action == .close && !confirmed) || (action == .password && password.count < 8)) {
                s.run {
                    switch action {
                    case .verify:
                        let result = try await s.api.call("/me/email/verify", method: "POST", body: ["code": code])
                        s.user = result.obj("user")
                    case .password:
                        _ = try await s.api.call("/auth/reset", method: "POST", body: ["email": email, "code": code, "password": password])
                        s.logout()
                    case .close:
                        _ = try await s.api.call("/me/closure", method: "POST", body: ["code": code])
                        s.logout()
                    }
                    dismiss()
                }
            }
            Button(s.t("取消", "Cancel")) { dismiss() }.disabled(s.busy)
        }.interactiveDismissDisabled(s.busy)
    }
}

@MainActor struct SettingsView: View {
    @EnvironmentObject var s: WorldStore
    @State private var name = ""
    @State private var bio = ""
    @State private var tags = ""
    @State private var school = ""
    @State private var educationLevel = ""
    @State private var citiesOpen = false
    @State private var emailAction: AccountEmailAction?
    @State private var initialized = false
    @State private var gender = ""
    @State private var showAge = false
    @State private var age = ""
    @State private var quote = ""
    @State private var languages = ""
    @State private var priceMin = ""
    @State private var priceMax = ""
    @State private var priceCurrency = "USD"
    @State private var priceUnit = "day"
    @State private var avatar: PhotosPickerItem?
    var body: some View {
        let service = canOfferServices(s.user ?? [:])
        let details = currentProfileDetails(s)
        let savedAge = details.has("age") ? details.int("age") : nil
        let ageValue = Int(age)
        let invalidAge = !age.isEmpty && ageValue.map { (1...120).contains($0) } != true
        Page(s.t("设置与资料", "Settings & details")) {
            Photo(url: s.user?.str("avatar") ?? "", height: 160)
            PhotosPicker(selection: $avatar, matching: .images) { Text(s.t("更换头像", "Change portrait")) }
            Picker(s.t("性别", "Gender"), selection: $gender) {
                Text(s.t("暂不填写", "Prefer not to say")).tag("")
                ForEach(profileGenders, id: \.self) { value in Text(profileGenderLabel(value, s.locale)).tag(value) }
            }
            if details.has("computedAge") {
                Toggle(s.t("公开年龄", "Show age on profile") + " · " + String(details.int("computedAge")), isOn: $showAge)
            } else if details["age"] != nil {
                TextField(s.t("年龄", "Age"), text: $age).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                Text(invalidAge ? s.t("请输入 1 到 120 的整数。", "Enter a whole number from 1 to 120.") : s.t("选填，填写后会在个人主页展示。", "Optional. Shown on your profile when provided."))
                    .font(ourFont(12)).foregroundStyle(invalidAge ? OWVisual.nope : OWVisual.inkMuted)
            }
            Input(label: s.t("姓名", "Name"), value: $name)
            Input(label: s.t("个人简介", "Bio"), value: $bio)
            Input(label: s.t("特长，逗号分隔", "Skills, comma separated"), value: $tags)
            Input(label: s.t("语言，逗号分隔", "Languages, comma separated"), value: $languages)
            if service {
                Input(label: s.t("展示报价", "Displayed quote"), value: $quote)
                Input(label: s.t("报价下限", "Price from"), value: $priceMin)
                Input(label: s.t("报价上限", "Price to"), value: $priceMax)
                Picker(s.t("币种", "Currency"), selection: $priceCurrency) { ForEach(["USD", "CNY", "EUR", "GBP", "JPY"], id: \.self) { code in Text(code).tag(code) } }
                Picker(s.t("计价单位", "Unit"), selection: $priceUnit) { Text(s.t("小时", "Hour")).tag("hour"); Text(s.t("半日", "Half-day")).tag("half-day"); Text(s.t("天", "Day")).tag("day"); Text(s.t("次", "Experience")).tag("experience") }.pickerStyle(.segmented)
            }
            Input(label: s.t("学校", "School"), value: $school)
            Picker(s.t("学历", "Education level"), selection: $educationLevel) { Text(s.t("暂不填写", "Prefer not to say")).tag(""); ForEach(profileEducationLevels, id: \.self) { level in Text(profileEducationLabel(level, s.locale)).tag(level) } }
            Button { citiesOpen = true } label: { HStack { Label(s.t("服务城市", "Service cities"), systemImage: "mappin.and.ellipse"); Spacer(); Image(systemName: "chevron.right") }.frame(minHeight: 48) }
            Action(s.t("保存资料", "Save details"), disabled: invalidAge) {
                var payload: JSON = ["name": name, "bio": bio, "tags": tags.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }]
                if gender != (s.user?.str("gender") ?? "") {
                    if gender.isEmpty { payload["gender"] = NSNull() } else { payload["gender"] = gender }
                }
                if details.has("computedAge") { payload["showAge"] = showAge }
                else if details["age"] != nil, ageValue != savedAge {
                    if let ageValue { payload["age"] = ageValue } else { payload["age"] = NSNull() }
                }
                payload["school"] = school.trimmingCharacters(in: .whitespacesAndNewlines)
                if educationLevel.isEmpty { payload["educationLevel"] = NSNull() } else { payload["educationLevel"] = educationLevel }
                if service { payload["quote"] = quote }
                let languageList = languages.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                if !languageList.isEmpty { payload["languages"] = languageList }
                if service, let minimum = Double(priceMin), let maximum = Double(priceMax), minimum >= 0, maximum >= minimum, maximum <= 1_000_000 { payload["priceRange"] = ["min": minimum, "max": maximum, "currency": priceCurrency, "unit": priceUnit] }
                s.run {
                    s.user = try await s.api.call("/me", method: "PATCH", body: payload)
                    if let id = s.user?.str("id"), s.profile.obj("user").str("id") == id { s.profile = try await s.api.call("/users/\(id)") }
                    s.notice = s.t("已保存", "Saved")
                }
            }
            InterfaceLanguageMenu()
            GlobeCreditsView()
            if let user = s.user, !user.str("email").isEmpty {
                if user.flag("emailVerified") { Text(s.t("邮箱已验证", "Email verified")) }
                else { Button(s.t("验证邮箱", "Verify email")) { emailAction = .verify } }
                Button(s.t("修改密码", "Change password")) { emailAction = .password }
                Button(s.t("注销账号", "Close account"), role: .destructive) { emailAction = .close }
            }
            Button(s.t("退出登录", "Sign out"), action: s.logout)
        }.sheet(item: $emailAction) { action in
            AccountEmailView(action: action, email: s.user?.str("email") ?? "").environmentObject(s)
        }.fullScreenCover(isPresented: $citiesOpen) { ServiceCitiesView(onClose: { citiesOpen = false }).environmentObject(s) }.onAppear {
            guard !initialized else { return }; initialized = true
            name = s.user?.str("name") ?? ""; bio = s.user?.str("bio") ?? ""
            gender = s.user?.str("gender") ?? ""
            showAge = savedAge != nil
            age = savedAge.map { String($0) } ?? ""
            tags = s.user?.strings("tags").joined(separator: ",") ?? ""
            school = currentProfileDetails(s).str("school"); educationLevel = currentProfileDetails(s).str("educationLevel")
            quote = s.user?.str("quote") ?? ""
            let range = s.user?.obj("priceRange") ?? [:]
            languages = s.user?.strings("languages").joined(separator: ",") ?? ""
            priceMin = range.has("min") ? travelNumber(range.dbl("min")) : ""
            priceMax = range.has("max") ? travelNumber(range.dbl("max")) : ""
            priceCurrency = range.str("currency", "USD"); priceUnit = range.str("unit", "day")
        }.onChange(of: avatar) { value in
            guard let value else { return }
            s.run {
                if let raw = try await value.loadTransferable(type: Data.self), let image = UIImage(data: raw), let data = image.jpegData(compressionQuality: 0.85) {
                    let file = try await s.api.upload(data, name: "portrait.jpg", mime: "image/jpeg", purpose: "public")
                    s.user = try await s.api.call("/me", method: "PATCH", body: ["avatar": file.str("url")])
                }
            }
        }
    }
}

@MainActor struct GlobeCreditsView: View {
    @EnvironmentObject var s: WorldStore
    var body: some View {
        DisclosureGroup(s.t("地球影像来源", "Earth imagery credits")) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Earth surface: NASA Earth Observatory / Reto Stöckli. Boundaries: Natural Earth, via world-atlas. NASA does not endorse this app.")
                Text(s.t("地表采用 2004 年卫星合成影像，云层包含在影像中，无实时昼夜变化。", "Composite satellite imagery from 2004, with clouds in the texture and no live day/night cycle."))
                if let url = nativeMediaURL("/api/v1/photo-credits", base: s.api.base) { Link(s.t("摄影素材与来源", "Photography credits"), destination: url) }
                Link(s.t("日间影像 · NASA", "Day imagery · NASA"), destination: URL(string: "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/")!)
            }.font(ourFont(14)).padding(.top, 12).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

@MainActor struct PackagesView: View {
    @EnvironmentObject var s: WorldStore
    @State private var title = ""
    @State private var description = ""
    @State private var price = ""
    @State private var currency = "USD"
    @State private var unit = "day"
    @State private var imageURL = ""
    @State private var photo: PhotosPickerItem?
    @State private var editing: String?
    @State private var items: [JSON] = []
    var body: some View {
        Page(s.t("我的服务套餐", "My services")) {
            Input(label: s.t("名称", "Title"), value: $title)
            Input(label: s.t("服务内容", "Description"), value: $description)
            Input(label: s.t("报价", "Price"), value: $price)
            Input(label: s.t("币种", "Currency"), value: $currency)
            Picker(s.t("计价单位", "Unit"), selection: $unit) {
                Text(s.t("天", "Day")).tag("day"); Text(s.t("小时", "Hour")).tag("hour"); Text(s.t("整次", "Trip")).tag("trip")
            }.pickerStyle(.segmented)
            Photo(url: imageURL)
            PhotosPicker(selection: $photo, matching: .images) { Text(s.t("添加套餐图片", "Add service photo")) }
            Action(s.t("保存草稿", "Save draft")) { submit("draft") }
            Action(s.t("发布服务", "Publish service")) { submit("published") }
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                VStack(alignment: .leading, spacing: 12) {
                    Text(item.str("title") + " · " + item.str("status"))
                    HStack {
                        Button(s.t("编辑", "Edit")) {
                            editing = item.str("id"); title = item.str("title"); description = item.str("description")
                            price = item.str("price"); currency = item.str("currency"); unit = item.str("unit", "day"); imageURL = item.str("image")
                        }
                        Button(s.t("发布", "Publish")) { s.run { _ = try await s.api.call("/packages/\(item.str("id"))", method: "PATCH", body: ["status": "published"]); try await refresh() } }
                        Button(s.t("下架", "Archive")) { s.run { _ = try await s.api.call("/packages/\(item.str("id"))", method: "DELETE"); try await refresh() } }
                    }
                }.padding(16).background(OWVisual.surface).clipShape(RoundedRectangle(cornerRadius: 18))
            }
        }.task { try? await refresh() }.onChange(of: photo) { value in
            guard let value else { return }
            s.run {
                if let raw = try await value.loadTransferable(type: Data.self), let image = UIImage(data: raw), let data = image.jpegData(compressionQuality: 0.85) {
                    imageURL = try await s.api.upload(data, name: "service.jpg", mime: "image/jpeg", purpose: "public").str("url")
                }
            }
        }
    }
    private func refresh() async throws { items = try await s.api.call("/packages?userId=\(s.user?.str("id") ?? "")").rows() }
    private func submit(_ status: String) {
        s.run {
            _ = try await s.api.call(editing.map { "/packages/" + $0 } ?? "/packages", method: editing == nil ? "POST" : "PATCH", body: ["title": title, "description": description, "price": price, "currency": currency, "unit": unit, "cityIds": s.user?.strings("cityIds") ?? [], "image": imageURL, "status": status])
            try await refresh(); title = ""; description = ""; editing = nil; imageURL = ""
        }
    }
}

@MainActor struct CredentialPhotoButton: View {
    @EnvironmentObject var s: WorldStore
    let id: String
    @State private var showing = false
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        if !id.isEmpty {
            Button(s.t("查看资质证", "View credential")) { showing = true }
                .sheet(isPresented: $showing, onDismiss: { image = nil; failed = false }) {
                    VStack(spacing: 16) {
                        Text(s.t("由用户自行上传，平台未核验。", "Uploaded by the user. Not verified by YoTrip."))
                        if let image { Image(uiImage: image).resizable().scaledToFit() }
                        else if failed { Text(s.t("照片暂不可用", "Photo unavailable")) }
                        else { ProgressView() }
                        Button(s.t("关闭", "Close")) { showing = false }
                    }.padding().task(id: id) {
                        image = nil
                        failed = false
                        let data = try? await s.api.credentialPhoto(id)
                        guard !Task.isCancelled else { return }
                        image = data.flatMap { UIImage(data: $0) }
                        failed = image == nil
                    }
                }
        }
    }
}

@MainActor struct VerificationView: View {
    @EnvironmentObject var s: WorldStore
    @State private var kind = "guide"
    @State private var selection: PhotosPickerItem?
    @State private var photo: UIImage?
    @State private var invalid = false

    var body: some View {
        Page(s.t("资质认证", "Professional credentials")) {
            if s.user?.str("accountType") == "demo" {
                Text(s.t("演示账号由平台管理", "Demo accounts are managed by the platform"))
            } else {
                Picker(s.t("身份", "Role"), selection: $kind) {
                    Text(s.t("专业向导", "Professional guide")).tag("guide")
                    Text(s.t("旅行社", "Travel agency")).tag("agency")
                }.pickerStyle(.segmented).disabled(s.busy)
                Text(s.t("上传后立即认证，其他登录用户可查看照片。平台不核验，请先遮挡隐私信息。",
                         "Your role is active immediately. Signed-in users can see the photo. Hide personal details. YoTrip does not verify credentials."))
                if s.user?.str("accountType") == kind {
                    Text(s.t("认证已生效", "Role active"))
                    CredentialPhotoButton(id: s.user?.str("credentialPhotoId") ?? "")
                }
                PhotosPicker(selection: $selection, matching: .images) {
                    Text(s.t("选择一张资质证照片", "Select one credential photo"))
                }.disabled(s.busy)
                if invalid { Text(s.t("无法读取照片，请重新选择", "Choose another photo")) }
                if let photo {
                    Image(uiImage: photo).resizable().scaledToFit().frame(maxHeight: 260)
                    Action(s.t("上传并展示资质证", "Upload and share credential"), disabled: s.busy) {
                        let role = kind
                        s.run {
                            guard let data = photo.jpegData(compressionQuality: 0.9) else { throw APIError(message: "Invalid photo") }
                            let file = try await s.api.upload(data, name: "credential.jpg", mime: "image/jpeg", purpose: "credential")
                            _ = try await s.api.call("/verification", method: "POST", body: ["kind": role, "photoId": file.str("id"), "sharePhoto": true])
                            s.user = try await s.api.call("/me")
                            selection = nil
                        }
                    }
                }
            }
        }
        .onAppear { kind = s.user?.str("accountType") == "agency" ? "agency" : "guide" }
        .onChange(of: kind) { _ in selection = nil }
        .task(id: selection) {
            photo = nil
            invalid = false
            guard let selection else { return }
            let data = try? await selection.loadTransferable(type: Data.self)
            guard !Task.isCancelled else { return }
            photo = data.flatMap { UIImage(data: $0) }
            invalid = photo == nil
        }
    }
}

@MainActor struct StoriesView: View {
    @EnvironmentObject var s: WorldStore
    var cityScoped = true
    @State private var communityPosts: [JSON] = []
    @State private var cityId = ""
    @State private var title = ""
    @State private var bodyText = ""
    @State private var images: [String] = []
    @State private var photo: PhotosPickerItem?
    @State private var selected: JSON?
    @State private var comments: [JSON] = []
    @State private var comment = ""
    var body: some View {
        Page(cityScoped ? s.t("城市手记", "City stories") : s.t("社区", "Community"),
             showBack: cityScoped, location: cityScoped ? s.city?.localized("name", s.locale) :
                s.communityPlace?.localized("name", s.locale)) {
            if !cityScoped && s.communityPlace != nil {
                Button(s.t("全部地点", "All places")) { s.communityPlace = nil }
            }
            if !cityScoped {
                Picker(s.t("城市", "City"), selection: $cityId) {
                    Text(s.t("选择城市", "Choose a city")).tag("")
                    ForEach(Array(s.places.filter { $0.str("kind") == "city" }.enumerated()), id: \.offset) { _, place in
                        Text(place.localized("name", s.locale)).tag(place.str("id"))
                    }
                }
            }
            Input(label: s.t("标题", "Title"), value: $title)
            Input(label: s.t("分享你的故事", "Share your story"), value: $bodyText)
            ForEach(images, id: \.self) { Photo(url: $0) }
            PhotosPicker(selection: $photo, matching: .images) { Text(s.t("添加照片", "Add photo")) }
            Action(s.t("提交审核", "Submit for review")) {
                guard cityScoped || !cityId.isEmpty else { s.error = s.t("请选择城市", "Choose a city"); return }
                guard s.requireLogin() else { return }
                s.run {
                    let submission = try await s.api.call("/posts", method: "POST", body: ["title": title, "body": bodyText, "cityId": cityScoped ? s.city?.str("id") ?? "" : cityId, "images": images])
                    if submission.str("reviewStatus") == "pending" { s.notice = s.t("手记已提交审核，通过后自动发布。", "Story submitted. It will be published once approved.") }
                    title = ""; bodyText = ""; images = []; try await refresh()
                }
            }
            ForEach(Array((cityScoped ? s.posts : communityPosts).enumerated()), id: \.offset) { _, post in story(post) }
            if let selected {
                Text(s.t("评论", "Comments")).font(ourFont(20, display: true))
                ForEach(Array(comments.enumerated()), id: \.offset) { _, item in Text(item.str("body")) }
                Input(label: s.t("写评论", "Write a comment"), value: $comment)
                Action(s.t("发送评论", "Send comment")) {
                    guard s.requireLogin() else { return }
                    s.run {
                        _ = try await s.api.call("/posts/\(selected.str("id"))/comments", method: "POST", body: ["body": comment])
                        comment = ""; comments = try await s.api.call("/posts/\(selected.str("id"))/comments").rows()
                    }
                }
            }
        }.task(id: s.communityPlace?.str("id")) {
            if !cityScoped {
                communityPosts = []
                s.run { try await refresh() }
            }
        }.onChange(of: photo) { value in
            guard let value, s.requireLogin() else { return }
            s.run {
                if let raw = try await value.loadTransferable(type: Data.self), let image = UIImage(data: raw), let data = image.jpegData(compressionQuality: 0.85) {
                    images.append(try await s.api.upload(data, name: "story.jpg", mime: "image/jpeg", purpose: "public").str("url"))
                }
            }
        }
    }
    private func story(_ post: JSON) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Button(post.obj("author").str("name")) { s.openProfile(post.str("userId")) }
            Text(post.str("title")).font(ourFont(21, display: true))
            Text(post.str("body"))
            ForEach(post.strings("images"), id: \.self) { Photo(url: $0) }
            HStack {
                Button("♡ \(post.int("likes"))") {
                    guard s.requireLogin() else { return }
                    s.run { _ = try await s.api.call("/posts/\(post.str("id"))/like", method: post.flag("liked") ? "DELETE" : "PUT"); try await refresh() }
                }
                Button(s.t("评论", "Comments")) { selected = post; s.run { comments = try await s.api.call("/posts/\(post.str("id"))/comments").rows() } }
                Button(s.t("举报", "Report")) { s.report("post", id: post.str("id")) }
            }
        }.padding(18).frame(maxWidth: .infinity, alignment: .leading).background(OWVisual.surface).clipShape(RoundedRectangle(cornerRadius: 22))
    }
    private func refresh() async throws {
        if cityScoped {
            s.posts = try await s.api.call("/posts?cityId=\(s.city?.str("id") ?? "")").rows()
        } else {
            let filter = s.communityPlace
            let key = filter?.str("kind") == "city" ? "cityId" : "countryId"
            let id = filter?.str("id")
            let encoded = id?.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
            let path = encoded.isEmpty ? "/posts" : "/posts?\(key)=\(encoded)"
            let items = try await s.api.call(path).rows()
            if id == s.communityPlace?.str("id") { communityPosts = items }
        }
    }
}
