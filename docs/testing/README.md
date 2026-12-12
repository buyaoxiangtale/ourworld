# 测试指南

所有命令从仓库根目录运行，报告输出到忽略的 `artifacts/`。

## 默认检查

```sh
uv run yotrip setup
uv run yotrip check
```

检查包含四个 TypeScript 工作区的类型、API 单元与集成用例、视觉令牌、前端发布工具，以及 Python 命令入口和清理边界。API 集成用例需要隔离的 PostgreSQL、Redis、文件存储和邮件服务。在这个环境中先运行 `npm run seed -w @yotrip/api` 完成迁移并写入城市与演示资料，再运行 `npm test`。仅执行迁移的空库缺少集成用例所需的地点。Python 格式和静态检查由锁定的 Ruff 执行。

运行 `node --test tests/unit/place-catalogue.test.mjs` 核对所有城市的边界、来源、缩略图及国家代表城市。照片回归覆盖 22 张国家详情照片和 86 张城市封面，检查 JPEG 接口、双语署名和自定义图片。城市目录更新还需核对迁移 `020` 和 `034` 是否已执行，以及城市列表和详情是否返回同一张封面。启用完整测试环境后，`uv run yotrip test integration catalog` 可检查在线国家详情图片、署名和基础演示资料。

`catalog` 使用演示账号检查目录和主页。仅在隔离测试 API 启动时显式设置 `LLM_API_KEY=""` 后，给测试命令设置 `TEST_EXPECT_UNCONFIGURED_MODEL=true`，验证未配置模型时返回 503。默认不提交主页生成任务。

## 浏览器回归

先启动网页，再安装 Chromium。多数脚本默认访问 `http://127.0.0.1:8188`。`people-cards`、`experience-ui`、`profile-items` 和 `profile-owner` 通过命令入口运行时，先构建当前源码再启动本地预览。设置 `YOTRIP_WEB_URL` 可让这四组回归直接验证指定站点。

```sh
uv run yotrip browsers
uv run yotrip test web auth-session
uv run yotrip test web guest-onboarding
uv run yotrip test web account-email
uv run yotrip test web profile-owner
uv run yotrip test web profile-public
uv run yotrip test web profile-guide
uv run yotrip test web profile-items
uv run yotrip test web profile-hobbies
uv run yotrip test web profile-footprints
uv run yotrip test web profile-package-cities
uv run yotrip test web profile-sheet-position
uv run yotrip test web slide-exit
uv run yotrip test web navigation-transitions
uv run yotrip test web globe
uv run yotrip test web globe-country-dialog
uv run yotrip test web country-cities
uv run yotrip test web globe-first-open
uv run yotrip test web globe-recovery
uv run yotrip test web globe-boundaries
uv run yotrip test web globe-search
uv run yotrip test web globe-map-loading
uv run yotrip test web globe-shanghai-focus
uv run yotrip test web chat-keyboard
uv run yotrip test web story-albums
uv run yotrip test web story-comment-replies
uv run yotrip test web story-timezones
uv run yotrip test web community-pagination
uv run yotrip test web translations
uv run yotrip test web locale
```

`profile-*` 和 `slide-exit` 使用接口夹具；`globe-country-dialog` 使用两次触摸的桥接夹具，验证国家信息不会被后续兼容点击误关，并检查正常点击与键盘关闭。`country-cities` 验证国家弹窗到城市卡片的导航、触摸横滑、鼠标拖动、方向键切换、旅游热度排序、末尾卡片与实际城市计数、返回位置保留，以及空数据、单城市和失败重试。收藏城市回归覆盖列表项打开详情、返回收藏列表、在详情取消收藏后更新列表及右侧定位操作。`globe-recovery` 使用真实 WebGL 与接口夹具，模拟上下文丢失、返回页面、静止画面缩放和恢复超时。`globe` 使用真实地点 API；`globe-boundaries` 使用本地网页构建预览和真实地点 API。测试让浏览器报告离线，保留本地资源和同源 API，确认城市细节模块已加载，并要求所有外部请求数为零，包括瓦片来源和瓦片本身。`frontend-updates`、`globe-boundaries` 和 `all` 会先自动构建当前源码，保证清理过产物后仍可执行。`people-cards`、`experience-ui`、`swipe-physics`、`nav-layout`、`account-email`、`frontend-updates` 保留独立回归入口。

