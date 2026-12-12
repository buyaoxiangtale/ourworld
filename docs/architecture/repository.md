# 目录与产物约定

## 职责

`apps` 是可交付应用，保持 Android、iOS 的原生工程约定。`packages` 保存跨客户端共享源码和源素材。网页的账号、后台、会话、地球与地点、主页、社区手记分别维护在 `apps/web/src/features`。每个目录包含页面与专用组件。跨页面的导航、网络、会话状态及视口管理由 `apps/web/src` 根目录提供。 [网页源码组织](../../apps/web/README.md#源码组织)

`scripts` 保存构建、开发、部署、素材及压测自动化；`tools/yotrip_tools` 提供 uv 命令入口。执行外部工具时保留其退出码，以仓库根目录为工作目录，不经过拼接的 shell 命令。

`tests/unit` 为仓库和前端逻辑检查，`tests/tools` 为 Python 工具测试，`tests/e2e/web` 为浏览器回归，`tests/integration` 为真实服务验收，`tests/load` 为 k6。API 集成测试和视频夹具位于 `apps/api/test`。

### 接口与共享配置

- `apps/api/src/routes.ts` 处理路由、访问权限和限流。`admin.ts` 处理管理列表、地点维护、历史认证决策和举报处置。`audit.ts` 写入操作审计，`request-fields.ts` 统一校验文本、URL 和时间游标。`age.ts` 使用共享年龄算法执行准入校验。`moderation.ts` 负责发布筛查、内容可见性、审核和申诉。`place-queries.ts` 负责地点检索与分页。`credentials.ts` 处理资质照片的确认展示、身份切换和历史记录读取。`infrastructure.ts` 校验上传内容并检查媒体读取权限。
- `tsconfig.base.json` 定义四个 TypeScript 工作区共用的编译选项，包含未使用变量和参数检查。各工作区单独配置模块解析、运行环境及产物目录。

### 地点与演示数据

- `apps/api/src/stories.ts` 集中处理手记查询、投稿、评论、互动与翻译。主页足迹与举报复用这里的可见性条件。`story-review.ts` 保存待审版本，审核通过时在同一事务中核对附件并发布。
- `apps/api/src/creation-requests.ts` 负责手记、评论、建群及举报的请求去重。`photo-uploads.ts` 统一校验图库路径与用户上传照片的归属。
- `apps/api/src/place-catalogue.json` 统一保存国家、城市、坐标、搜索别名和国家缩略图对应的城市。`place-catalogue.ts` 关联中英文介绍并生成地点 ID。
- `packages/contracts/src/city-popularity.ts` 保存国家内的[城市推荐顺序](../product/city-popularity.md)。API 分页前排序，Web 兼容仍按名称返回城市的旧服务。
- `seed-catalogue.ts` 写入地点并为最初的 50 座城市生成 200 个示例景点。示例账号和手记按这 50 座城市的顺序取值，增加城市时保留原顺序。
- `demo-profiles.ts` 保存演示人物资料，`seed-demo-profiles.ts` 只为新建的演示账号创建服务、主页和手记。正式环境增加地点使用版本迁移。

## 源文件和生成文件

| 来源 | 生成输出 | 版本控制 |
| --- | --- | --- |
| `packages/contracts/assets/visual.json` | CSS、Kotlin、Swift 和地球主题令牌 | 保留并验证同步 |
| API 路由与 OpenAPI 生成器 | `docs/api/openapi.json` | 保留接口审阅版本 |
| OpenAPI 生成器 | `apps/web/public/openapi.json` | 忽略，构建时生成 |
| `packages/globe/src`、`packages/globe/public` | `packages/globe/dist` | 忽略 |
| 地球构建输出 | 网页 `public/globe`、Android `assets/globe`、iOS `Resources/globe` | 忽略，准备资源时复制 |
| OpenFreeMap 矢量瓦片 | Web 地球近景图层 | 浏览时按需请求 |
| `apps/web/public/city-boundaries` | 城市高亮数据。取景用 `city-boundary-index.json`，远岛影响缩放时单设 `camera`，点击命中仍用完整范围 | 保留 GeoJSON 及来源信息 |
| 城市肖像 `apps/web/public/city-locals/v1` | 城市演示当地人的头像与卡片图片 | 保留，每座已配置城市 5 张 WebP |
| 地点原图与 `scripts/assets/generate-place-thumbnails.mjs` | `apps/web/src/assets/place-thumbnails` | 保留缩略图、国家索引和 `city-covers` 搜索缩略图供前端打包 |
| `apps/api/assets/photos/{countries,cities}` 与对应封面清单 | 国家和城市 JPEG、双语署名 | 保留原许可，随 API 镜像发布 |
| 应用源码 | `apps/*/dist`、原生 `build` | 忽略 |
| 验收脚本 | `artifacts`、测试报告 | 忽略 |
| uv / npm / 浏览器工具 | `.venv`、`node_modules`、`.playwright-browsers` | 忽略 |

原始地图纹理、照片、字体及其署名是构建输入，应保留。数据库、上传文件、`.env` 和签名密钥不属于构建输出。

## 清理

`uv run yotrip clean --dry-run` 显示清理列表，`uv run yotrip clean` 仅删除允许列表中的可再生成内容。工具不会跟随路径跳出仓库删除外部目录。报告、依赖缓存和持久化数据不在默认清理范围内。

同步地球构建产物时会清理目标目录里已被替换的地球入口、地图细节模块和瓦片解析脚本。部署环境的发布目录由部署脚本管理。`.backend-release.*` 和 `.hot-deploy.*` 是发布脚本的临时目录。当前共享环境使用 `yotrip_postgres-data` 持久化。其他主机尚未迁移的改名前环境仍可使用其原卷。仓库通过迁移与种子脚本初始化数据库，构建和发布均复用持久卷。迁移由 `apps/api/src/migrate.ts` 按三位数字版本执行，目录中的 SQL 文件会自动加载。国家文案和演示签名仍以数据迁移注册。每个版本在一个事务中完成，成功后写入 `schema_migrations`。现行迁移链包括社区权限、群聊、分页、重试去重、行程修订、举报与认证一致性，以及城市演示角色的显示文案、公开内容翻译缓存和演示手记正文修订。

## 数据库迁移与兼容性

迁移 `016` 添加评论点赞，`017` 添加个人签名和向导认证资料，`018` 按账号保存会话列表偏好。网页会将仍有效的旧版浏览器偏好上传一次，已保存的服务器偏好优先。个人主页统计读取可见手记、用户补录的足迹城市和已发布照片的城市绑定。

国家目录的中英文介绍来自 `apps/api/src/country-copy.ts`。迁移 `019` 一次性更新现有目录中匹配的国家介绍，保留地点的图片、坐标、别名及城市资料。新建环境初始化目录时也使用这份文案。

国家详情和城市目录为默认目录项选用专属封面。后台上传的封面优先，旧版媒体链接继续为既有手记和套餐供图。国家详情响应提供署名，所有照片的署名汇总到 `/api/v1/photo-credits`。

城市介绍来自 `apps/api/src/city-copy.ts`。迁移 `020` 将与旧种子文案一致或仍为空白的语言字段更新到当前版本，已自定义的字段按语言保留。查询城市列表和详情时，默认种子图片自动映射到该城市的新封面。

迁移 `021` 为缺少个性签名的演示账号补齐签名。迁移 `022` 根据演示账号标识及已通过的向导或旅行社资质回填账号类型。迁移 `023` 和 `024` 增加可选的性别和年龄字段。迁移 `025` 提供手记收藏和互动通知使用的表。收藏总数读取现有收藏关系。迁移 `026` 添加私聊好友申请和接受时间。迁移 `027` 删除旧的单向关注表和关注、提及通知，评论正文继续保存在 `comments`。迁移 `028` 添加手记评论回复关联，`029` 保存用户补录的足迹城市。足迹照片按文件 ID 保存城市绑定，随个人主页版式发布。

迁移 `030` 记录邮箱实际验证时间，添加一次性验证码表，并清理已过期或已使用的旧邮件链接记录。迁移 `031` 在旧链接全部失效后删除旧表 `email_tokens`。当前注册、补验证、改密和注销均使用邮箱验证码。

迁移 `032` 删除用户表中已停用的从业年限列。旧客户端更新主页时仍可带上原字段，服务器会忽略该值。当前共享实例上的用户历史行程和评价数据随业务库保留。

迁移 `033` 增加手记视频及媒体互斥约束，`034` 扩充城市目录，`035` 添加当前公开资质照片的引用。`036` 创建内容审核队列、评论隐藏状态及手记地区限制。`037` 增加私密出生日期和年龄展示开关，保留旧账号待补填状态。`038` 为仍因附件受限且未删除的旧手记补建整篇审核记录。升级步骤见[前后端发布](../development.md#前后端发布)。

迁移 `033` 添加手记视频引用及照片与视频互斥约束。视频源文件单独存放，未发布或被移除的附件无法通过公开视频接口读取。翻译语种随 API 版本发布，按需译文存放在 Redis。

迁移 `034` 为原有目录新增 20 座城市及马来西亚、越南、荷兰和墨西哥，按地点 ID 跳过已有记录。新建数据库也会先补齐所需的上级国家。注册资料、服务城市、足迹和社区共用这份目录。演示手记脚本仅处理已有配套手记素材的城市。

迁移 `035` 增加独立上传用途 `credential` 及 `users.credential_photo_id`。已有账号的照片引用初始为空，历史私密证件不自动展示。认证事务写入生效记录、切换身份并替换当前照片引用。迁移和 API 发布后，`/health` 返回 `credentialPhotos: true`，网页才允许上传。

过往设计稿和发布记录可通过 Git 历史查阅。当前操作方式以根 README 为准，验收命令集中在 [测试指南](../testing/README.md)。
