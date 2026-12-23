<!-- NEXUS-TPL-CANARY-7f3a9c2e | © HY-dome · github.com/HY-dome/nexus-templates -->
# 往模板库加一个模板

一次加一个，一个模板一个目录。下面这套约定是为了让每个模板都能**单独打开就能看、单独 COPY 就能用**，不依赖仓库里的任何共享代码。

## 1. 目录

```
templates/<slug>/
  README.md           # 必填：怎么用、参数、数据结构、踩过的坑
  index.html          # 必填：可双击打开的演示页
  <slug>.js           # 必填：引擎本体
  data.sample.json    # 数据驱动型模板必填：示例数据
  data.sample.js      # 同上，JS 版（file:// 双击时用这份）
  preview.png         # 必填：桌面 1440×900
  preview-focus.png   # 可选：交互态 / 第二形态
  preview-mobile.png  # 必填：手机 390×844
```

`<slug>` 用小写连字符，和目录同名：`templates/star-map/starmap.js` 这种省略连字符的写法也接受，但别一个模板里两种风格混着来。

## 2. 代码约定

- **零依赖**：不引 npm 包、不引 CDN、不上构建。要 3D 就自己写投影。
- **经典 script**：`window.<Name>` 暴露入口，末尾 `typeof module !== "undefined" && (module.exports = <Name>)`。**不要** `type="module"`——`file://` 下会被 CORS 拦掉，双击就白屏。
- **没有 top-level await**：经典 script 里顶层 `await` 是语法错误，整个脚本直接不执行。异步初始化统一包进 `(async () => { ... })();`。
- **数据与渲染分离**：引擎只吃「给人看的结构」，不认数据库模型、不认业务字段。
- **可销毁**：有 `destroy()` 摘事件和 `requestAnimationFrame`，否则换页会漏帧。
- **不抢外部样式**：canvas 里的东西都画在 canvas 上，HUD 用自己的 class 前缀，别写全局选择器。

## 3. 演示页约定

- 尺寸跟着容器走，`#stage` 固定铺满，canvas `display:block`。
- HUD 至少要有：标题、当前数据规模、主操作按钮（自转/缩放/复位这类）、底部操作提示。
- 手机（≤640px）要单独看一遍：标题不能压到按钮上（长标题用 `<span class="long">` 在小屏隐藏）。
- 底部提示条加一层渐变底，避免和画布里的星点糊在一起。
- 演示页里留一个 `window.__<slug> = instance`，方便截图脚本和外部调试拿到实例。

## 4. 出图与验收

```bash
# 在装了 playwright 的工程里跑（本仓库不带 node_modules）
node -e '
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ executablePath: "/usr/local/bin/chromium", args: ["--no-sandbox"] });
  for (const [w, h, name] of [[1440, 900, "preview"], [390, 844, "preview-mobile"]]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto("file://" + process.cwd() + "/templates/<slug>/index.html");
    await p.waitForTimeout(1800);
    await p.screenshot({ path: `templates/<slug>/${name}.png` });
    console.log(name, errs);
    await p.close();
  }
  await b.close();
})();'
```

验收清单：

- [ ] `pageerror` 为空（0 条）
- [ ] 双击 `index.html`（`file://`）能正常出图，不是白屏
- [ ] 1440 / 390 两个宽度都不出现横向滚动条、不裁切
- [ ] 桌面、手机、平板（768 / 1024）各看一眼
- [ ] 所有交互都能回到初始视图（有复位）
- [ ] 截图体积控制在几百 KB（`convert x.png -resize 1600x -colors 200 x.png`）
- [ ] README 里的参数、方法、数据结构与实际代码一致（尤其别写没实现的能力，比如惯性、导出）

## 5. 登记

1. 在根 `README.md` 的「模板索引」表里加一行：模板名、目录、一句话效果、预览链接。
2. 确认根目录结构那一节不用改（目录结构是固定的）。
3. 提交信息写清模板名：`feat(templates): add <slug>`。

## 6. 什么时候该抽成模板

- 效果能被一句话说明白，且**不绑定具体业务数据**（星图不关心「账号」是什么，只关心「分组 + 成员」）
- 至少两个地方用得上，或者自己以后还会反复用
- 参数化之后仍然好看——如果一个效果离开某个项目的特定配色/文案就垮，那它不是模板，是那个项目的一部分