`profile-items` 验证所在城市、性别、年龄和学校等标签的顺序、旧版年龄字段兼容、单项保存与取消，以及城市和语言的全页选择器。`profile-public` 检查旧账号、演示账号、账号类型的位置、空签名、有无手记及年龄的公开显示。

`account-email` 使用隔离环境和真实 Mailpit 邮件验证注册、改密、找回密码和注销。运行时将 `YOTRIP_WEB_URL` 与 `TEST_MAILPIT_URL` 指向本地测试服务，并启动邮件 worker。

`guest-onboarding` 使用接口夹具验证游客待联系上限及去重、刷新后恢复、账号间隔离、注册到原联系人、首条消息重试，以及 HTTP 下向导和旅行社立即认证或稍后认证。

`profile-footprints` 在手机和桌面验证足迹标题的三项统计、默认选中已有足迹城市、切换城市再上传、换图保留配文、同城排序及公开展示顺序，以及同城原图相册、城市手记入口、地图定位和旧照片补选城市。API 集成用例还检查旧版编辑器增删照片后，保留照片的城市绑定。

`profile-guide` 使用测试资料验证签名编辑、认证入口、单图上传后身份即时生效、更换照片、本人和访客查看资质证。`profile-sheet-position` 模拟键盘缩放和视口偏移，检查签名、报价等输入面板的位置、主页滚动位置和独立保存。API 集成测试在隔离数据库验证证件访问权限、照片更换、历史私密材料隔离和认证状态、公开服务字段、手记统计和会话偏好。跨设备验收可分别用两个浏览器会话登录同一测试账号，确认手动未读、打开后清除标记、移除后双方列表行为和新消息恢复。

`activity-inbox` 在隔离的本地网页和 API 中创建三个测试账号，验证收藏星标与总数、评论的实时通知、从主页加入和恢复对话。测试覆盖好友申请发送、取消、重发、同意、点头像和列表项分别进入主页与私聊、删除挚友前确认及双方列表实时更新，也检查黑名单按账号隔离、从消息页解除拉黑及互动通知恢复。测试手记由本地独立审核员通过，测试环境通过 `ACTIVITY_TEST_REVIEWER_TOKEN` 提供该审核员的临时访问凭据。在运行前将 `ACTIVITY_TEST_WEB_URL` 设为这套环境的本地网页地址，默认使用 `http://127.0.0.1:5192`，并启动后台任务进程。

`uv run yotrip test web all` 顺序运行全部网页脚本。含真实服务的脚本需要开发或隔离测试环境，同时设置 `YOTRIP_WEB_URL` 和 `ACTIVITY_TEST_WEB_URL`。

`navigation-transitions` 延迟页面模块、手记详情和封面图片，检查首屏交接、快速切换、返回后的滚动位置，以及城市详情是否复用已加载数据。直接运行脚本时可设置 `YOTRIP_BROWSER=webkit` 复测。

发布回归覆盖桌面手机框的访客主页和弹层、主页首屏缩略图与滚动加载、本人预览和访客主页上的拼图原图左右滑动及返回位置，以及聊天图片选择器打开后附件菜单保持展开。本人及访客的拼图原图页均检验历史故事文字已移除。爱好回归覆盖五项上限、超额旧资料及大类相册，手记图集回归覆盖原图页正文滚动。API 集成测试验证公开缩略图的大小及缓存头、历史联系方式卡片和行程标题可读，以及停止接收新的联系方式卡片与行程消息。

`globe-search` 验证搜索结果自动分页、请求过期、国家和城市定位、景点结果排除，以及城市边界和定位标记。`people-cards` 检查鼠标和触屏滑动、双击和连续轻点打开主页、方向图标、降低动态效果、卡片展示图和头像回退、建聊后主页状态及下一轮推荐。主页回归验证设置和更换展示图、星标与原图查看器。API 集成测试验证人物卡片只读取已发布的选择。`chat-keyboard` 检查会话跨页搜索、移除后搜索隐藏和收到对方消息后恢复、左滑操作、私聊菜单、消息头像入口及发送，并模拟键盘开合检查阅读位置。`story-albums` 使用接口夹具检查图集、手记发布、首次点标题时文字预览与输入框的对齐、标题与正文双向切换时的视口稳定，以及评论发布、点赞和删除。`story-comment-replies` 验证手机和桌面的回复输入、取消、失败重试、对话归组和通知定位。`story-timezones` 在上海与洛杉矶验证跨午夜、满 24 小时、夏令时、本地日期和中英文切换。`community-pagination` 检查国家和城市筛选、组合搜索、自动加载和失败重试。`story-videos` 检查图视频互斥、MP4 上传、首帧封面一致性、详情播放、编辑替换和非 MP4 提示。`translations` 检查译文目标与六种界面语言一致、忽略旧翻译偏好、原文切换与重试，可用 `YOTRIP_BROWSER=webkit` 复测。API 集成测试检查媒体归属、视频范围读取、译文缓存和源文本校验。

