<!-- NEXUS-TPL-CANARY-7f3a9c2e | © HY-dome · github.com/HY-dome/nexus-templates -->
# 前端模板库 · templates

个人用的**前端效果模板**集合。每个模板都能独立跑起来：零依赖、单文件引擎、双击 `index.html` 就能看效果，需要嵌到别的项目里时直接抄脚本 + 数据结构。

这些模板最初都来自我自己在做的项目（NEXUS OS 等），抽出来时**只保留效果本身**，不带业务、不带后端、不带任何真实数据。

**在线预览：<https://hy-dome.github.io/nexus-templates/>**

## 模板索引

| 模板 | 目录 | 效果 | 预览 |
| --- | --- | --- | --- |
| 三维轨道星系图 | [`templates/star-map/`](templates/star-map/) | 中心星云 + 多环 3D 星系盘、星系自转、星际桥流光、近端显名字、点星系聚焦 | [桌面](templates/star-map/preview.png) · [聚焦](templates/star-map/preview-focus.png) · [手机](templates/star-map/preview-mobile.png) |

新增模板的目录与验收约定见 [`docs/adding-a-template.md`](docs/adding-a-template.md)。

## 目录结构

```
templates/
  <slug>/
    README.md          # 这个模板怎么用、参数怎么填
    index.html         # 可直接打开的演示页（含 HUD、按钮、示例接线）
    <slug>.js          # 引擎本体，零依赖，挂到 window 上 + 兼容 module.exports
    data.sample.json   # 示例数据（给人看的 JSON）
    data.sample.js     # 同一份数据的 JS 版本，供 file:// 双击时使用
    preview.png        # 截图：桌面 1440×900
    preview-focus.png  # 截图：交互态（可选）
    preview-mobile.png # 截图：手机 390×844
docs/
  adding-a-template.md # 新模板怎么加、怎么验收
```

## 本地预览

```bash
# 方式一：起个静态服务（推荐，data.sample.json 可被 fetch 覆盖）
python3 -m http.server 8080
# 打开 http://localhost:8080/templates/star-map/

# 方式二：直接双击 templates/star-map/index.html（走 data.sample.js，无网络也能看）
```

## 约定

- **零依赖**：不引入 npm 包、不用构建；需要 3D 就自己写投影，不引 three.js。
- **经典 script**：引擎用 `window.<Name>` 暴露，同时 `module.exports` 兼容打包器；不用 `type="module"`，否则 `file://` 下会被 CORS 拦。
- **数据与渲染分离**：引擎只吃「给人看的结构」，不认任何数据库模型；换一份 JSON 就换一张图。
- **多端**：≥320px 不漏、不裁、不出现横向滚动条；手机横屏、平板、桌面都要看一眼。
- **可反悔**：所有交互（旋转/缩放/聚焦/复位）都能一键回到初始视图。

## 许可与溯源

代码 MIT（见 [LICENSE](LICENSE)），随便用。每个文本文件顶部带一行溯源标记：

```js
/* NEXUS-TPL-CANARY-7f3a9c2e | © HY-dome · github.com/HY-dome/nexus-templates | ... */
```

保留这行没有任何副作用，还能让「这个效果是谁做的」有据可查；删掉也不违反 MIT，只是这条线索就断了。改动后跑 `node scripts/canary.mjs` 补标记，`--check` 用于 CI 校验（`.github/workflows/canary.yml`），以后新加的模板漏了会直接报红。

模板里的示例数据（品牌名、应用名）仅作演示，与各自公司无关。
