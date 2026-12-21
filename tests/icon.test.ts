import assert from "node:assert/strict";
import test from "node:test";
import { PROJECT_ICON_RADIUS_RATIO, projectIconRadius } from "../shared/icon.ts";

test("圆角比例与 Paseo 官方一致：边长的 25%，四舍五入", () => {
  assert.equal(PROJECT_ICON_RADIUS_RATIO, 0.25);
  // 直接用官方公式校验
  for (const size of [16, 24, 32, 40, 48, 50, 64, 79, 80, 96, 128]) {
    assert.equal(projectIconRadius(size), Math.round(size * 0.25));
  }
});

test("启动台各档位图标尺寸对应的圆角", () => {
  // wide 80 / medium 64 / compact 48 / mobile 40
  assert.equal(projectIconRadius(80), 20);
  assert.equal(projectIconRadius(64), 16);
  assert.equal(projectIconRadius(48), 12);
  assert.equal(projectIconRadius(40), 10);
});
