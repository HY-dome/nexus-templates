/* NEXUS-TPL-CANARY-7f3a9c2e | © HY-dome · github.com/HY-dome/nexus-templates | 保留此行可用于溯源，删掉即失去来源信息 */
/**
 * StarMap — 三维轨道星系图（模板引擎，零依赖）
 *
 * 复刻自 NEXUS OS「数字星图」的渲染与交互：
 *   · 中心 = 一个主星系（个人档案 / 任意主体），其余生态星系围绕它公转
 *   · 生态按「成立年份」分环，每条环有独立高度与倾角，不在同一平面
 *   · 开普勒式速度：半径越大越慢，每个星系再叠一层自己的速度偏好
 *   · 星际桥：渐变光丝 + 波纹 + 流动光点，静止时错峰浮现，不织成一张网
 *   · 两轴都能无限拖动旋转（不止左右），滚轮缩放，点星系聚焦
 *   · 星系名字只在离镜头近时浮现，转远自动淡出；标签自动避让
 *
 * 用法：
 *   const map = StarMap.create(canvas, data, options);
 *   map.setData(nextData); map.focus("google"); map.reset(); map.destroy();
 */

const RING_BASE = 4.6;
const RING_GAP = 1.35;
const CAM = 5.4;
const TILT = 0.58;
const CORE_ID = "__core";
const FREE_COLOR = "#96a3b8";
const TAU = Math.PI * 2;

const ringRadius = (ring) => RING_BASE + ring * RING_GAP;
const ringBaseY = (ring) => (ring - 2.4) * 0.78;
const ringTilt = () => 0.09;

