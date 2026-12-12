# 地球离线影像与署名

> 主地球使用 `earth-day.jpg` 作地表，云层已包含在影像中，并通过 GEBCO_08 的 `earth-topology.png` 表现地形起伏。蓝色大气辉光和随相机变化的光照用于保持球面清楚。星空由程序绘制，影像和明暗均不代表实时天气或当前昼夜。

网页首屏预加载同源影像缩小得到的 `earth-preview.jpg`。地球可交互后，后台下载并替换为 4K 日间影像，同时加载地形凹凸贴图。

底栏微缩地球由同一组影像与地形纹理生成哑光陶瓷效果。底栏导航素材为本项目渲染产物。地球、社区和聊天使用帧图集，「我的」用静态图做水平位移动画。更改材质时按 [地球包说明](../../packages/globe/README.md) 重新生成。

纹理从 NASA 官方域名下载，可随 Web、Android 与 iOS 静态包离线使用。2026-11-26 重新核验并编码了日间影像。

文件位于 `packages/globe/public/textures/`，署名页位于 `packages/globe/public/credits.html`。构建应完整复制 public 内容，原生 WebView 保持相对路径 `textures/…`。详细来源、源文件与成品 SHA256、处理工具版本已随资源保存在 [asset-manifest.json](../../packages/globe/public/textures/asset-manifest.json)。

| 本地文件 | 内容与年代 | 打包尺寸 | 字节数 |
| --- | --- | --- | ---: |
| `earth-day.jpg` | Blue Marble Next Generation，2004 年 7 月月合成，含地形阴影 | 4096 × 2048 RGB JPEG（baseline） | 728,752 |
| `earth-preview.jpg` | 从应用内的日间影像等比例重采样，用于网页首屏 | 1024 × 512 RGB JPEG | 46,282 |
| `earth-topology.png` | GEBCO_08 地形/海床灰度，用作凹凸贴图 | 2048 × 1024 单通道灰度 PNG | 297,798 |

网页首屏先下载 **46,282 字节**的预览影像。完整日间影像和凹凸贴图合计 **1,026,550 字节（约 0.98 MiB）**。主地球画布按设备像素比和视口面积选取分辨率。全景最高使用 2 倍比例。Web 城市近景在缩放稳定后最高使用 2.5 倍比例，并受手机和桌面各自的像素预算限制。

**官方来源和原作者**

1. 日间影像：[NASA Blue Marble Next Generation / Base + Topography](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)。署名 **NASA Earth Observatory / Reto Stöckli**。原图为 5400 × 2700；[July 2004 原 JPEG](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/july/world.topo.200407.3x5400x2700.jpg)。该系列按月处理卫星观测，不是单次拍摄；[NASA 系列说明](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/)介绍了 MODIS 与合成方法。

2. 已移除的历史纹理（2026-11-04 之前随包分发、当前渲染从未加载）：Black Marble 2016 夜灯（NASA Earth Observatory / Joshua Stevens，VIIRS 数据来自 Miguel Román）、Blue Marble Clouds 2002（NASA GSFC / Reto Stöckli）。GEBCO_08 地形灰度（Jesse Allen / GEBCO Compilation Group）曾于 2026-11-04 移除、2026-11-06 恢复（见上表）。已移除纹理的核验记录与条款摘录保留在 git 历史与本文件早期版本中。

**复用条款和展示署名**

