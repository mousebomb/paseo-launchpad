import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  LAYOUT_TIERS,
  MOBILE_TIER,
  PAGE_SIZE,
  chunkPages,
  clampPage,
  layoutPage,
  matchesProject,
  resolveLayoutTier,
} from "../shared/grid.ts";

const ids = Array.from({ length: 80 }, (_, i) => i);

test("桌面宽屏档默认 7 列 × 5 行 = 每页 35 个，且保持原有顺序", () => {
  assert.equal(DEFAULT_COLUMNS, 7);
  assert.equal(DEFAULT_ROWS, 5);
  assert.equal(PAGE_SIZE, 35);

  const pages = chunkPages(ids);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].length, 35);
  assert.equal(pages[1].length, 35);
  assert.equal(pages[2].length, 10);
  // 拼接回去应与原数组完全一致（顺序未变）
  assert.deepEqual(pages.flat(), ids);
  assert.equal(pages[2][0], 70);
});

test("分页边界：空列表、刚好一页、多一个", () => {
  assert.deepEqual(chunkPages([]), []);
  assert.equal(chunkPages(ids.slice(0, 35)).length, 1);
  const over = chunkPages(ids.slice(0, 36));
  assert.equal(over.length, 2);
  assert.deepEqual(over[1], [35]);
  // 自定义每页数量（对应其它响应式档位）
  const medium = chunkPages(ids.slice(0, 30), 24);
  assert.equal(medium.length, 2);
  assert.equal(medium[0].length, 24);
  assert.equal(medium[1].length, 6);
});

test("页码钳制到 [0, pageCount - 1]，无页时为 0", () => {
  assert.equal(clampPage(0, 0), 0);
  assert.equal(clampPage(3, 0), 0);
  assert.equal(clampPage(-2, 3), 0);
  assert.equal(clampPage(2, 3), 2);
  assert.equal(clampPage(5, 3), 2);
});

test("默认布局为固定 5 行 × 7 列，空位用 null 占位且位置不变", () => {
  const rows = layoutPage(["a", "b", "c"]);
  assert.equal(rows.length, 5);
  for (const row of rows) assert.equal(row.length, 7);
  assert.equal(rows[0][0], "a");
  assert.equal(rows[0][2], "c");
  assert.equal(rows[0][3], null);
  assert.equal(rows[4][6], null);

  // 第 35 个落在最后一格
  const full = layoutPage(ids.slice(0, 35));
  assert.equal(full[4][6], 34);
});

test("自定义列数/行数对应响应式档位（例如移动端 4 × 5）", () => {
  const rows = layoutPage(ids.slice(0, 22), 4, 5);
  assert.equal(rows.length, 5);
  for (const row of rows) assert.equal(row.length, 4);
  assert.equal(rows[0][0], 0);
  assert.equal(rows[4][3], 19);
  // 第 21、22 个超出该档位每页 20 个，由 chunkPages 切到下一页
  assert.deepEqual(chunkPages(ids.slice(0, 22), 20)[1], [20, 21]);
});

test("搜索忽略大小写和首尾空格，匹配显示名或路径", () => {
  const p = { displayName: "Paseo-Launchpad", rootPath: "/Users/alex/Projects/paseo-launchpad" };
  assert.equal(matchesProject(p, ""), true);
  assert.equal(matchesProject(p, "   "), true);
  assert.equal(matchesProject(p, "launchpad"), true);
  assert.equal(matchesProject(p, "  LAUNCH  "), true);
  assert.equal(matchesProject(p, "Projects"), true);
  assert.equal(matchesProject(p, "不存在"), false);
});

test("响应式档位：从宽到窄依次匹配，阈值边界正确", () => {
  const wide = LAYOUT_TIERS.find((t) => t.id === "wide");
  const medium = LAYOUT_TIERS.find((t) => t.id === "medium");
  const compact = LAYOUT_TIERS.find((t) => t.id === "compact");
  assert.ok(wide && medium && compact);

  assert.equal(resolveLayoutTier(1200, 800).id, "wide");
  assert.equal(resolveLayoutTier(wide.minWidth, wide.minHeight).id, "wide");

  // 宽或高任一不满足宽屏档位 → 降到 medium
  assert.equal(resolveLayoutTier(wide.minWidth - 1, 800).id, "medium");
  assert.equal(resolveLayoutTier(1200, wide.minHeight - 1).id, "medium");
  assert.equal(resolveLayoutTier(medium.minWidth, medium.minHeight).id, "medium");

  // 再低一档 → compact
  assert.equal(resolveLayoutTier(medium.minWidth - 1, 500).id, "compact");
  assert.equal(resolveLayoutTier(800, medium.minHeight - 1).id, "compact");
  assert.equal(resolveLayoutTier(600, 400).id, "compact");

  // 宽度或高度低于 compact → mobile 兜底
  assert.equal(resolveLayoutTier(compact.minWidth - 1, 500).id, "mobile");
  assert.equal(resolveLayoutTier(800, compact.minHeight - 1).id, "mobile");
  assert.equal(resolveLayoutTier(390, 700).id, "mobile");
  assert.equal(resolveLayoutTier(0, 0), MOBILE_TIER);
});

test("各档位每页数量与图标尺寸递减", () => {
  const sizes = LAYOUT_TIERS.map((t) => t.iconSize);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.deepEqual(
    LAYOUT_TIERS.map((t) => `${t.id}:${t.columns}x${t.rows}`),
    ["wide:7x5", "medium:6x4", "compact:5x4", "mobile:4x5"],
  );
  assert.equal(LAYOUT_TIERS[0].columns * LAYOUT_TIERS[0].rows, 35);
  assert.equal(LAYOUT_TIERS[3].columns * LAYOUT_TIERS[3].rows, 20);
});
