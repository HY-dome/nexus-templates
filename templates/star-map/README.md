<!-- NEXUS-TPL-CANARY-7f3a9c2e | © HY-dome · github.com/HY-dome/nexus-templates -->
# 三维轨道星系图 · star-map

把一堆「分组 → 成员」的数据画成一张能转的星系图：中间是主星系，其余星系按成立年份分环围着它公转，星系之间用星际桥连起来。

![桌面](preview.png)
![聚焦](preview-focus.png)
![手机](preview-mobile.png)

零依赖、单个 `.js`、Canvas 2D 手写 3D 投影，没有 three.js，也不用打包。

## 快速看效果

```bash
cd templates/star-map
python3 -m http.server 8080   # 打开 http://localhost:8080/
```

或者直接双击 `index.html`：会读 `data.sample.js`（同一份示例数据的 JS 版本），无网络也能跑。

## 嵌到自己的页面

```html
<canvas id="map" style="display:block;width:100%;height:100vh"></canvas>
<script src="starmap.js"></script>
<script>
  const map = StarMap.create(document.getElementById("map"), data, {
    autoRotate: 0.02,
    onSelect(node) {
      // node = { id, label, kind: "core" | "member" | "free", ecosystem: { id, label, color } | null }
      console.log(node);
    },
  });
</script>
```

`starmap.js` 同时支持 `module.exports`，打包环境里 `require("./starmap.js")` 也行。

## 数据结构

只认「给人看的结构」，不认任何数据库模型：

```json
{
  "center": {
    "label": "个人档案",
    "color": "#ffb545",
    "groups": [
      { "key": "identity", "label": "身份", "count": 2, "color": "#ffd166" },
      { "key": "email", "label": "邮箱", "count": 1, "color": "#4ea8ff" }
    ]
  },
  "ecosystems": [
    {
      "id": "google",
      "label": "Google",
      "color": "#4ea8ff",
      "founded": 1998,
      "members": [
        { "id": "google:Gmail", "label": "Gmail", "favorite": true },
        { "id": "google:YouTube", "label": "YouTube" }
      ]
    }
  ],
  "bridges": [{ "a": "google:Gmail", "b": "github:GitHub", "kind": "email" }],
  "links": [{ "source": "google:Gmail", "target": "google:Drive" }],
  "free": [{ "id": "free:1", "label": "RSS", "favorite": false }]
}
```

| 字段 | 说明 |
| --- | --- |
| `center` | 中心星系。`groups` 里每项会摊开成 `count` 颗星，串在中心的小轨道上；不填 `groups` 会退化成只有一颗核心星 |
| `ecosystems[].founded` | **决定这个星系在第几环**（按年份升序排环），也决定环的高度。不填按 `0` 算，全部挤到最内环 |
| `ecosystems[].color` | 星系基色。成员星的颜色由它按黄金角偏移出来，同一个星系里每颗星都略有差别 |
| `members[].favorite` | 只影响星点半径（4 → 5） |
| `bridges[].kind` | `email` / `phone`：决定光丝的冷暖色和流动光点数量（邮箱 3 颗、其余 1 颗） |
| `free` | 不属于任何星系的游离星，散在最外圈外侧 |

`id` 全局唯一即可；不填会按 `生态id:label` 自动生成。

## 参数

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `autoRotate` | `0.02` | 每秒自转角速度（弧度）；`0` 停转。运行时可直接改 `map.options.autoRotate` |
| `tilt` | `0.58` | 视角俯仰，越小越「平视」星系盘 |
| `cam` | `5.4` | 相机距离，越小透视越夸张 |
| `minZoom` / `maxZoom` | `0.5` / `4.2` | 缩放区间 |
| `focusZoom` | `1.9` | 点星系聚焦时放大到多少 |
| `labels` | `true` | 画不画名字 |
| `hint` | `true` | 画不画画布内自带的底部操作提示（外层已有提示条时建议关掉，免得重复） |
| `onSelect(node)` | — | 选中/取消选中（点空白会回调 `null`） |
| `onFocus(id)` | — | 聚焦变化，`null` 表示退出聚焦 |

## 方法

| 方法 | 作用 |
| --- | --- |
| `setData(data)` | 换数据重建布局，同时清掉聚焦与选中 |
| `focus(ecoId)` / `focus(null)` | 聚焦某个星系（镜头推近、其余星系压暗缩小）/ 退出聚焦 |
| `select(id)` / `select(null)` | 选中某颗星（高亮脉冲环 + 显示名字） |
| `zoom(factor, mx?, my?)` | 相对缩放；传 `mx,my` 就以该屏幕点为锚 |
| `reset()` | 复位：旋转、缩放、聚焦、选中全清 |
| `build()` | 只按当前尺寸重算布局（一般不用手动调） |
| `destroy()` | 摘掉事件与动画循环 |

要拿尺寸/命中信息调试，实例上有 `view`、`layout`。

## 交互

- **拖动**：横向、纵向都能无限转（角度按 2π 取模，不会到头），从星星上起手拖动也是转宇宙，抬手没位移才算点击
- **滚轮 / 双指捏合**：滚轮以光标为锚、捏合以两指中点为锚，缩放平滑过渡（`0.5 ~ 4.2`）
- **点星系**：聚焦；**点空白**：退出聚焦；**双击**：复位
- **悬停**：星点放大 + 双行提示（名字 / 所属星系）；触屏上抬手即选中

## 渲染上复刻的几个细节

抽出来的时候，这些是让画面「像宇宙」的关键，改参数前建议先看一眼：

- **环不在同一平面**：第 `ring` 环的基准高度 `(ring - 2.4) * 0.78`，再叠 `±0.2` 半径抖动和 `ring * 0.9` 的起始角，所以每环错开、不共面
- **速度符合开普勒**：`0.062 / √半径`，再乘每个星系自己的 `0.82 ~ 1.18` 偏好，外圈慢、内圈快，但每个星系转速又各不相同
- **透视**：远处缩小压暗（`persp = 5.4 / (5.4 + z)`，夹在 `0.62 ~ 1.55`），星点按深度排序后再画，互相遮挡关系正确
- **名字近显远隐**：`(depth - 1) / 0.3` 算接近度，转到远端自动淡出；标签之间有矩形避让，宁可少画也不重叠
- **星际桥不织网**：每条桥有自己的色相、弧高、波纹和呼吸相位，同一时刻只有约三分之一在场；静止时中段淡出、只从两端各伸一小段光丝，顶到跟前（选中相关星系）才整条亮起
- **中心星系**：固定 `id = __core`，轨道半径 `0.86`、星云半径是普通星系的 2.7 倍，永远在画布中心且不会被压暗

## 适配

- 画布尺寸跟着容器走（内部 `ResizeObserver`），手机竖屏自动收窄半径系数（`0.42`）避免星系盘被裁
- 画布内不打自己的 DOM，标签和提示都画在 canvas 上，嵌页面不会和外部样式打架
- 星点数 ~100 以内很轻；上千颗建议关掉 `shadowBlur` 或降 `devicePixelRatio`

## 许可

自用模板，随意取用。示例数据里的品牌与应用名仅用于演示，与各自公司无关。
