# 开发指南

## 工具链

仓库使用 uv 管理 Python 3.12、工具依赖和 `yotrip` 命令。`uv.lock`、`package-lock.json` 和 Gradle wrapper 都应保留；依赖更新应通过对应解析器生成锁文件。

```sh
uv sync --locked
uv run yotrip doctor
uv run yotrip setup
```

`setup` 执行 `npm ci` 并仅在 `.env` 不存在时复制模板、生成随机签名密钥。`.env` 不应提交到仓库。

## 完整容器环境

```sh
uv run yotrip start
uv run yotrip logs
uv run yotrip stop
```

`start` 分别构建 API、网页和前端发布镜像，然后启动两个 API 实例、worker、Nginx、PostgreSQL、Redis、SeaweedFS 和 Mailpit。`stop` 保留数据卷。

根目录 `Dockerfile` 同时定义 `api`、`web` 和 `frontend-release` 构建目标。本地 Compose 和分支发布共用其中的 `api` 目标。

数据库端口为本机 5432；Redis 为本机 56379；S3 为本机 8333；Mailpit 为本机 8025。网页默认端口由 `WEB_PORT` 控制，默认 8188。完整配置见根目录 `compose.yaml` 与 `.env.example`。

## 本地进程开发

先启动基础服务，再执行迁移与种子初始化。以下命令在仓库根目录运行：

```sh
uv run docker compose up -d postgres redis storage mailpit
uv run --env-file .env npm run migrate -w @yotrip/api
uv run --env-file .env npm run seed -w @yotrip/api
uv run --env-file .env yotrip dev api
```

另开终端运行 worker 与网页：

```sh
uv run --env-file .env yotrip dev worker
uv run yotrip dev web
```

API 默认 3000，Vite 默认 5173，Vite 默认将 `/api` 和 `/media` 转发到 `http://127.0.0.1:8188`。直接连接本地 API 进程时，用 `API_PROXY_TARGET=http://127.0.0.1:3000` 启动 Vite。只有容器入口 Nginx 会提供完整的同源部署和生产构建。

### 邮箱验证码投递

本地 Compose 默认通过 Mailpit 收件。部署到需要发送到真实邮箱的环境时，为 Compose 配置 `YOTRIP_SMTP_HOST`、`YOTRIP_SMTP_PORT`、`SMTP_USER`、`SMTP_PASSWORD` 和邮件服务商认可的发件地址 `SMTP_FROM`。直接运行 worker 时，主机和端口使用 `SMTP_HOST` 和 `SMTP_PORT`。启动 worker 后，用一个测试邮箱检查注册验证码是否送达。

### 腾讯云 MPS 文本翻译

