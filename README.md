# YoTrip · 我的世界

通过地球发现城市，认识当地人，并分享照片、个人故事与旅行服务。

仓库包含 React 网页及管理后台、TypeScript API、Android 和 iOS 应用。移动应用默认在应用内加载同一网页，也可构建独立的 Compose 或 SwiftUI 界面。Web 支持搜索国家和城市，选择城市可直接定位并高亮已收录的边界。目录中的 22 个国家和 86 座城市均有中英文介绍与经署名的实景封面。国家内的城市按[旅游热度推荐顺序](docs/product/city-popularity.md)排列，末尾的「更多城市待解锁」卡片不计入城市总数。放大地球时，城市名、道路与陆地公园会逐步出现在球面上。个人主页有预览和编辑模式，展示独立签名、足迹与手记统计、生活拼图、按城市浏览的足迹照片、按大类展示的爱好卡片和最新手记。「我的足迹」标题旁汇总城市数、公开手记数和已绑定城市的照片数。每人最多可选 5 个爱好，同一大类共用照片和介绍。

从地球切换到社区时，网页沿用已定位的国家或城市。国家社区按旅游热度分行展示有手记的城市，每行横滑预览最多 10 篇。点击城市名或「查看全部」进入该城市，返回时恢复浏览位置。全部地点与城市社区使用双列瀑布流，支持搜索和自动分页。城市卡片的「城市手记」直接打开按该城市筛选的社区。每篇手记可发布纯文字、最多九张照片或一个 10 MiB 以内的 MP4 视频。详情支持浏览照片原图、播放视频、分享链接、点赞、收藏、评论及回复。

界面支持简体中文、繁体中文、英语、西班牙语、法语和德语。未手动设置时，每次打开会按浏览器或系统首选语言显示，其他语言默认用英语。中文优先识别简繁标记，未指定时，港澳台使用繁体，其他地区使用简体。在「我的」→「设置」→「界面语言」手动选择后，本机优先使用该设置。

手记、评论和回复的翻译目标与界面语言一致。点按翻译可查看译文，也可以切回原文。旧版的独立翻译偏好不再生效。成功的按需译文在服务端缓存。个人主页的简介展示原文。

在网页个人页可查看「我收藏的手记」，在他人主页可浏览对方发布的公开手记。「寻觅当地人」卡片底部展示个人签名。可从「关于我」的拼图中选一张作为人物卡片展示图。双击或连续轻点两下人物卡片可打开对方主页。

桌面网页将旅行者页面和弹层放在同一个手机框内。本人预览和访客主页都可点按生活拼图查看原图，左右滑动切换，设为人物卡片展示图的拼图左上角会显示星标。足迹、爱好和手记照片也支持滑动浏览原图，说明文字显示在图片下方。编辑足迹时，页面默认打开列表中第一个城市的相册。

游客右滑可把最多 5 位联系人保留在当前浏览器的「待联系」。登录或注册后返回所选联系人，点击发送首条消息才创建或复用会话。注册时先填出生日期，年满 18 周岁后才能申请注册验证码。旧账号登录后需补填出生日期。网页注册需验证邮箱，并选择旅行者、专业向导或旅行社，头像、城市和简介可稍后补充。注册后默认为旅行者。上传并展示一张资质证照片后可立即成为专业向导或旅行社，并管理服务资料与套餐。平台不核验证件真伪。新照片通过内容审核后，未互相拉黑的登录用户可以查看当前照片。套餐可保存草稿或直接公开发布。演示账号由平台创建。个人主页展示账号类型，出生日期保密，年龄默认隐藏，可在资料中开启展示。

新上传的公开图片和视频进入人工审核。审核期间，含待审附件的手记仅作者可见。文字命中规则后需等待处理，通过后重新提交。审核范围、申诉和地区限制见[内容审核与申诉](docs/product/content-safety.md)。

