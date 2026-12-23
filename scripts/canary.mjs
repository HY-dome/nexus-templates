/**
 * 代码溯源标记（canary）
 *
 * 为什么要有：代码一公开就没法阻止别人拷走，但只要保留这行标记，
 * 别人把它放到 GitHub 上的公开仓库时，就能被 code search 检索到，
 * 从而知道「谁拿走了、放在哪个仓库、那个仓库在做什么」。
 *
 * 局限（别再骗自己）：标记可以一行删掉；删掉之后就查不到了。
 * 所以它只对「拿来用、但没特意清理」的人有效。
 */
import { readFile, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

export const CANARY = "NEXUS-TPL-CANARY-7f3a9c2e";
export const OWNER = "github.com/HY-dome/nexus-templates";

const TEXT_EXT = [".js", ".mjs", ".cjs", ".html", ".css", ".md", ".yml", ".yaml", ".sh", ".ts", ".jsx", ".tsx"];
const SKIP = ["data.sample.json", "package-lock.json"];

// 每种文件用各自合法的注释语法：YAML 用 #，HTML/MD 用 <!-- -->，其余用 /* */
const commentFor = (file) => {
  const body = `${CANARY} | © HY-dome · ${OWNER}`;
  if (file.endsWith(".html")) return `<!-- ${body} | 保留此行可用于溯源，删掉即失去来源信息 -->`;
  if (file.endsWith(".md")) return `<!-- ${body} -->`;
  if (file.endsWith(".yml") || file.endsWith(".yaml")) return `# ${body} | 保留此行可用于溯源，删掉即失去来源信息`;
  return `/* ${body} | 保留此行可用于溯源，删掉即失去来源信息 */`;
};

// 早期版本给 YAML 塞了 /* */，先把所有「注释形态不对」的标记行清掉再补
const STRIP = /^\s*(?:\/\*|<!--|#)\s*NEXUS-TPL-CANARY[^\n]*?(?:\*\/|-->)?\s*\n/;

function insert(content, file) {
  content = content.replace(STRIP, "");
  const line = commentFor(file);
  // HTML：放在 doctype 之后，避免出现在 <html> 之前影响老解析器
  if (file.endsWith(".html")) {
    const m = content.match(/^(\s*<!doctype[^>]*>\s*\n)/i);
    if (m) return content.slice(0, m[0].length) + line + "\n" + content.slice(m[0].length);
    return line + "\n" + content;
  }
  // shebang 要留在第一行
  if (content.startsWith("#!")) {
    const nl = content.indexOf("\n");
    return content.slice(0, nl + 1) + line + "\n" + content.slice(nl + 1);
  }
  return line + "\n" + content;
}

export function needsCanary(file, content) {
  if (!TEXT_EXT.some((e) => file.endsWith(e))) return false;
  if (SKIP.some((s) => file.endsWith(s))) return false;
  if (file.startsWith("scripts/canary.mjs")) return false; // 自身保留字符串即可
  const line = commentFor(file);
  return !content.split("\n").slice(0, 4).some((l) => l.trim() === line || (l.includes(CANARY) && l.trim().startsWith(line.slice(0, 2).trim())));
}

/** 返回改动过的文件列表；check=true 时只报告不写盘，用于 CI */
export async function stampAll({ check = false } = {}) {
  const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean);
  const changed = [];
  for (const file of files) {
    if (!existsSync(file)) continue;
    const content = await readFile(file, "utf8");
    if (!needsCanary(file, content)) continue;
    changed.push(file);
    if (!check) await writeFile(file, insert(content, file), "utf8");
  }
  return changed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes("--check");
  const changed = await stampAll({ check });
  if (!changed.length) {
    console.log("✓ 所有文件都带溯源标记");
  } else if (check) {
    console.error(`✗ 以下 ${changed.length} 个文件缺少溯源标记：\n${changed.join("\n")}\n运行 node scripts/canary.mjs 自动补上`);
    process.exit(1);
  } else {
    console.log(`已补上溯源标记（${changed.length} 个文件）：\n${changed.join("\n")}`);
  }
}
