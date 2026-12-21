import assert from "node:assert/strict";
import test from "node:test";
import { EDGE_RESISTANCE, computeDragTranslateX } from "../shared/slide.ts";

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