`globe-map-loading` 使用真实 WebGL 和受控的瓦片响应，验证首屏先加载轻量影像预览、首帧显示后再加载高清影像和地形、总览默认隐藏地名、中心瓦片先显示、返回区域复用已解码瓦片，以及刷新后在瓦片源请求期间断网时从 IndexedDB 读取已解析的缓存。离线切换到未缓存的地图层级时不应请求外部瓦片，恢复联网后应自动补齐当前视野，无需移动镜头。手机测试还检查固定双指手势的放大幅度、拖动期间保留细节、首都和其他城市按倍率分层显示、后台瓦片解析、近景第 10 级瓦片、切换时保留地名和画布像素预算。缩小时检查远离中心的可见瓦片先就绪，再切换到更广的视野。

同一测试还验证锁定国家及近景瓦片的本地化地名。`locale` 检查六种界面语言自动识别、英语回退、手动选择持久化、搜索、城市详情、API 错误、邮箱页面，以及中英文素材署名的触摸和鼠标滚动、分区跳转、新标签页链接和逐级返回。`node --test tests/unit/city-tile.test.mjs` 检查瓦片解码保留陆地公园、过滤海洋保护区、按层级读取行政边界，以及沿瓦片边缘裁切陆地填色。

`globe-shanghai-focus` 在移动视口延迟真实上海行政边界的响应，检查先居中、后高亮。还验证点击行政范围、解除锁定后再次聚焦、二次点选打开详情、地图地名和圆点样式一致，以及点击杭州的范围或地名只解除原锁定。

手机回归还对比同一双指手势在远景和近景中的相对缩放幅度，验证近景灵敏度更低。

`globe-first-open` 延迟地球和图集响应，检查底栏静态图、搜索、按当前选项卡延后加载图集、失败回退静态图、超时后继续下载和手动重试。国界变化另有 `node --test tests/unit/atlas-boundaries.test.mjs` 验证香港、澳门相关线段过滤及其他边界与海岸线保留。

## 集成与恢复

```sh
uv run yotrip test integration api
uv run yotrip test integration catalog
uv run yotrip test integration frontend-release
uv run yotrip test integration recovery
```

API 验收会使用种子账户创建测试数据；恢复验收默认只生成计划，追加 `--execute` 后才实际中断并恢复本地服务。发布验收以只读方式检查 API、worker、当前前端版本和静态资源。提交发布核对三者的提交号，热部署验收核对前端版本标记及监听容器。应在允许这些操作的测试环境执行。测试读取 `.env`，不会在输出中列出密钥。

## 原生与压测

Android / iOS 编译和设备验收见各应用 README。浏览器检查不代表原生模拟器或真机验收。

k6 脚本位于 `tests/load/mixed.js`，监控工具为 `scripts/load/monitor.mjs`。各端当前验收范围见 [验收清单](validation.md)。

## 内容审核

在隔离环境执行 API 测试。`apps/api/test/moderation.test.ts` 覆盖整篇审核、驳回与申诉、修改稿替换、删除撤审、旧稿迁移、复用附件、举报、文件权限、地区限制、套餐下架及队列翻页。`tests/e2e/web/moderation.mjs` 使用模拟接口验证移动端申诉和桌面审核页面，支持 Chromium 与 WebKit。真实上线前需用不同的测试账号和可信代理验证联调。

## 生日与年龄

`birth-date` 验证旧会话补填、未成年拦截、年龄显示开关和本机存储隐私。`guest-onboarding` 验证网页注册先填写出生日期，发码及注册均传递日期。API 测试在独立数据库上检查无效日期、并发补填和注销清理。
