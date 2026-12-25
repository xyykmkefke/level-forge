#!/usr/bin/env node
// 生成公开分发的静态页面到 docs/（GitHub Pages 只支持 / 或 /docs 作为 Pages 源目录，零第三方依赖）。
//
// 把 app/ 下三份单文件 PWA 原样复制到 docs/，并生成首页 docs/index.html。
// GitHub Pages 从 master 的 /docs 目录发布，站点地址 https://xyykmkefke.github.io/level-forge/。
// 用法：node tools/build-site.mjs [--check]
//   --check：只比对 docs/ 下的公开页面是否与当前生成结果逐字节一致（供 CI 防产物过期），不写文件。

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const APP = path.join(ROOT, "app");
const SITE = path.join(ROOT, "docs");
const PAGES = [
  { file: "nonogram.html", title: "数织 · 唯一解", desc: "200 关（数织 100 + 多解 86 在另一页），单文件离线可玩，内联题面与答案。", tag: "200 关" },
  { file: "nonogram-multi.html", title: "数织 · 多解样板", desc: "四个包 86 关，按行/列线索判定、不内联答案；解数上限 12，支持线索校验。", tag: "86 关" },
  { file: "sokoban.html", title: "推箱子", desc: "十一包 972 关（含九个 100 关 D4 专包），内联题面与最优推法。", tag: "972 关" },
];

const indexHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#12141a">
<title>level-forge · 谜题关卡样板</title>
<style>
  :root { --bg:#12141a; --panel:#1b1e27; --line:#2c3140; --ink:#e8ecf4; --dim:#8b93a7; --accent:#6ea8fe; }
  * { box-sizing:border-box; }
  body { margin:0; padding:40px 20px 64px; background:var(--bg); color:var(--ink);
    font:15px/1.65 -apple-system,"Segoe UI","Noto Sans SC","PingFang SC",sans-serif; }
  .wrap { max-width:880px; margin:0 auto; }
  h1 { font-size:1.7rem; margin:0 0 8px; letter-spacing:.01em; }
  .lead { color:var(--dim); margin:0 0 28px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:16px; }
  a.card { display:block; padding:20px; background:var(--panel); border:1px solid var(--line);
    border-radius:12px; color:inherit; text-decoration:none; transition:border-color .15s, transform .15s; }
  a.card:hover, a.card:focus-visible { border-color:var(--accent); transform:translateY(-2px); outline:none; }
  .tag { display:inline-block; font-size:.78rem; color:var(--accent); border:1px solid var(--accent);
    border-radius:999px; padding:1px 9px; margin-bottom:10px; }
  .card h2 { font-size:1.12rem; margin:0 0 6px; }
  .card p { margin:0; color:var(--dim); font-size:.9rem; }
  footer { margin-top:34px; padding-top:18px; border-top:1px solid var(--line); color:var(--dim); font-size:.86rem; }
  footer a { color:var(--accent); }
</style>
</head>
<body>
<div class="wrap">
  <h1>level-forge · 谜题关卡样板</h1>
  <p class="lead">生成 → 唯一解 / 无猜 / 极小化证明 → 集级门禁。以下均为单文件 PWA：零外链、可离线打开、可添加到主屏幕。</p>
  <div class="grid">
${PAGES.map((p) => `    <a class="card" href="./${p.file}">
      <span class="tag">${p.tag}</span>
      <h2>${p.title}</h2>
      <p>${p.desc}</p>
    </a>`).join("\n")}
  </div>
  <footer>
    关卡难度阈值尚未经真人计时校准；数织「20 族」目标按止损条款记未达标（结构化图案天然欠定），
    真机触摸未测。源码与证据见 <a href="https://github.com/xyykmkefke/level-forge">xyykmkefke/level-forge</a>。
  </footer>
</div>
</body>
</html>
`;

function build() {
  const out = new Map();
  out.set("index.html", Buffer.from(indexHtml, "utf-8"));
  for (const p of PAGES) {
    const src = path.join(APP, p.file);
    if (!fs.existsSync(src)) throw new Error("缺少 app/" + p.file);
    out.set(p.file, fs.readFileSync(src));
  }
  return out;
}

const check = process.argv.includes("--check");
const files = build();
fs.mkdirSync(SITE, { recursive: true });
let bad = false;
for (const [name, data] of files) {
  const target = path.join(SITE, name);
  if (check) {
    const cur = fs.existsSync(target) ? fs.readFileSync(target) : Buffer.alloc(0);
    if (!cur.equals(data)) { console.error("docs/" + name + " 已过期，运行 node tools/build-site.mjs"); bad = true; }
  } else {
    fs.writeFileSync(target, data);
    console.log("docs/" + name + "  " + data.length + " B");
  }
}
if (check) {
  if (bad) process.exit(1);
  console.log("docs/ 页面与 app/ 一致");
}
