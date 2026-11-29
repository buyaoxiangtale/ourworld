# Ourworld Web

React 19 + TypeScript + Vite。网页和管理后台共用同源 API；地球通过 `/globe/index.html` 加载 `packages/globe` 生成的离线资源。

## 开发

在仓库根目录运行：

```sh
uv sync --locked
uv run ourworld setup
uv run ourworld dev web
```

Vite 默认端口为 5173，请求默认代理到 8188。真实 API 与容器网页运行方式见 [开发指南](../../docs/development.md)。

## 源码组织

- `src/App.tsx`：导航、登录状态、语言和公共上下文。
- `src/Explore.tsx`：地球桥接、地点搜索和当地人卡片。
- `src/Stories.tsx`：社区和城市旅行故事。
- `src/Chat.tsx`：会话与消息。
- `src/NavEarth.tsx`、`src/NavPlanet.tsx` 提供底栏图标。首屏显示随网页打包的静态图，主地球开屏完成后再初始化微缩地球并加载旋转帧。
- `src/features/profile/` 包含个人主页、「我的足迹」、照片查看器、简介、爱好、城市和语言选择器。
- `src/SlidePresence.tsx`、`src/useDialogFocus.ts`：弹层退出生命周期和焦点管理。
- `src/visual-tokens.css`：从共享视觉配置生成的令牌。

「我的足迹」可编辑标语和每张照片的说明，也可选择居中的主照片。两侧小图可滚动浏览。爱好卡片横向滚动，同类爱好合并展示。上传爱好图片后，卡片在固定比例容器内等比裁切图片，未上传时显示原有表情符号。个人简介、故事和爱好通过独立页面编辑，弹层尊重减少动态效果设置。

网页在 3D 地球表面按缩放距离显示城市名、主干道、河流、街区名、次干道和公园。基础地球和国界使用本地资源，城市级瓦片和署名见 [地球包说明](../../packages/globe/README.md)。选择城市搜索结果后会直接放大并高亮城市范围。选择景点结果后会高亮所属城市。再次点击城市或景点标记可进入详情。

手机双指放大到中等倍率时即可看到区域细节。更清晰的瓦片加载期间会保留已有的地图细节和地名。
地图放大到城市近景后会使用更精细的矢量瓦片，并在缩放稳定后提高高分屏的绘制分辨率。
近景会逐步切换到适合读图的地形配色，并显示湖泊、行政区线和城市标记。缩放和拖动期间会保留已有矢量图层，优先准备视野中央的瓦片。手势结束后补齐周边瓦片和标注布局。
较远的区域视角优先显示国家、首都和主要水域，随后依次加入更多城市、道路、街区和公园。已加载的瓦片会保存在浏览器中，返回同一区域或刷新页面时会优先复用。
三级细节突出城市、城区底色、水域与主干路。继续放大到四级后会逐步补充区县、次干路和数据源提供的道路编号。
全景地球显示洲名、洋名和部分国家名称，缩放进入区域视角时淡出。暖红色陆地国界与浅蓝色海岸线分开绘制，缩到最小仍可辨认。放大倍率越高，拖动、双指缩放和滚轮缩放的灵敏度越低。
地球标注随应用语言即时切换。瓦片缺少对应译名时显示原始地名。

地球加载约两秒后显示等待说明。超过 15 秒可手动重试，当前下载会继续进行。渲染器报告错误时自动重试一次。

## 构建、预览和部署

```sh
uv run ourworld build
uv run ourworld watch
uv run ourworld logs
```

前端监听器用于本机热更新预览。共享环境使用 `./scripts/deploy/backend.sh yubs`，从同一 Git 提交构建前后端，等待 API 就绪后原子切换前端。旧页面需要的哈希资源会暂时保留，编辑表单或聊天输入时会延迟自动刷新。

`public/globe/` 和 `public/openapi.json` 是生成输出。更新地球应修改 `packages/globe`；更新 API 文档应修改路由、契约或 `scripts/generate/generate-openapi.mjs`。

## 测试

```sh
uv run ourworld browsers
uv run ourworld test web profile-owner
uv run ourworld test web profile-hobbies
uv run ourworld test web slide-exit
uv run ourworld test web globe-first-open
uv run ourworld test web globe-recovery
```

浏览器脚本集中在 `tests/e2e/web/`，纯逻辑检查位于 `tests/unit/`。完整分类见 [测试指南](../../docs/testing/README.md)。

## 登录与退出

网页在同源浏览器存储中保存有效会话，刷新和重新打开页面会恢复登录，访问令牌过期后自动续期。临时网络或服务错误保留本机登录；服务端明确撤销或过期的会话会清除。原有标签页会话会自动迁移。

个人主页管理区、设置和管理后台均提供退出登录。点击退出先显示确认弹窗；取消或关闭弹窗保留登录，确认后立即清理本机状态并同步其他标签页，服务器注销不可用时也可退出当前设备。回归入口：`uv run ourworld test web auth-session`。
