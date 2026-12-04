#!/usr/bin/env node
// 用 Edge 无头 + CDP 截取 PWA 页面。验收要用真实渲染，不接受文字描述，所以这一步固定在仓库里。
// 用法：node tools/shoot-pwa.mjs <url> <out.png> <width> <height> [packIndex]
//   packIndex 是 #packsel 的下标（0 起），省略则不动包选择。
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [url, out, width = "1280", height = "960", packIndex] = process.argv.slice(2);
if (!url || !out) {
  console.error("用法：node tools/shoot-pwa.mjs <url> <out.png> <width> <height> [packIndex]");
  process.exit(2);
}

const EDGE_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];
const edge = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!edge) {
  console.error("找不到 Edge，请确认安装路径");
  process.exit(2);
}

const port = 9223 + Math.floor(Math.random() * 200);
const profile = path.join(process.env.TEMP || "/tmp", `edge-pwa-${Date.now()}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edge, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  `--window-size=${width},${height}`,
  "--no-first-run",
  "--disable-gpu",
  "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let page = null;
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = list.find((t) => t.type === "page");
      if (page) break;
    } catch {}
  }
  if (!page) throw new Error("CDP 未就绪");

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.addEventListener("open", r, { once: true });
    ws.addEventListener("error", j, { once: true });
  });

  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send("Page.enable");
  await send("Page.navigate", { url });
  await sleep(1200);

  if (packIndex !== undefined) {
    await send("Runtime.evaluate", {
      expression: `(() => { const s = document.getElementById('packsel');
        if (!s) return 'no-packsel';
        s.selectedIndex = ${Number(packIndex)};
        s.dispatchEvent(new Event('change'));
        return s.options[s.selectedIndex] && s.options[s.selectedIndex].text; })()`,
    });
    await sleep(600);
  }

  const info = await send("Runtime.evaluate", {
    expression: `JSON.stringify({
      title: document.title,
      selected: (document.getElementById('packsel')?.selectedOptions?.[0]?.text) || null,
      meta: document.getElementById('meta')?.textContent || null,
      gate: document.getElementById('gate')?.textContent || null,
      level: document.querySelector('.pill')?.textContent || null,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth
    })`,
    returnByValue: true,
  });

  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(shot.data, "base64"));

  console.log(JSON.stringify({ out, info: JSON.parse(info.result.value) }));
} finally {
  try { ws?.close(); } catch {}
  try { proc.kill(); } catch {}
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
