// 使用本机 headless Chrome（CDP 端口 9222）把截图夹具渲染成固定尺寸 PNG。
// 用法：chrome-cdp start && node tools/screenshot/render.mjs "<url>" "<输出路径>"
import fs from "node:fs";

const [, , url, out, width = "1338", height = "1004", scale = "2"] = process.argv;
if (!url || !out) {
  console.error("用法: node tools/screenshot/render.mjs <url> <out.png> [width] [height] [scale]");
  process.exit(1);
}

const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const page = list.find((target) => target.type === "page");
if (!page) throw new Error("找不到可用的 Chrome 页面目标");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const events = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method && events.has(msg.method)) {
    const handlers = events.get(msg.method);
    events.delete(msg.method);
    handlers.forEach((fn) => fn(msg.params));
  }
};
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const once = (method) =>
  new Promise((resolve) => {
    if (!events.has(method)) events.set(method, []);
    events.get(method).push(resolve);
  });

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: Number(width),
  height: Number(height),
  deviceScaleFactor: Number(scale),
  mobile: false,
});
// 保留窗口圆角的透明 alpha
await send("Emulation.setDefaultBackgroundColorOverride", {
  color: { r: 0, g: 0, b: 0, a: 0 },
});
const loaded = once("Page.loadEventFired");
await send("Page.navigate", { url });
await loaded;
await send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
await new Promise((resolve) => setTimeout(resolve, 250));
const shot = await send("Page.captureScreenshot", {
  format: "png",
  fromSurface: true,
  captureBeyondViewport: false,
  clip: { x: 0, y: 0, width: Number(width), height: Number(height), scale: 1 },
});
fs.writeFileSync(out, Buffer.from(shot.data, "base64"));
ws.close();
