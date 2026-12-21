import assert from "node:assert/strict";
import test from "node:test";
import { classifyNavigationKey, moveGridIndex } from "../shared/navigation.ts";

test("识别方向键与回车，忽略其他按键和修饰键组合", () => {
  const base = { ctrlKey: false, metaKey: false, altKey: false };
  assert.equal(classifyNavigationKey({ ...base, key: "ArrowLeft" }), "left");
  assert.equal(classifyNavigationKey({ ...base, key: "ArrowRight" }), "right");
  assert.equal(classifyNavigationKey({ ...base, key: "ArrowUp" }), "up");
  assert.equal(classifyNavigationKey({ ...base, key: "ArrowDown" }), "down");
  assert.equal(classifyNavigationKey({ ...base, key: "Enter" }), "confirm");
  assert.equal(classifyNavigationKey({ ...base, key: "a" }), null);
  assert.equal(classifyNavigationKey({ ...base, key: "ArrowRight", metaKey: true }), null);
  assert.equal(classifyNavigationKey({ ...base, key: "Enter", isComposing: true }), null);
});

test("左右移动下标 ±1，可跨行；上下移动 ±列数（保持同一列）", () => {
  // 7 列矩阵，共 35 项
  assert.equal(moveGridIndex(3, "left", 7, 35), 2);
  assert.equal(moveGridIndex(3, "right", 7, 35), 4);
  // 行尾向右进入下一行行首
  assert.equal(moveGridIndex(6, "right", 7, 35), 7);
  assert.equal(moveGridIndex(7, "left", 7, 35), 6);
  assert.equal(moveGridIndex(10, "up", 7, 35), 3);
  assert.equal(moveGridIndex(10, "down", 7, 35), 17);
  // 6 列、24 项两页：第 10 项（下标 10）向下是第 16 项，跨页同理
  assert.equal(moveGridIndex(5, "down", 6, 24), 11);
  assert.equal(moveGridIndex(20, "down", 6, 24), 20);
});

test("越界保持不动；没有选中项时从第 0 项开始；空列表返回 -1", () => {
  assert.equal(moveGridIndex(0, "left", 7, 35), 0);
  assert.equal(moveGridIndex(0, "up", 7, 35), 0);
  assert.equal(moveGridIndex(34, "right", 7, 35), 34);
  assert.equal(moveGridIndex(34, "down", 7, 35), 34);
  assert.equal(moveGridIndex(1, "down", 7, 5), 1);
  assert.equal(moveGridIndex(-1, "left", 7, 35), 0);
  assert.equal(moveGridIndex(-1, "down", 7, 35), 0);
  assert.equal(moveGridIndex(0, "right", 7, 0), -1);
});

test("部分填满的最后一页：向下没有对应项时保持原选中", () => {
  // 24 项、6 列：第 20 项（下标 20）下方同一列没有项（20+6=26 ≥ 24）
  assert.equal(moveGridIndex(20, "down", 6, 24), 20);
  // 第 17 项下方第 23 项存在
  assert.equal(moveGridIndex(17, "down", 6, 24), 23);
});
