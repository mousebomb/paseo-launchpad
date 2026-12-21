import assert from "node:assert/strict";
import test from "node:test";
import {
  EDGE_RESISTANCE,
  OVERLAY_EDGE_MARGIN,
  computeDragTranslateX,
  computeOverlayShift,
} from "../shared/slide.ts";

const WIDTH = 1000;
const PAGES = 5;

test("中间页：正 offset（朝下一页）让 translateX 更负，负 offset（朝上一页）更正", () => {
  const page = 1;
  const rest = computeDragTranslateX(page, WIDTH, PAGES, 0);
  assert.equal(rest, -1000);

  const next = computeDragTranslateX(page, WIDTH, PAGES, 100);
  assert.equal(next, -1100);
  assert.ok(next < rest, "朝下一页应向左移动（translateX 更负）");

  const prev = computeDragTranslateX(page, WIDTH, PAGES, -100);
  assert.equal(prev, -900);
  assert.ok(prev > rest, "朝上一页应向右移动（translateX 更正）");
});

test("正常方向最多拖一页宽：继续拖停在相邻页的静止位置", () => {
  // 中间页朝下一页拖 2000px → 停在下一页静止位置 -2000
  assert.equal(computeDragTranslateX(1, WIDTH, PAGES, 2000), -2000);
  // 中间页朝上一页拖 -2000px → 停在上一页静止位置 0
  assert.equal(computeDragTranslateX(1, WIDTH, PAGES, -2000), 0);
});

test("首页：朝下一页不阻尼（向左移，页面跟手），朝上一页越界橡皮筋（向右移且衰减）", () => {
  // 合法前进：offset > 0 → 负位移，不衰减
  assert.equal(computeDragTranslateX(0, WIDTH, PAGES, 100), -100);
  // 越界回拉：offset < 0 → translateX 为正（向右橡皮筋），按 EDGE_RESISTANCE 衰减
  const rubber = computeDragTranslateX(0, WIDTH, PAGES, -100);
  assert.equal(rubber, 100 * EDGE_RESISTANCE);
  assert.ok(rubber > 0 && rubber < 100);
});

test("末页：朝上一页不阻尼（向右移），朝下一页越界橡皮筋（向左移且衰减）", () => {
  const page = PAGES - 1;
  const base = -page * WIDTH; // -4000
  // 合法后退：offset < 0 → translateX 更正，不衰减
  assert.equal(computeDragTranslateX(page, WIDTH, PAGES, -100), base + 100);
  // 越界前进：offset > 0 → translateX 更负，按 EDGE_RESISTANCE 衰减
  assert.equal(computeDragTranslateX(page, WIDTH, PAGES, 100), base - 100 * EDGE_RESISTANCE);
});

test("只有一页时两个方向都是越界橡皮筋", () => {
  assert.equal(computeDragTranslateX(0, WIDTH, 1, 100), -100 * EDGE_RESISTANCE);
  assert.equal(computeDragTranslateX(0, WIDTH, 1, -100), 100 * EDGE_RESISTANCE);
});

test("宽度为 0（尚未测量）时保持静止位置，不产生 NaN", () => {
  assert.equal(computeDragTranslateX(0, 0, PAGES, 100), 0);
  assert.ok(Number.isFinite(computeDragTranslateX(2, 0, PAGES, -50)));
});

test("悬停标题胶囊：居中放得下时不平移（保持对齐自身图标）", () => {
  // 网格宽 1000，中心 x=500，胶囊宽 200 → 左右各 400，远在安全边距内
  assert.equal(computeOverlayShift(500, 200, 1000), 0);
});

test("悬停标题胶囊：靠右边缘时整体左移，右边界贴在安全边距内", () => {
  const gridWidth = 1000;
  const pillWidth = 200;
  // 7 列时最后一列（索引 6）的格子中心
  const centerX = (6 + 0.5) * (gridWidth / 7);
  const shift = computeOverlayShift(centerX, pillWidth, gridWidth);
  const left = centerX - pillWidth / 2 + shift;
  const right = left + pillWidth;
  assert.ok(shift < 0, "应向左平移");
  assert.equal(right, gridWidth - OVERLAY_EDGE_MARGIN);
  assert.ok(left >= OVERLAY_EDGE_MARGIN);
});

test("悬停标题胶囊：靠左边缘时整体右移，左边界贴在安全边距内", () => {
  const gridWidth = 1000;
  const pillWidth = 200;
  // 7 列时第一列（索引 0）的格子中心
  const centerX = 0.5 * (gridWidth / 7);
  const shift = computeOverlayShift(centerX, pillWidth, gridWidth);
  const left = centerX - pillWidth / 2 + shift;
  assert.ok(shift > 0, "应向右平移");
  assert.equal(left, OVERLAY_EDGE_MARGIN);
});

test("悬停标题胶囊：刚好不越界时不平移，超出 1px 才修正", () => {
  const gridWidth = 1000;
  const pillWidth = 200;
  // 居中左边界 = maxLeft = 1000 - 8 - 200 = 792 → centerX = 892
  assert.equal(computeOverlayShift(892, pillWidth, gridWidth), 0);
  assert.equal(computeOverlayShift(893, pillWidth, gridWidth), -1);
  // 居中左边界 = minLeft = 8 → centerX = 108
  assert.equal(computeOverlayShift(108, pillWidth, gridWidth), 0);
  assert.equal(computeOverlayShift(107, pillWidth, gridWidth), 1);
});

test("悬停标题胶囊：比网格还宽的极端标题贴左安全边距", () => {
  const shift = computeOverlayShift(250, 600, 500);
  const left = 250 - 300 + shift;
  assert.equal(left, OVERLAY_EDGE_MARGIN);
});

test("悬停标题胶囊：宽度信息缺失时不平移", () => {
  assert.equal(computeOverlayShift(500, 200, 0), 0);
  assert.equal(computeOverlayShift(500, 0, 1000), 0);
});