function hash(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function hexHue(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return 195;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 195;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** 同一星系里每颗星也不同色：以生态基色为起点，色相按黄金角铺开 */
function starColor(name, ecoColor, index) {
  const hue = (hexHue(ecoColor) + index * 47.5 + (hash(name) % 29) - 14 + 360) % 360;
  const sat = 72 + (hash(`${name}s`) % 12);
  const light = 58 + (hash(`${name}l`) % 10);
  return `hsl(${hue.toFixed(1)} ${sat}% ${light}%)`;
}

function rgbOf(color) {
  if (color.startsWith("hsl")) {
    // hsl(...) → rgb，星点用的是 hsl，桥的渐变要按通道混色
    const nums = color.match(/-?[\d.]+/g).map(Number);
    const h = ((nums[0] % 360) + 360) % 360 / 360;
    const s = nums[1] / 100;
    const l = nums[2] / 100;
    const f = (n) => {
      const k = (n + h * 12) % 12;
      const a = s * Math.min(l, 1 - l);
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
  }
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color).trim());
  const value = m ? parseInt(m[1], 16) : 0x22d3ee;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

const DEFAULT_OPTIONS = {
  autoRotate: 0.02, // 每秒自转角速度（弧度），0 = 不自转
  tilt: TILT, // 视角俯仰
  cam: CAM, // 相机距离，越小透视越强
  minZoom: 0.5,
  maxZoom: 4.2,
  focusZoom: 1.9,
  labels: true, // 是否绘制标签
  hint: true, // 是否绘制底部操作提示
  onSelect: null,
  onFocus: null,
};

class StarMap {
  static create(canvas, data, options) {
    return new StarMap(canvas, data, options);
  }

  constructor(canvas, data, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.data = normalize(data);
    this.layout = null;
    this.view = { k: 1, tx: 0, ty: 0 };
    this.target = { k: 1, tx: 0, ty: 0 };
    this.rot = { y: 0.4, x: 0 };
    this.time = 0;
    this.focusId = null;
    this.selected = null;
    this.hover = null;
    this.drag = { active: false, lx: 0, ly: 0, moved: false };
    this.pointers = new Map(); // 多指：两指捏合缩放（触屏 / 触控板）
    this.pinch = null;
    this.hitCache = { node: null, eco: -1 };
    this.rgbCache = new Map();
    this.stopped = false;

    this._resize = this._resize.bind(this);
    this._frame = this._frame.bind(this);
    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onWheel = this._onWheel.bind(this);

    this._resize();
    this.build();
    this._observe();
    this._bind();
    requestAnimationFrame(this._frame);
  }

  // ── 数据与布局 ───────────────────────────────────────────────
  setData(data) {
    this.data = normalize(data);
    this.focusId = null;
    this.selected = null;
    this.build();
  }

  build() {
    const { width, height } = this._size();
    const eco = this.data.ecosystems;
    const ordered = eco
      .slice()
      .sort((a, b) => a.founded - b.founded || a.label.localeCompare(b.label, "zh-CN"));

    const chunk = Math.max(3, Math.ceil(ordered.length / 6));
    const clusters = [];
    const ringCounts = new Map();

    ordered.forEach((meta, rank) => {
      const ring = Math.floor(rank / chunk);
      const indexInRing = ringCounts.get(ring) ?? 0;
      ringCounts.set(ring, indexInRing + 1);
      const total = Math.min(chunk, ordered.length - ring * chunk);
      const radius = ringRadius(ring) + (indexInRing % 2 === 0 ? 0.2 : -0.2);
      const jitter = ((hash(meta.id) % 100) / 100 - 0.5) * 0.14;
      const finalRadius = radius + jitter;
      clusters.push({
        id: meta.id,
        label: meta.label,
        color: meta.color,
        count: meta.members.length,
        founded: meta.founded,
        ring,
        radius: finalRadius,
        angle: (indexInRing / total) * TAU + ring * 0.9,
        y: ringBaseY(ring) + ((hash(`${meta.id}y`) % 100) / 100 - 0.5) * 0.06,
        tilt: ringTilt(ring),
        // 开普勒式：半径越大跑得越慢，每颗星系速度还各不相同
        speed: (0.062 / Math.sqrt(finalRadius)) * (0.82 + ((hash(`${meta.id}v`) % 100) / 100) * 0.36),
        orbit: Math.min(0.22, 0.08 + 0.04 * Math.sqrt(meta.members.length)),
      });
    });

    const center = this.data.center;
    const coreCount = center.groups.reduce((sum, g) => sum + g.count, 0);
    if (coreCount > 0) {
      clusters.push({
        id: CORE_ID,
        label: center.label,
        color: center.color,
        count: coreCount,
        founded: 0,
        ring: 0,
        radius: 0,
        angle: 0,
        y: 0,
        tilt: 0,
        speed: 0,
        orbit: 0.86,
        core: true,
      });
    }

    const maxRadius =
      (clusters.reduce((m, c) => Math.max(m, c.radius + c.orbit * 1.3, Math.abs(c.y) * 1.6), 0) || 1.1) + 0.25;
    const scale = (Math.min(width, height) * (width < 640 ? 0.42 : 0.68)) / maxRadius;

    const items = new Map();
    const clusterIndex = new Map(clusters.map((c, i) => [c.id, i]));

    // 生态成员星
    for (const meta of eco) {
      const index = clusterIndex.get(meta.id);
      const cluster = clusters[index];
      meta.members.forEach((member, order) => {
        const tier = Math.floor(order / 7);
        const inTier = order % 7;
        items.set(member.id, {
          id: member.id,
          kind: "member",
          cluster: index,
          orbit: cluster.orbit * (0.62 + tier * 0.34) * (1 + (inTier % 2) * 0.12),
          base: (inTier / 7) * TAU + tier * 0.75 + ((hash(`${member.id}b`) % 100) / 100) * 0.3,
          speed: (0.16 + ((hash(`${member.id}s`) % 100) / 100) * 0.08) * (tier === 0 ? 1.1 : 0.85),
          size: member.favorite ? 5 : 4,
          phase: ((hash(`${member.id}p`) % 1000) / 1000) * TAU,
          color: starColor(member.label, cluster.color, order + 1),
          label: member.label,
        });
      });
    }

    // 中心星系的身份星（身份证 / 手机号 / 邮箱 …）
    const coreIdx = clusters.findIndex((c) => c.id === CORE_ID);
    if (coreIdx >= 0) {
      const coreCluster = clusters[coreIdx];
      items.set(`${CORE_ID}:core`, {
        id: `${CORE_ID}:core`,
        kind: "core",
        cluster: coreIdx,
        orbit: 0,
        base: 0,
        speed: 0,
        size: coreCount > 10 ? 14 : 13,
        phase: 0.6,
        color: center.color,
        label: center.label,
      });
      let order = 0;
      for (const group of center.groups) {
        for (let k = 0; k < group.count; k += 1) {
          const tier = Math.floor(order / 5);
          items.set(`${CORE_ID}:${group.key}:${k}`, {
            id: `${CORE_ID}:${group.key}:${k}`,
            kind: "member",
            cluster: coreIdx,
            orbit: coreCluster.orbit * (0.55 + tier * 0.4),
            base: (order / Math.max(1, coreCount)) * TAU,
            speed: 0.14 + ((hash(`${group.key}${k}`) % 100) / 100) * 0.07,
            size: 4.1,
            phase: ((hash(`${group.key}${k}p`) % 1000) / 1000) * TAU,
            color: group.color,
            label: group.label,
          });
          order += 1;
        }
      }
    }

    // 游离星：不属于任何生态，在外圈缓慢漂移
    for (const node of this.data.free) {
      items.set(node.id, {
        id: node.id,
        kind: "free",
        cluster: -1,
        orbit: 0,
        base: ((hash(node.id) % 1000) / 1000) * TAU,
        speed: 0.035 + ((hash(`${node.id}s`) % 100) / 100) * 0.02,
        size: node.favorite ? 3.8 : 3,
        phase: ((hash(`${node.id}p`) % 1000) / 1000) * TAU,
        color: FREE_COLOR,
        label: node.label,
      });
    }

    this.layout = {
      clusters,
      items,
      cx: width / 2,
      cy: height / 2,
      width,
      height,
      scale,
      freeRadius: maxRadius + 0.12,
    };
    this.view = { k: 1, tx: 0, ty: 0 };
    this.target = { k: 1, tx: 0, ty: 0 };
  }

  // ── 投影与轨道 ───────────────────────────────────────────────
  project(p, t) {
    const layout = this.layout;
    if (!layout) return null;
    const rotY = this.rot.y + t * this.options.autoRotate;
    const rotX = this.options.tilt + this.rot.x;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const x = p.x * cosY - p.z * sinY;
    let z = p.x * sinY + p.z * cosY;
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);
    const y = p.y * cosX - z * sinX;
    z = p.y * sinX + z * cosX;
    const cam = this.options.cam;
    const persp = Math.min(1.55, Math.max(0.62, cam / Math.max(1.4, cam + z)));
    const k = this.view.k;
    return {
      x: layout.cx + x * layout.scale * persp * k + this.view.tx,
      y: layout.cy + y * layout.scale * persp * k + this.view.ty,
      depth: persp,
    };
  }

  ecoCenter(cluster, t) {
    const angle = cluster.angle + t * cluster.speed;
    const x = Math.cos(angle) * cluster.radius;
    const z = Math.sin(angle) * cluster.radius;
    return {
      x,
      // 环的倾角让同一环上的星系沿倾斜面高低起伏，不再像一张平铺的贴纸
      y: cluster.y + z * cluster.tilt + Math.sin(t * 0.4 + cluster.ring) * 0.012,
      z,
    };
  }

  worldPos(id, t) {
    const layout = this.layout;
    const item = layout?.items.get(id);
    if (!layout || !item) return null;
    if (item.kind === "free") {
      const angle = item.base + t * item.speed;
      const lane = 0.9 + ((item.phase * 7) % 1) * 0.35;
      return {
        x: Math.cos(angle) * layout.freeRadius * lane,
        y: Math.sin(item.phase * 3 + t * 0.2) * 0.3,
        z: Math.sin(angle) * layout.freeRadius * lane,
      };
    }
    const cluster = layout.clusters[item.cluster];
    const c = this.ecoCenter(cluster, t);
    if (item.kind === "core") {
      return { x: c.x, y: c.y + Math.sin(t * 0.6 + item.phase) * 0.012, z: c.z };
    }
    const angle = item.base + t * item.speed;
    const wobble = 1 + Math.sin(t * 0.7 + item.phase) * 0.04;
    const f = this.focusId ? (this.focusId === cluster.id ? 3 : 0.5) : 1;
    return {
      x: c.x + Math.cos(angle) * item.orbit * 1.35 * wobble * f,
      y: c.y + Math.sin(angle * 1.7 + item.phase) * item.orbit * 0.42 * f,
      z: c.z + Math.sin(angle) * item.orbit * 1.05 * wobble * f,
    };
  }

  screenPos(id, t) {
    const world = this.worldPos(id, t);
    return world ? this.project(world, t) : null;
  }

  ecoScreen(cluster, t) {
    return this.project(this.ecoCenter(cluster, t), t);
  }

  // ── 渲染 ─────────────────────────────────────────────────────
  _size() {
    const rect = this.canvas.getBoundingClientRect();
    return { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
  }

  _resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dpr = dpr;
  }

  _observe() {
    if (typeof ResizeObserver === "undefined") return;
    this.observer = new ResizeObserver(() => {
      this._resize();
      this.build();
    });
    this.observer.observe(this.canvas);
  }

  _rgb(color) {
    const cached = this.rgbCache.get(color);
    if (cached) return cached;
    const out = rgbOf(color);
    this.rgbCache.set(color, out);
    return out;
  }

  _frame(now) {
    if (this.stopped) return;
    const dt = this.lastNow ? Math.min(0.05, (now - this.lastNow) / 1000) : 0.016;
    this.lastNow = now;
    this.time += dt;
    this.draw(this.time);
    requestAnimationFrame(this._frame);
  }

  draw(t) {
    const ctx = this.ctx;
    const layout = this.layout;
    if (!layout) return;
    const { width, height } = layout;
    const opts = this.options;

    this.view.k += (this.target.k - this.view.k) * 0.08;
    this.view.tx += (this.target.tx - this.view.tx) * 0.08;
    this.view.ty += (this.target.ty - this.view.ty) * 0.08;

    ctx.clearRect(0, 0, width, height);

    // 背景：近处偏亮、四周压暗的深空
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 10, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    bg.addColorStop(0, "rgba(12,26,48,0.55)");
    bg.addColorStop(0.55, "rgba(6,14,28,0.42)");
    bg.addColorStop(1, "rgba(2,6,14,0.62)");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // 远景星尘：随视角微移，各自闪烁
    for (let i = 0; i < 170; i += 1) {
      const sx = (hash(`sx${i}`) % 10000) / 10000;
      const sy = (hash(`sy${i}`) % 10000) / 10000;
      const drift = ((this.rot.y + t * opts.autoRotate) * 22) % width;
      const x = ((sx * width - drift + width * 2) % width + width) % width;
      const twinkle = 0.2 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.8 + i));
      ctx.fillStyle = `rgba(190,225,255,${twinkle * 0.5})`;
      ctx.fillRect(x, sy * height, 1.1, 1.1);
    }

    const focus = this.focusId;
    const hasFocus = Boolean(focus);
    const activeId = this.selected ?? this.hover;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const focusClusterIdx = focus ? layout.clusters.findIndex((c) => c.id === focus) : -1;

    // ── 同生态细弦：只在悬停/选中时点亮，平时交给星云表达，避免蛛网感
    for (const link of this.data.links) {
      const ia = layout.items.get(link.source);
      const ib = layout.items.get(link.target);
      if (!ia || !ib) continue;
      const sameCluster = ia.cluster >= 0 && ia.cluster === ib.cluster;
      const touches = activeId === link.source || activeId === link.target;
      if (sameCluster && !touches) continue;
      if (hasFocus && focusClusterIdx >= 0 && ia.cluster !== focusClusterIdx && ib.cluster !== focusClusterIdx) continue;
      const a = this.screenPos(link.source, t);
      const b = this.screenPos(link.target, t);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 3) continue;
      const bend = Math.min(38, dist * 0.12) * (hash(`${link.source}|${link.target}`) % 2 === 0 ? 1 : -1);
      const cx = (a.x + b.x) / 2 - (dy / dist) * bend;
      const cy = (a.y + b.y) / 2 + (dx / dist) * bend;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      if (touches) {
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = -t * 30;
        ctx.strokeStyle = "rgba(180,235,255,0.5)";
        ctx.lineWidth = 1.15;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      } else {
        // 跨生态细弦也只在两端可见 + 各自错峰呼吸，不从碟心横穿织网
        const lph = (hash(`${link.source}|${link.target}|l`) % 1000) / 1000;
        const lcy = (t * 0.05 + lph) % 1;
        const lbr = lcy < 0.45 ? Math.sin((lcy / 0.45) * Math.PI) : 0;
        if (lbr < 0.03) continue;
        const la = (hasFocus ? 0.05 : 0.18) * lbr;
        const lg = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        lg.addColorStop(0, `rgba(150,210,255,${la})`);
        lg.addColorStop(0.24, "rgba(150,210,255,0)");
        lg.addColorStop(0.76, "rgba(150,210,255,0)");
        lg.addColorStop(1, `rgba(150,210,255,${la})`);
        ctx.strokeStyle = lg;
        ctx.lineWidth = 0.65;
        ctx.stroke();
      }
    }

    // ── 星际桥：每条有自己的色相、弧高、波纹与流光，粗细各不相同；
    //    静止时按各自节奏缓慢浮现/隐去，同一时刻只有约三分之一在场
    const hotIdx = (() => {
      if (!activeId) return -1;
      const idx = layout.items.get(activeId)?.cluster;
      return idx === undefined ? -1 : idx;
    })();
    for (const bridge of this.data.bridges) {
      const ia = layout.items.get(bridge.a);
      const ib = layout.items.get(bridge.b);
      if (!ia || !ib) continue;
      if (hasFocus && focusClusterIdx >= 0 && ia.cluster !== focusClusterIdx && ib.cluster !== focusClusterIdx) continue;
      const hot = hotIdx >= 0 && (ia.cluster === hotIdx || ib.cluster === hotIdx);
      const key = `${bridge.a}|${bridge.b}`;
      const phase = (hash(`${key}w`) % 1000) / 1000;
      const cycle = (t * 0.035 + phase) % 1;
      const breath = hot ? 1 : cycle < 0.55 ? Math.sin((cycle / 0.55) * Math.PI) : 0;
      if (!hot && breath < 0.02) continue;
      const a = this.screenPos(bridge.a, t);
      const b = this.screenPos(bridge.b, t);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 6) continue;

      const h1 = hash(`${key}c`);
      const h2 = hash(`${key}v`);
      const sign = h1 % 2 === 0 ? 1 : -1;
      const curve = Math.min(64, dist * (0.1 + ((h1 % 13) / 13) * 0.13)) * sign;
      const cx = (a.x + b.x) / 2 - (dy / dist) * curve;
      const cy = (a.y + b.y) / 2 + (dx / dist) * curve;

      const [r1, g1, bl1] = this._rgb(ia.color);
      const [r2, g2, bl2] = this._rgb(ib.color);
      const tint = ((h2 % 61) - 30) / 255;
      const mix = (x, y) => Math.round(Math.min(255, Math.max(0, (x + y) / 2 + tint * 255)));
      const mr = mix(r1, r2);
      const mg = mix(g1, g2);
      const mb = mix(bl1, bl2);
      const kindWarm = bridge.kind === "email" ? 0 : 1;
      const warmR = kindWarm ? 255 : 120;
      const warmG = kindWarm ? 190 : 225;
      const warmB = kindWarm ? 105 : 255;
      const baseA = (hot ? 0.68 : hasFocus ? 0.22 : 0.5) * (hot ? 1 : breath);
      const twinkle = 0.86 + 0.14 * Math.sin(t * 1.6 + phase * 6.3);
      const top = baseA * twinkle;
      const widthPx = hot ? 1.6 : 0.55 + ((h2 % 5) / 5) * 0.7;
      const waves = 1 + (h1 % 3);
      const amp = Math.min(7, dist * 0.035);
      const wavePhase = t * 0.5 + phase * 8;

      const trace = () => {
        ctx.beginPath();
        const steps = 20;
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const iu = 1 - u;
          const bx = iu * iu * a.x + 2 * iu * u * cx + u * u * b.x;
          const by = iu * iu * a.y + 2 * iu * u * cy + u * u * b.y;
          const tx = 2 * iu * (cx - a.x) + 2 * u * (b.x - cx);
          const ty = 2 * iu * (cy - a.y) + 2 * u * (b.y - cy);
          const tl = Math.hypot(tx, ty) || 1;
          const off = Math.sin(u * Math.PI * waves * 2 + wavePhase) * amp * Math.sin(u * Math.PI);
          const px = bx - (ty / tl) * off;
          const py = by + (tx / tl) * off;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      };

      if (hot) {
        trace();
        ctx.strokeStyle = `rgba(${mr},${mg},${mb},0.1)`;
        ctx.lineWidth = 4;
        ctx.stroke();
      }

      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      if (hot) {
        grad.addColorStop(0, `rgba(${r1},${g1},${bl1},0)`);
        grad.addColorStop(0.18, `rgba(${r1},${g1},${bl1},${top * 0.6})`);
        grad.addColorStop(0.5, `rgba(${mr},${mg},${mb},${top})`);
        grad.addColorStop(0.82, `rgba(${r2},${g2},${bl2},${top * 0.6})`);
        grad.addColorStop(1, `rgba(${r2},${g2},${bl2},0)`);
      } else {
        // 静止时只从两端各伸出一小段光丝，中段淡出：有连接感，不成网
        grad.addColorStop(0, `rgba(${r1},${g1},${bl1},0)`);
        grad.addColorStop(0.13, `rgba(${r1},${g1},${bl1},${top * 0.95})`);
        grad.addColorStop(0.27, `rgba(${warmR},${warmG},${warmB},${top * 0.42})`);
        grad.addColorStop(0.5, `rgba(${mr},${mg},${mb},${top * 0.2})`);
        grad.addColorStop(0.73, `rgba(${warmR},${warmG},${warmB},${top * 0.42})`);
        grad.addColorStop(0.87, `rgba(${r2},${g2},${bl2},${top * 0.95})`);
        grad.addColorStop(1, `rgba(${r2},${g2},${bl2},0)`);
      }
      trace();
      ctx.strokeStyle = grad;
      ctx.lineWidth = widthPx;
      ctx.lineCap = "round";
      if (!hot && h1 % 3 === 0) {
        ctx.setLineDash([2, 5]);
        ctx.lineDashOffset = -t * 14 - (h2 % 7);
      }
      ctx.stroke();
      if (!hot && h1 % 3 === 0) {
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }

      // 两端小光帽：让光丝看起来是「接在」星系上，而不是浮在半空
      for (const [pt, chan] of [
        [a, `${r1},${g1},${bl1}`],
        [b, `${r2},${g2},${bl2}`],
      ]) {
        const rr = hot ? 7 : 4.5;
        const cap = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rr);
        cap.addColorStop(0, `rgba(255,255,255,${top * 0.5})`);
        cap.addColorStop(0.35, `rgba(${chan},${top * 0.3})`);
        cap.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = cap;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rr, 0, TAU);
        ctx.fill();
      }

      // 流动的数据包：邮箱桥走三粒小珠，其余是一颗更亮的头
      const seed = (hash(`${key}p`) % 1000) / 1000;
      const packets = bridge.kind === "email" ? 3 : 1;
      for (let k = 0; k < packets; k += 1) {
        const u = (t * (hot ? 0.2 : 0.13) + seed + k / packets) % 1;
        const iu = 1 - u;
        const bx = iu * iu * a.x + 2 * iu * u * cx + u * u * b.x;
        const by = iu * iu * a.y + 2 * iu * u * cy + u * u * b.y;
        const mask = Math.sin(u * Math.PI);
        const alpha = top * (0.55 + 0.45 * mask);
        if (alpha < 0.02) continue;
        const rad = (hot ? 5.5 : 3) * (0.6 + 0.4 * mask);
        const tail = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
        tail.addColorStop(0, `rgba(255,255,255,${Math.min(0.85, alpha * 1.5)})`);
        tail.addColorStop(0.32, `rgba(${warmR},${warmG},${warmB},${alpha * 0.8})`);
        tail.addColorStop(1, `rgba(${warmR},${warmG},${warmB},0)`);
        ctx.fillStyle = tail;
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();

    const labels = [];
    const activeClusterIdx = (() => {
      if (!activeId) return -1;
      const idx = layout.items.get(activeId)?.cluster;
      return idx === undefined ? -1 : idx;
    })();

    // ── 星系：星云 + 轨道 + 名字
    for (const cluster of layout.clusters) {
      const c = this.ecoCenter(cluster, t);
      const cp2 = this.project(c, t);
      if (!cp2) continue;
      const focused = focus === cluster.id;
      const dim = hasFocus && !focused ? 0.22 : 1;
      const focusScale = focused ? 3 : hasFocus ? 0.5 : 1;
      const orbitR = cluster.orbit * focusScale;
      const isCore = cluster.core;
      const nebulaR = Math.min(
        width * (isCore ? 0.2 : 0.075),
        Math.max(width * (isCore ? 0.032 : 0.02), orbitR * layout.scale * cp2.depth * this.view.k * (isCore ? 3.4 : 1.8)),
      );

      const nebula = ctx.createRadialGradient(cp2.x, cp2.y, 1, cp2.x, cp2.y, nebulaR);
      nebula.addColorStop(0, `${cluster.color}${isCore ? "77" : focused ? "55" : "33"}`);
      nebula.addColorStop(0.55, `${cluster.color}12`);
      nebula.addColorStop(1, `${cluster.color}00`);
      ctx.globalAlpha = dim;
      ctx.fillStyle = nebula;
      ctx.beginPath();
      ctx.arc(cp2.x, cp2.y, nebulaR, 0, TAU);
      ctx.fill();

      ctx.beginPath();
      for (let s = 0; s <= 64; s += 1) {
        const a = (s / 64) * TAU;
        const p = this.project(
          {
            x: c.x + Math.cos(a) * orbitR * 1.35,
            y: c.y + Math.sin(a * 1.7) * orbitR * 0.42,
            z: c.z + Math.sin(a) * orbitR * 1.05,
          },
          t,
        );
        if (!p) continue;
        if (s === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = `${cluster.color}${focused ? "66" : "2a"}`;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (cp2.y > height - 46 || cp2.x < 0 || cp2.x > width) continue;
      // 只给「离视角近」的星系挂名字：靠近镜头（depth 大）时浮现，转到远端就淡出消失
      const prox = (cp2.depth - 1.0) / 0.3;
      const near = Math.min(1, Math.max(0, prox));
      const showName = focused || cluster.core || layout.clusters.indexOf(cluster) === activeClusterIdx;
      if (!showName && near < 0.06) continue;
      labels.push({
        text: `${cluster.label} · ${cluster.count}`,
        x: Math.max(46, Math.min(width - 46, cp2.x)),
        y: Math.max(20, cp2.y - 14 - Math.min(20, orbitR * 26)),
        color: cluster.color,
        weight: focused || cluster.core ? 3 : 1,
        kind: "eco",
        big: cluster.count >= 2 || focused,
        alpha: showName ? 1 : near,
      });
    }

    // ── 星点：按深度排序，越近越大越亮
    const renderList = [];
    for (const [id, item] of layout.items) {
      const p = this.screenPos(id, t);
      if (!p) continue;
      renderList.push({ id, p, item, selected: this.selected === id, hover: this.hover === id });
    }
    renderList.sort((a, b) => a.p.depth - b.p.depth);

    for (const entry of renderList) {
      const { p, item, id } = entry;
      const cluster = item.cluster >= 0 ? layout.clusters[item.cluster] : null;
      const focused = cluster ? focus === cluster.id : !hasFocus;
      const dim = hasFocus && !focused ? 0.16 : 1;
      const boost = entry.selected || entry.hover ? 1.7 : 1;
      const focusBoost = cluster ? (hasFocus && focus === cluster.id ? 1.6 : hasFocus ? 0.8 : 1) : 1;
      const size = Math.max(
        1.2,
        item.size * p.depth * Math.min(1.35, Math.max(0.7, this.view.k)) * boost * focusBoost * Math.min(1, width / 720),
      );

      ctx.globalAlpha = dim;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, TAU);
      ctx.fillStyle = item.kind === "core" ? cluster?.color ?? item.color : item.color;
      ctx.shadowColor = item.color;
      ctx.shadowBlur = item.kind === "core" ? 16 : 8;
      ctx.fill();
      ctx.shadowBlur = 0;

      if (item.kind === "core" && cluster) {
        ctx.strokeStyle = `${cluster.color}88`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, size * 2.1, size * 0.75, -0.5, 0, TAU);
        ctx.stroke();
      }

      if (entry.selected || entry.hover) {
        ctx.strokeStyle = entry.selected ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size + 5 + Math.sin(t * 4) * 1.2, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      const showStarLabel =
        entry.selected || entry.hover || (hasFocus && focused && (item.kind === "core" || this.view.k > 1.25)) || this.view.k > 2.1;
      if (showStarLabel && opts.labels) {
        labels.push({
          text: item.label,
          x: p.x,
          y: p.y + size + 12,
          color: item.kind === "core" ? cluster?.color ?? item.color : item.color,
          weight: entry.selected || entry.hover ? 3 : 1,
          kind: item.kind === "core" ? "core" : "star",
        });
      }
    }

    // ── 标签：优先级排序 + 矩形避让，宁可少画也不重叠
    if (opts.labels) {
      labels.sort((a, b) => b.weight - a.weight);
      const compact = width < 640;
      const placed = [];
      ctx.textAlign = "center";
      for (const label of labels) {
        if (label.kind === "eco" && hasFocus && label.weight < 2) continue;
        if (compact && label.kind === "eco" && !hasFocus && this.view.k < 1.25 && !label.big && (label.alpha ?? 1) < 0.6) continue;
        ctx.font =
          label.kind === "core"
            ? "700 12px ui-monospace, Menlo, monospace"
            : label.kind === "eco"
              ? "600 10px ui-monospace, Menlo, monospace"
              : "500 9.5px ui-monospace, Menlo, monospace";
        const w = ctx.measureText(label.text).width + 10;
        const h = 14;
        const rect = { x: label.x - w / 2, y: label.y - h + 2, w, h };
        if (rect.x < 4 || rect.x + w > width - 4 || rect.y < 8 || rect.y + h > height - 8) continue;
        const overlaps = placed.some(
          (r) => !(rect.x + rect.w < r.x - 2 || rect.x > r.x + r.w + 2 || rect.y + rect.h < r.y - 2 || rect.y > r.y + r.h + 2),
        );
        if (overlaps) continue;
        placed.push(rect);
        ctx.globalAlpha = label.kind === "eco" ? 0.35 + 0.65 * (label.alpha ?? 1) : 1;
        ctx.fillStyle = "rgba(3,9,16,0.62)";
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.y, w, h, 4);
        ctx.fill();
        ctx.fillStyle = label.color;
        ctx.fillText(label.text, label.x, label.y);
        ctx.globalAlpha = 1;
      }
      ctx.textAlign = "left";
    }

    // ── 悬停提示
    if (this.hover) {
      const item = layout.items.get(this.hover);
      const pos = this.screenPos(this.hover, t);
      if (item && pos) {
        const cluster = item.cluster >= 0 ? layout.clusters[item.cluster] : null;
        const lines = [item.label, cluster ? cluster.label : "未归入生态"];
        ctx.font = "10px ui-monospace, monospace";
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
        const x = Math.min(width - w - 8, pos.x + 12);
        const y = Math.max(8, pos.y - 42);
        ctx.fillStyle = "rgba(3,10,18,0.9)";
        ctx.strokeStyle = "rgba(120,220,255,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x, y, w, 32, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(230,245,255,0.95)";
        ctx.fillText(lines[0], x + 8, y + 13);
        ctx.fillStyle = "rgba(150,200,230,0.7)";
        ctx.fillText(lines[1], x + 8, y + 25);
      }
    }

    if (opts.hint) {
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillStyle = "rgba(160,200,230,0.42)";
      ctx.textAlign = "left";
      ctx.fillText("拖动 = 360° 旋转 · 滚轮 = 缩放 · 点星系 = 聚焦 · 双击 = 复位", 14, height - 14);
    }
  }

  // ── 命中测试 ─────────────────────────────────────────────────
  _hitTest(sx, sy) {
    const t = this.time;
    const layout = this.layout;
    let best = null;
    for (const node of this.data.allNodes) {
      const pos = this.screenPos(node.id, t);
      if (!pos) continue;
      const dist = Math.hypot(pos.x - sx, pos.y - sy);
      if (dist < 14 && (!best || dist < best.dist)) best = { id: node.id, dist };
    }
    let eco = -1;
    if (layout) {
      layout.clusters.forEach((cluster, index) => {
        const pos = this.ecoScreen(cluster, t);
        if (pos && Math.hypot(pos.x - sx, pos.y - sy) < 30) eco = index;
      });
    }
    return { node: best?.id ?? null, eco };
  }

  // ── 交互 ─────────────────────────────────────────────────────
  _bind() {
    const c = this.canvas;
    c.addEventListener("pointerdown", this._onDown);
    c.addEventListener("pointermove", this._onMove);
    c.addEventListener("pointerup", this._onUp);
    c.addEventListener("pointercancel", this._onUp);
    c.addEventListener("wheel", this._onWheel, { passive: false });
    c.addEventListener("dblclick", () => this.reset());
    c.style.cursor = "grab";
    c.style.touchAction = "none";
  }

  _onDown(event) {
    const rect = this.canvas.getBoundingClientRect();
    const hit = this._hitTest(event.clientX - rect.left, event.clientY - rect.top);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.canvas.setPointerCapture(event.pointerId);

    // 第二根手指落下：切成捏合缩放，这一轮不再当旋转/点击
    if (this.pointers.size >= 2) {
      this.pinch = { dist: this._pinchDist(), k: this.target.k };
      this.drag = { active: false, lx: 0, ly: 0, moved: true };
      this.hitCache = { node: null, eco: -1 };
      return;
    }

    // 按下时先不选中：从星星上起手拖动也应该是旋转宇宙，抬手且没位移才判定为点击
    this.drag = { active: true, lx: event.clientX, ly: event.clientY, moved: false };
    this.hitCache = hit;
  }

  _pinchDist() {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 0;
  }

  _onMove(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pinch && this.pointers.size >= 2) {
      const dist = this._pinchDist();
      if (this.pinch.dist > 0 && dist > 0) {
        const pts = [...this.pointers.values()];
        const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
        const my = (pts[0].y + pts[1].y) / 2 - rect.top;
        const factor = Math.min(this.options.maxZoom, Math.max(this.options.minZoom, (this.pinch.k * dist) / this.pinch.dist)) / this.target.k;
        this.zoom(factor, mx, my);
      }
      return;
    }
    if (this.drag.active) {
      const dx = event.clientX - this.drag.lx;
      const dy = event.clientY - this.drag.ly;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.drag.moved = true;
      // 两轴都不设限：水平与垂直都能无限旋转（角度按 2π 归一，避免浮点越跑越大）
      this.rot.y = (this.rot.y + dx * 0.0045) % TAU;
      this.rot.x = (this.rot.x + dy * 0.0032) % TAU;
      this.drag.lx = event.clientX;
      this.drag.ly = event.clientY;
      return;
    }
    const hit = this._hitTest(x, y);
    this.hover = hit.node;
    this.canvas.style.cursor = hit.node || hit.eco >= 0 ? "pointer" : "grab";
  }

  _onUp(event) {
    this.pointers.delete(event.pointerId);
    if (this.pinch && this.pointers.size < 2) this.pinch = null;
    if (this.drag.active && !this.drag.moved) {
      const pending = this.hitCache;
      if (pending.node) {
        this.select(pending.node);
      } else if (pending.eco >= 0) {
        const cluster = this.layout?.clusters[pending.eco];
        if (cluster) this.focus(cluster.id);
      } else {
        this.focus(null);
        this.selected = null;
        this.options.onSelect?.(null);
      }
    }
    this.hitCache = { node: null, eco: -1 };
    this.drag.active = false;
    if (this.canvas.hasPointerCapture?.(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
  }

  _onWheel(event) {
    event.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    this.zoom(factor, mx, my);
  }

  // ── 对外方法 ─────────────────────────────────────────────────
  zoom(factor, mx = null, my = null) {
    const { width, height } = this.layout ?? { width: 0, height: 0 };
    const px = mx ?? width / 2;
    const py = my ?? height / 2;
    const target = this.target;
    const next = Math.min(this.options.maxZoom, Math.max(this.options.minZoom, target.k * factor));
    target.tx = px - ((px - target.tx) * next) / target.k;
    target.ty = py - ((py - target.ty) * next) / target.k;
    target.k = next;
  }

  select(id) {
    this.selected = id;
    const item = this.layout?.items.get(id);
    const cluster = item && item.cluster >= 0 ? this.layout.clusters[item.cluster] : null;
    if (cluster) this.focus(cluster.id);
    this.options.onSelect?.({
      id,
      label: item?.label ?? "",
      kind: item?.kind ?? null,
      ecosystem: cluster ? { id: cluster.id, label: cluster.label, color: cluster.color } : null,
    });
  }

  focus(ecoId) {
    this.focusId = ecoId;
    this.options.onFocus?.(ecoId);
    const layout = this.layout;
    if (!layout) return;
    if (!ecoId) {
      this.target = { k: 1, tx: 0, ty: 0 };
      return;
    }
    const cluster = layout.clusters.find((c) => c.id === ecoId);
    if (!cluster) return;
    const p = this.project(this.ecoCenter(cluster, this.time), this.time);
    if (!p) return;
    const nextK = this.options.focusZoom;
    const offsetX = p.x - layout.cx - this.view.tx;
    const offsetY = p.y - layout.cy - this.view.ty;
    this.target = {
      k: nextK,
      tx: layout.width / 2 - layout.cx - offsetX * (nextK / this.view.k),
      ty: layout.height / 2 - layout.cy - offsetY * (nextK / this.view.k),
    };
  }

  reset() {
    this.focusId = null;
    this.selected = null;
    this.hover = null;
    this.rot = { y: 0.4, x: 0 };
    this.build();
    this.options.onFocus?.(null);
    this.options.onSelect?.(null);
  }

  destroy() {
    this.stopped = true;
    this.observer?.disconnect();
    const c = this.canvas;
    c.removeEventListener("pointerdown", this._onDown);
    c.removeEventListener("pointermove", this._onMove);
    c.removeEventListener("pointerup", this._onUp);
    c.removeEventListener("pointercancel", this._onUp);
    c.removeEventListener("wheel", this._onWheel);
  }
}

/** 把「给人看的数据」摊平成引擎内部要的节点列表 */
function normalize(data) {
  const center = {
    label: data.center?.label ?? "个人档案",
    color: data.center?.color ?? "#ffb545",
    groups: (data.center?.groups ?? []).filter((g) => g.count > 0),
  };
  const ecosystems = (data.ecosystems ?? []).map((eco) => ({
    id: eco.id,
    label: eco.label,
    color: eco.color ?? "#22d3ee",
    founded: Number(eco.founded) || 2012,
    members: (eco.members ?? []).map((m) => ({
      id: m.id ?? `${eco.id}:${m.label}`,
      label: m.label ?? m.name ?? m.id,
      favorite: Boolean(m.favorite),
    })),
  }));
  const free = (data.free ?? []).map((n) => ({
    id: n.id ?? n.label,
    label: n.label ?? n.name ?? n.id,
    favorite: Boolean(n.favorite),
  }));
  const allNodes = [
    ...ecosystems.flatMap((eco) => eco.members),
    ...free,
    ...center.groups.flatMap((g) =>
      Array.from({ length: g.count }, (_, k) => ({ id: `${CORE_ID}:${g.key}:${k}`, label: g.label })),
    ),
    { id: `${CORE_ID}:core`, label: center.label },
  ];
  return {
    center,
    ecosystems,
    free,
    bridges: (data.bridges ?? []).filter((b) => b.a && b.b),
    links: (data.links ?? []).filter((l) => l.source && l.target),
    allNodes,
  };
}

/** 同时挂到 window 和 CommonJS，双击打开 / import / require 都能用 */
if (typeof window !== "undefined") window.StarMap = StarMap;
if (typeof module !== "undefined" && module.exports) module.exports = StarMap;
