# YoTrip iOS

面向 iOS 16 及以上的 iPhone。默认入口使用 WKWebView 打开 YoTrip 网页，地球、社区、聊天、主页和账号功能随网站更新。应用与网页使用同一套账号及服务端数据，应用内有独立的登录状态。

## 运行测试版

解压工程包后，在 Mac 上用 Xcode 打开 `YoTrip.xcodeproj`。选择 `YoTrip` 方案和 iPhone 模拟器，点击 Run。Debug 默认连接 YoTrip 共享测试站。调试另一套环境时，在目标的 Build Settings 里修改 `WEB_APP_URL` 为该网站的根地址。

从仓库源码构建时，先安装 Xcode 和 XcodeGen，再在 `apps/ios` 下运行 `xcodegen generate`。生成后的工程与导出包使用相同的源码。

## 真机与分发

真机测试需要在 Signing & Capabilities 中选择可用于这个应用的签名团队。连接 iPhone 后可用 Xcode 运行 Debug。共享测试站当前使用 HTTP。测试向导或旅行社的资质提交时，将 Debug 的 `WEB_APP_URL` 指向使用受信任证书的 YoTrip HTTPS 站点。

正式归档前，在 Release 的 Build Settings 里填写 `WEB_APP_URL`，值为可访问的 YoTrip HTTPS 站点根地址。Release 构建会先校验这个地址，配置为空或格式不符合要求时会提示修改。选择真机归档目标，在 Product 菜单中选择 Archive，再通过 Organizer 导出符合分发方式的安装包。 [Apple 真机分发说明](https://developer.apple.com/documentation/xcode/distributing-apps-to-your-development-devices)

## 原生界面

工程保留 SwiftUI 原生界面。开发时可在 `SWIFT_ACTIVE_COMPILATION_CONDITIONS` 中增加 `YOTRIP_NATIVE_UI`，并用 `API_BASE_URL` 指定 API 地址。网站版使用在线地球资源，原生入口的离线资源位于 `Resources/globe`。在完整仓库根目录执行 `uv run yotrip prepare` 可更新这些资源。