注册使用六位邮箱验证码。已有账号可在「我的」→「设置」补验证，也可用邮箱验证码修改密码或注销账号。忘记密码时可在登录页重置。改密和注销会撤销所有设备的会话。注销后公开主页和内容下线，聊天历史保留。

登录后，「寻觅当地人」会排除当前会话列表中已有私聊的用户和挚友。移除私聊后，符合城市条件的非挚友可重新出现。网页「消息」可查看「赞和收藏」「互动评论」和「我的挚友」。私聊可发送好友申请，对方在卡片里同意后会出现在双方的挚友列表。在挚友列表点头像可查看主页，点列表项可进入私聊。确认删除后，双方解除挚友关系，聊天记录保留。消息页右上角可搜索会话，也可打开操作菜单新建群聊或查看黑名单并解除拉黑。收到对方的新消息、右滑当地人卡片，或在对方主页点「加入对话」，都可恢复私聊并在列表和搜索中重新找到它。左滑标为未读和移除列表项会同步到同一账号的其他网页会话。私聊可分享图片、地点和已公开的服务套餐。套餐卡片展示封面、名称、价格和服务城市，点击可查看套餐详情。群聊支持文字消息。地球影像和摄影素材的完整署名可在「我的」→「设置」→「素材与署名」查看。

## 环境与依赖