主账号开通腾讯云媒体处理（MPS）后，给程序子账号授予 `mps:TextTranslation` 权限，在本机 `.env` 或部署环境中设置 `MPS_SECRET_ID` 和 `MPS_SECRET_KEY`。API 和 worker 在启动时读取配置。Worker 预生成中英手记译文。繁体中文、西班牙语、法语和德语的手记，以及所有语种的评论和回复，由 YoTrip API 按需翻译。成功结果在共享 Redis 中缓存 30 天。 [MPS 开通说明](https://cloud.tencent.com/document/faq/862/117336)

MPS 配置缺失时，worker 暂停生成新手记译文，按需翻译接口返回服务不可用，已有译文仍可阅读。演示当地人简介保留独立的后台翻译流程。 [腾讯云接口说明](https://cloud.tencent.com/document/api/862/126431)

## 共享资源

```sh
uv run yotrip prepare
uv run yotrip build
```

资源准备依次生成视觉令牌和 OpenAPI，构建共享契约与地球，再复制离线地球到三个客户端。交互小球的材质从 `packages/globe/src/planet-icons.ts` 维护。造型变化时，先按 [地球包说明](../packages/globe/README.md) 更新地球、社区和聊天图集及四张 Web 静态图，再准备共享资源。正常构建使用已入库的原始素材。

素材更新是显式操作：

```sh
uv run yotrip media photos
uv run yotrip media fonts
uv run yotrip media portraits --manifest /path/to/source-records.json
```

照片来源和许可随素材保存。人像处理需要明确提供源记录。

地点的名称、别名、坐标和所属国家统一维护在 `apps/api/src/place-catalogue.json`。更新 `cities` 时保留已发布的 `batch`，后续扩容使用新批次和新迁移。添加国家时，`photoCity` 填该国已有城市的标识。同步补充中英文文案、封面、署名和城市边界。

`uv run yotrip media photos` 复用本地已有的城市照片和署名，缺失时才下载。全部成功后才更新 `places.json`。
城市封面及署名分别存放在 `apps/api/assets/photos/cities` 和 `city-covers.json`。更新后运行 `node scripts/assets/generate-place-thumbnails.mjs` 生成 Web 搜索列表缩略图。国家详情封面用同一目录下的 `countries` 和 `country-covers.json`。发布 API 时会一起打包。

## 本地前端预览

```sh
uv run yotrip watch
```

Vite 在 5173 热更新。共享 Web 入口 8188 默认通过 Docker 发布卷提供已提交并发布的版本，也可开启下文的前端热部署。前端发布、入口资源与旧版本保留规则可用 `npm run test:frontend-release` 验证。

## 前后端发布

在运行 YoTrip Compose 项目的主机上，从仓库根目录执行：

```sh
./scripts/deploy/backend.sh main
```

参数支持分支、标签或提交号，省略时使用当前的 Git 提交。脚本从同一提交构建两个镜像，暂停前端监听容器，再执行数据库迁移。两个 API 实例与 worker 使用新版镜像并经网关验证就绪后，脚本才原子切换前端目录。迁移失败时，原版本继续服务。API 就绪或前端切换失败时，脚本保留原前端并尝试恢复旧后端，已完成的数据库迁移会保留。此入口适用于已有数据库和网关的共享环境，首次初始化使用上面的完整容器流程。

当 npm 下载遇阻，且 BuildKit 缓存已经包含锁文件所需的依赖包时，可加 `YOTRIP_NPM_OFFLINE=true` 重试发布。缺少依赖时会在构建阶段退出，当前线上版本继续服务。

升级前先检查 `schema_migrations`，备份业务库并验证能恢复。迁移 `036` 启用内容审核，`037` 要求旧账号登录后补填出生日期。禁止在业务库运行测试种子初始化。

从 `037` 或更早版本首次升级到 `038` 时，使用 `YOTRIP_PAUSE_WRITERS=true ./scripts/deploy/backend.sh main`。两个镜像构建成功后，脚本会暂停 API 和 worker，避免回填整篇审核记录期间旧版继续写入。此时 API 会短暂不可用。迁移失败时脚本重启原容器并刷新网关。常规兼容升级不需要设置该变量。

升级后确认 `schema_migrations` 已记录 `038`，`GET /api/v1/health` 返回 `storyReview: true`。用隔离环境验证新稿通过后发布、驳回不发布、修改稿待审保留原版及申诉流程。

### YoTrip 改名后接续已有环境

新安装使用 `yotrip` Compose 项目和 `yotrip-*` 镜像。启动和发布脚本会识别旧的 `ourworld_postgres-data` 数据卷，并保留原 Compose 项目和数据库、存储桶及 Redis 队列标识。共享测试环境已迁移到 `yotrip`。两套数据卷同时存在时默认选择 `yotrip`，可用 `YOTRIP_COMPOSE_PROJECT` 指定目标。对旧环境手动运行 Compose 命令时，请设置 `YOTRIP_COMPOSE_PROJECT=ourworld YOTRIP_STATE_NAMESPACE=ourworld`。原有安装的 Android/iOS 标识、浏览器会话与已保存内容的内部标识继续兼容。

## 8188 前端热部署

```sh
./scripts/deploy/frontend-hot-deploy.sh start
./scripts/deploy/frontend-hot-deploy.sh status
docker logs --tail 50 yotrip-frontend-hot-deploy
./scripts/deploy/frontend-hot-deploy.sh stop
```

开启后，容器会监听本地工作区的 Web、地球和共享契约源码及素材。保存后自动构建，构建成功才切换 8188 的网页资源，失败时保留上个可用版本。工作区热部署版本在 `/frontend-version.json` 中带有 `-hot-` 标记。后端代码和数据库迁移走提交发布流程。修改依赖并提交后，用 `stop` 和 `start` 重建热部署容器，使运行镜像的依赖锁文件与工作区一致。前后端发布会暂停 YoTrip 热部署容器，发布结束后自动恢复。翻译扩展和视频依赖后端能力，前端通过 `/api/v1/health` 判断当前部署可用的语种与视频大小上限。监听器比较已发布的源码指纹，工作区内容与发布内容相同时继续提供 Git 提交版。改名前的热部署容器只在发布失败且线上仍是旧版时恢复。

## 部署后验证与清理

- 发布后运行 `uv run yotrip test integration frontend-release`，核对就绪接口、前端资源及 API 和 worker 的 Git 提交。邮箱流程用独立测试账号验证。可在 [测试指南](testing/README.md) 中查看 `account-email` 的环境要求。
- 容器、镜像和数据卷需在同一部署主机和 Compose 项目下清点。清理旧镜像时，按镜像 ID 核对运行中及已停止的容器引用，并保留需要用于回滚的版本。不要通过全局 prune 清理同机项目。
- 当前 PostgreSQL 服务使用 `postgres-data` 卷。可在 PostgreSQL 内查询 `pg_database` 盘点用户数据库，并对照当前 API 实际连接的数据库和容器绑定的数据卷。默认业务库 `yotrip` 在改名前的环境中可能仍叫 `ourworld`，`postgres` 是默认管理库，模板库用于创建数据库。文件存储和 Redis 也各有持久卷。
- 共享环境使用业务库 `yotrip` 和 `yotrip_postgres-data` 卷。执行迁移前，备份业务库并验证备份可读取。对象存储使用 `yotrip_storage-data`，历史 `ourworld_storage-data` 卷按对象存储备份保留。
- 已下线的行程和评价数据留在业务库内供历史查阅和回滚。旧行程标题仍可从聊天历史查看。
- 只有确认用途、消费者和备份的旧库或旧卷才适合删除。停服务命令保留这些卷。仓库的 `apps/api/migrations/` 是新库初始化和旧库升级所需的迁移链。

### 城市演示当地人

`npm run seed:city-locals -w @yotrip/api` 会按数据库中的城市生成当地人，每城五位。重复运行保留同一账号、已发布主页和聊天历史。新增城市后可单独运行这个命令，全量 seed 也会运行它。

这些角色使用虚构头像和笔名，姓名只显示笔名，发现卡片和私聊标题下方单独标注「演示账号」，简介正文直接展示人物介绍。中国大陆城市默认显示中文原文，其他城市默认显示英文原文。原文语言与界面语言不同时，读者可以切换到 worker 持久化的译文或切回原文。角色没有登录邮箱或密码。每座已配置城市的五张原创虚构肖像放在 `apps/web/public/city-locals/v1/<city-id>/1.webp` 至 `5.webp`，依次对应街区漫步、市集料理、摄影、阅读和写生。中英文简介取自 `apps/api/src/city-local-settings.ts` 中该城的街区、市集和户外地点。新增城市时一并补齐图像和地点；尚未配置的城市使用通用插画。重新运行种子命令会同步已有城市演示账号的头像和简介。经验证的旅人可在私聊中发文字，系统按角色兴趣、消息主题和来信语言生成中文或英文回复，直接显示建议。回复与用户消息在同一事务中保存，仅在首次写入时触发。

新增 20 座城市后，迁移本身不会创建演示账号或手记。没有专属肖像的城市使用默认头像。原有 66 座城市配有手记素材，可运行 `node apps/api/dist/seed-city-journals.js` 发布演示手记。它为每个账号写入带两张图片的本地手记，使用稳定的帖子 ID，重复运行会保留已有手记及其互动。
