# YoTrip Android

Android 默认入口在应用内打开同一个 YoTrip 网页，复用地球、社区、聊天、主页与账号功能。网站更新后，联网打开应用即可使用新版。网页版和应用共用账号及服务端数据，首次在应用内打开需登录一次。

## 环境

- JDK 17、Android SDK platform 35 / build-tools 35.0.0。
- Gradle 8.11.1 由已入库的 wrapper 固定；AGP、Kotlin 和应用依赖由 Gradle 配置管理。
- 仓库工具使用 uv，JavaScript 构建工具需要 Node.js 24+。

在仓库根目录准备依赖和共享资源：

```sh
uv sync --locked
uv run yotrip setup
uv run --directory apps/android sh gradlew --no-daemon assembleDebug -PwebAppUrl=http://10.0.2.2:8188/
```

Windows 使用 `uv run --directory apps/android .\gradlew.bat assembleDebug`。真机使用可直接访问的 YoTrip 网站地址。HTTP 仅供调试，正式包使用 HTTPS。调试时可通过 HTTP 或 HTTPS 上传资质照片。使用 HTTP 时请用测试图片。

APK 输出：`app/build/outputs/apk/debug/app-debug.apk`。调试包应该使用当前源码重新构建，并在目标设备验证。

## 资源和签名

已有 Compose 界面可用 `-PnativeUi=true` 构建，API 地址使用 `-PapiBase`。这一入口的离线地球资源由 `uv run yotrip prepare` 生成，并复制到 `app/src/main/assets/globe`。

调试签名使用 Gradle 用户目录中的 `ourworld-debug.keystore`。覆盖安装需要使用同一签名。

可选构建容器：`uv run docker build -f infra/docker/android.Dockerfile -t yotrip-android-builder:local .`。

## 验证

```sh
uv run --directory apps/android sh gradlew --no-daemon testDebugUnitTest
```

设备上检查地球和卡片滑动、会话、主页编辑、键盘避让、多图选择和断网重试。账号流程包括注册、补验证、改密和注销。测试构建时应核对 APK 的签名和内置网站地址。