[NASA Earth FAQ](https://science.nasa.gov/earth/faq/)说明其原创资料通常可再发布、再使用（包括商业用途），另行标注版权的第三方资料除外，并要求致谢 NASA。[NASA Images and Media Usage Guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)进一步说明署名、第三方权利以及不得暗示 NASA 背书等条件。本次所选官方原图页面未发现额外的第三方图片版权标记。

原作者及机构名称保留在 manifest 和离线署名页。网页从「我的」页打开「设置」中的「素材与署名」，点击「地球影像来源」打开 `credits.html`，Android 和 iOS 从设置打开同一署名页；该页保留完整信用行、年代、官方链接和条款入口，无远程 JS、字体或运行时网络依赖。简短信用行可使用：**Earth imagery: NASA Earth Observatory.** 不使用 NASA 标志，也不暗示 NASA 支持本应用。

**处理和渲染约定**

日间图保留 2:1 等距经纬展开，左至右约为西经 180° 至东经 180°，上至下为北极至南极；没有镜像、裁剪、绘制或添加虚构地表。处理使用 sharp 0.35.5 / libvips 8.18.7。

- 日间图：2026-11-26 直接从 5400 × 2700 原图用 Lanczos3 重采样至 4096 × 2048，JPEG quality 84、baseline 编码，4:2:0 色度。

- 地形图：原尺寸无损转为单通道 PNG，逐像素比对解码后的 RGB 值一致。

日间图按 sRGB 颜色资料处理。开发者应延续现有球体 UV 约定，并检查城市标记与纹理经纬位置一致。

**成品 SHA256**

```text
709cc719196b945f0cf850444b59fb009503555206f6aed1d2896dded2cb7939  earth-day.jpg
7f579f5e40fca4d99192eabbcd007d8ec1349365be98a9e9e7e0e01590d335fd  earth-topology.png
```

源文件 SHA256 和源分辨率见 `asset-manifest.json`。2026-11-26 已重新核对日间图的源文件 SHA256、成品哈希、尺寸和字节数。


## 城市细节与边界

网页的区域与城市近景在原有地球上绘制。瓦片就绪后，地表随缩放逐渐从卫星配色过渡到青绿陆地和深蓝水域，并保留地形起伏。道路、河流、湖泊、行政区线、地名和陆地公园按视野加载，瓦片中标记为海洋公园或海洋保护区的填充和标签会被过滤，最近视角可用到第 10 级矢量瓦片。连续缩放期间保留已绘制的图层。瓦片按屏幕实际视野请求；缩小时优先加载新一层可见范围的边缘瓦片，再切换图层。近景海面使用连续的海陆底色。陆地填色按瓦片实际范围裁切，行政边界按缩放级别逐步加载。卫星影像、地形纹理和基础国界随应用构建。 [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [OpenStreetMap](https://www.openstreetmap.org/copyright)

`apps/web/public/city-boundaries/` 保存已收录的城市边界。每个 GeoJSON 的属性记录原始来源、年份、许可证和处理说明，城市边界贴地高亮，地图底部显示来源和许可证。目录内 86 个城市均已有边界。新增的 20 座城市采用 OpenStreetMap 行政边界，通过 Nominatim 以 0.00005° 容差简化。大部分采用市政边界。巴斯、奥克兰、皇后镇和卢克索采用统计城区，意大利部分地点采用都会区，阿姆斯特丹的现有范围未包含 Weesp。高亮用于旅行浏览，不能作为现行行政区划依据。上海、香港和釜山按底图海岸线展示陆域范围。体积较大的原始多边形以保持拓扑的方式适度简化，保留分离岛屿和内环。未收录边界的地点仅显示定位标记。

更新城市取景索引 `apps/web/src/features/explore/city-boundary-index.json` 后，运行 `node scripts/generate/city-coasts.mjs`，并同步提交 `packages/globe/src/city-coasts.json`。这份局部海岸线来自 world-atlas 的 Natural Earth 数据，用于地名放置。选中范围仍由城市 GeoJSON 决定。

区域视角先显示国家、首都和主要水域，随后按缩放逐步显示更多城市、行政区线、道路、街区和公园。当前视角的已解码瓦片可直接复用。浏览器的 IndexedDB 最多保存 160 张瓦片，每条缓存上限 512 KiB，有效期 7 天。空间允许时同时保存原始瓦片和解析后的地名与几何数据，刷新后可直接复用。旧缓存可在下次解析后补存结果。浏览器存储不可用时仍可使用当前页面的内存缓存。

地球总览不显示地名。锁定国家后，国名贴着球面显示，和它重叠的近景标注会暂时避让。三级近景突出城市、城区填色、水域和主干路，四级加入区县、次干路及瓦片数据提供的路线编号。道路、普通地名和城市高亮使用同一贴地高度，长线段和填色多边形按球面切分，避免放大时出现明显偏移或被底图切掉。
