# 国家内的城市推荐顺序

「浏览城市」按旅行热度展示已收录城市。各国统计周期、游客范围和住宿口径不同，采用按国家维护的编辑推荐顺序，未接入实时客流。优先参考同一地区可比较的到访量或过夜数据，再结合国内热门目的地和国际旅行需求。缺少同口径数据的城市按旅行目的地知名度估排，不展示分数。

## 本版参考资料

- [欧睿国际 2025 年城市目的地指数及国际到访量](https://www.euromonitor.com/newsroom/press-releases/december-2025/euromonitor-international-unveils-worlds-top-100-city-destinations-for-2025)用于判断国际热门目的地。综合指数与到访量分开参考。
- 中国内地结合[深圳市文旅部门发布的暑期热门目的地](https://wtl.sz.gov.cn/lyfw/lyxw/content/post_12343455.html)和[北京市政府发布的国庆假期出行数据](https://www.beijing.gov.cn/ywdt/gzdt/202510/t20251002_4215694.html)，将北京、上海、成都排在前三。香港、澳门同时参考国际到访热度。
- 法国参考 [Insee 的 2024 年平台住宿夜数表 3](https://www.insee.fr/fr/statistiques/8673310)，英国参考 [VisitBritain 的 2024 年入境过夜访问量](https://www.visitbritain.org/research-insights/inbound-visits-and-spend-trends-uk-town)，意大利参考 [Istat 2025 年鉴第 19 章的 2024 年住宿夜数](https://www.istat.it/wp-content/uploads/2026/03/Italian-Statistical-Yearbook-2025-Executive-summary.pdf#page=20)。

## 维护

在 [city-popularity.ts](../../packages/contracts/src/city-popularity.ts) 中按国家和城市的目录标识维护顺序。新增目录城市时同步更新并运行 `node --test tests/unit/place-catalogue.test.mjs`。临时新增且尚未排序的城市排在已排序城市之后。搜索沿用相关性顺序，注册和个人资料使用的全量目录不变。

末尾的「更多城市待解锁」由客户端绘制，不写入地点表，不计入城市数，也不提供收藏、地图、当地人或手记操作。Web 端可从这里打开搜索。