- [uv](https://docs.astral.sh/uv/getting-started/installation/)：统一项目工具入口，管理 Python 版本、虚拟环境和工具依赖。
- Node.js 24+：运行 TypeScript 工具链；JavaScript 依赖由 npm workspaces 和 `package-lock.json` 锁定。
- Docker Engine / Docker Desktop 与 Compose v2：运行数据库、缓存、存储、邮件和应用服务。
- Python 3.12：由 uv 按 `.python-version` 自动准备。

uv 管理的是 Python 依赖。项目通过 `uv run yotrip …` 调用各语言的工具链；Android 依赖仍由 Gradle 管理，iOS 构建仍使用 Xcode。相关边界见 [uv 官方依赖说明](https://docs.astral.sh/uv/concepts/projects/dependencies/)。

```sh
uv sync --locked
uv run yotrip doctor
uv run yotrip start
```

`start` 初始化缺失的 `.env`、构建容器并启动服务，保留现有配置和持久化数据。首次启动需要下载镜像。

| 服务 | 地址 |
| --- | --- |
| 手机网页 | http://localhost:8188 |
| 管理后台 | http://localhost:8188/admin |
| 开发邮件收件箱 | http://localhost:8025 |
| 健康检查 | http://localhost:8188/api/v1/health |
| OpenAPI | http://localhost:8188/api/v1/openapi.json |

新建开发环境的示例账号为 `traveler@yotrip.test`、`local@yotrip.test`、`admin@yotrip.test`；密码取自本地 `.env` 的 `DEMO_PASSWORD`。已有数据库中的账号保持原登录名。手机访问时，将 `PUBLIC_BASE_URL` 配置为电脑的局域网地址，并在移动工程中填写网站地址。构建独立原生界面时另行配置 API 地址。

## 目录

```text
apps/
  api/                  TypeScript API、worker、数据库迁移与种子素材
  web/src/
    features/account/   登录、注册、找回密码与邮箱验证码输入
    features/admin/     审核与内容管理
    features/chat/      会话、互动通知、好友申请与挚友列表
    features/explore/   地球、地点目录、城市选择与当地人卡片
    features/profile/   个人主页、照片、爱好与独立编辑页面
    features/stories/   旅行手记、评论与回复
  android/              Kotlin / Compose 工程
  ios/                  SwiftUI / XcodeGen 工程
packages/
  contracts/            三端契约、设计令牌、字体来源
  globe/                离线地球源码、地图纹理与署名
scripts/
  dev/                  本地配置与容器启动
  deploy/               前后端发布与共享站点热部署
  generate/             设计令牌、OpenAPI、地球资源生成
  assets/               显式更新照片、字体和人像的工具
  load/                 压测监控
tools/yotrip_tools/     uv 提供的 yotrip 命令
tests/
  unit/                 仓库、前端逻辑和构建工具检查
  tools/                Python 工具测试
  e2e/web/              浏览器回归
  integration/          真实 API、目录、恢复与自动部署验收
  load/                 k6 压测
infra/                  Nginx 与原生构建容器配置
docs/                   当前产品、架构、接口及验收文档
```

应用内部的 API 测试保留在 `apps/api/test`，便于随工作区独立运行。构建资源、截图和测试报告的存放规则见 [目录与产物约定](docs/architecture/repository.md)。

## 日常开发

```sh
# 安装锁定的 npm 依赖；已有 .env 会保留
uv run yotrip setup

# 网页开发；自动准备离线地球等静态资源
uv run yotrip dev web

# API 与队列 worker，分别在独立终端运行
uv run --env-file .env yotrip dev api
uv run --env-file .env yotrip dev worker
```

开发 API 前需启动 PostgreSQL、Redis、存储和邮件服务。具体步骤、端口及数据库迁移见 [开发指南](docs/development.md)。

本地可用 Vite 热更新。共享 Docker 环境从同一个 Git 提交构建前后端，数据库迁移和 API 就绪后才切换前端。打开的页面会自动检测新版本，正在编辑的表单会延迟刷新。

共享站点 8188 也可开启前端热部署，让本地工作区的前端改动在构建成功后自动上线。 [8188 前端热部署](docs/development.md#8188-前端热部署)

```sh
uv run yotrip watch              # 启动本地前端热更新
uv run yotrip logs               # 查看网关和 API 日志
./scripts/deploy/backend.sh main   # 发布本地 main 当前提交的前后端
```

## 构建与测试

```sh
uv run yotrip prepare                 # 只生成共享资源
uv run yotrip build                   # 构建 API、网页及三端地球资源
uv run yotrip check                   # 类型、单元测试及 Python 检查
uv run yotrip browsers                # 首次安装浏览器测试依赖
uv run yotrip test web profile-hobbies
uv run yotrip test web profile-footprints
uv run yotrip test web globe-first-open
uv run yotrip test web globe-recovery
uv run yotrip test web globe-map-loading
uv run yotrip test integration api
```

浏览器默认访问 `http://127.0.0.1:8188`，可通过 `YOTRIP_WEB_URL` 更改。不同测试的依赖、数据影响和完整命令见 [测试指南](docs/testing/README.md)。测试环境运行的集成用例会创建测试数据。

Android 构建需要 JDK 17 和 Android SDK 35；iOS 构建需要 macOS、Xcode 和 XcodeGen。详见 [Android](apps/android/README.md) 与 [iOS](apps/ios/README.md)。

原生正式包使用 HTTPS。网页支持通过 HTTP 或 HTTPS 上传资质照片。共享测试入口 8188 当前使用 HTTP，照片传输未加密，上传前请遮挡敏感信息。

## 生成文件与清理

`packages/globe` 是地球资源的源码来源。构建会将生成结果复制到网页与原生资源目录，这些副本不纳入版本控制。OpenAPI 的审阅版本位于 `docs/api/openapi.json`，网页副本在构建时生成。设计令牌由 `packages/contracts/assets/visual.json` 生成，检查会验证三端一致性。

```sh
uv run yotrip clean --dry-run
uv run yotrip clean
```

清理范围为构建输出、生成副本和 Python 字节码缓存；数据库卷、`.env`、依赖目录、原始素材、报告和签名密钥会保留。清理后运行 `uv run yotrip build` 重新生成资源。Docker 应用镜像和数据库属于部署环境，由部署主机单独盘点，详见 [开发指南](docs/development.md)。

## 文档入口

- [文档索引](docs/README.md)
- [产品需求](docs/product/requirements.md)
- [系统架构](docs/architecture/overview.md)
- [API 契约](docs/api/contract.md)
- [地球影像与署名](docs/assets/earth.md)

项目支持私聊和线下服务沟通。当前未实现支付、钱包或资金托管。
