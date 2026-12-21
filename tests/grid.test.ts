import assert from "node:assert/strict";
import test from "node:test";
import {
  COLUMNS,
  PAGE_SIZE,
  ROWS,
  chunkPages,
  clampPage,
  layoutPage,
  matchesProject,
} from "../shared/grid.ts";

const ids = Array.from({ length: 58 }, (_, i) => i);

test("每页固定 24 个，且保持原有顺序", () => {
  assert.equal(PAGE_SIZE, 24);
  assert.equal(COLUMNS * ROWS, PAGE_SIZE);

  const pages = chunkPages(ids);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].length, 24);
  assert.equal(pages[1].length, 24);
  assert.equal(pages[2].length, 10);
  // 拼接回去应与原数组完全一致（顺序未变）
  assert.deepEqual(pages.flat(), ids);
  assert.equal(pages[2][0], 48);
});

test("空列表、刚好一页、多一个的边界", () => {
  assert.deepEqual(chunkPages([]), []);
  assert.equal(chunkPages(ids.slice(0, 24)).length, 1);
  const over = chunkPages(ids.slice(0, 25));
  assert.equal(over.length, 2);
  assert.deepEqual(over[1], [24]);
});

test("页码钳制到 [0, pageCount - 1]，无页时为 0", () => {
  assert.equal(clampPage(0, 0), 0);
  assert.equal(clampPage(3, 0), 0);
  assert.equal(clampPage(-2, 3), 0);
  assert.equal(clampPage(2, 3), 2);
  assert.equal(clampPage(5, 3), 2);
});

test("布局为固定 4 行 × 6 列，空位用 null 占位且位置不变", () => {
  const rows = layoutPage(["a", "b", "c"]);
  assert.equal(rows.length, ROWS);
  for (const row of rows) assert.equal(row.length, COLUMNS);
  assert.equal(rows[0][0], "a");
  assert.equal(rows[0][2], "c");
  assert.equal(rows[0][3], null);
  assert.equal(rows[3][5], null);

  // 第 25 个应落在新一页的第一格（由 chunkPages 负责），单页布局最多容纳 24 个
  const full = layoutPage(ids.slice(0, 24));
  assert.equal(full[3][5], 23);
  const overflow = layoutPage(ids.slice(0, 25));
  assert.equal(overflow[0][0], 0);
  assert.equal(overflow[0][1], 1);
});

test("搜索忽略大小写和首尾空格，匹配显示名或路径", () => {
  const p = { displayName: "Paseo-Launchpad", rootPath: "/Users/rhett/MyWork/2026/paseo-launchpad" };
  assert.equal(matchesProject(p, ""), true);
  assert.equal(matchesProject(p, "   "), true);
  assert.equal(matchesProject(p, "launchpad"), true);
  assert.equal(matchesProject(p, "  LAUNCH  "), true);
  assert.equal(matchesProject(p, "2026"), true);
  assert.equal(matchesProject(p, "不存在"), false);
});
