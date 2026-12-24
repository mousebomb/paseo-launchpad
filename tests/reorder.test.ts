import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeProjectOrder,
  moveItem,
  resolveEdgeFlip,
  resolveInsertionIndex,
  resolveInsertionLine,
  sameOrder,
} from "../shared/reorder.ts";

test("mergeProjectOrder 保留已保存顺序、丢弃已删项目并追加新项目", () => {
  const native = ["a", "b", "c", "d"];
  const saved = ["c", "removed", "a", "c"];
  assert.deepEqual(mergeProjectOrder(native, saved), ["c", "a", "b", "d"]);
});

test("mergeProjectOrder 没有保存顺序时完全沿用原生顺序", () => {
  const native = ["a", "b", "c"];
  assert.deepEqual(mergeProjectOrder(native, []), ["a", "b", "c"]);
});

test("mergeProjectOrder 去重原生列表中的重复 key", () => {
  assert.deepEqual(mergeProjectOrder(["a", "b", "a"], ["b"]), ["b", "a"]);
});

test("sameOrder 判断两份顺序是否完全一致", () => {
  assert.equal(sameOrder(["a", "b"], ["a", "b"]), true);
  assert.equal(sameOrder(["a", "b"], ["b", "a"]), false);
  assert.equal(sameOrder(["a"], ["a", "b"]), false);
  assert.equal(sameOrder([], []), true);
});

test("moveItem 向后移动时元素落在目标下标", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
});

test("moveItem 向前移动时元素落在目标下标", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 1), ["a", "d", "b", "c"]);
});

test("moveItem 原地或越界来源时保持不变且不修改原数组", () => {
  const source = ["a", "b", "c"];
  assert.deepEqual(moveItem(source, 1, 1), source);
  assert.deepEqual(moveItem(source, -1, 2), source);
  assert.deepEqual(moveItem(source, 5, 0), source);
  assert.deepEqual(source, ["a", "b", "c"]);
});

test("moveItem 目标越界时钳制到末尾", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 99), ["b", "c", "a"]);
});

test("resolveInsertionIndex 按指针在图标左/右半边返回插入边界", () => {
  const geometry = {
    width: 700,
    height: 500,
    columns: 7,
    rows: 5,
    page: 0,
    pageSize: 35,
    count: 40,
  };
  // 第 2 行第 3 列（从 0 开始）：格子 x ∈ [200, 300]，项目下标 1 * 7 + 2 = 9
  assert.equal(resolveInsertionIndex(230, 150, geometry), 9);
  assert.equal(resolveInsertionIndex(280, 150, geometry), 10);
  // 第二页左上角左半边 -> 插入到下标 35 之前
  assert.equal(resolveInsertionIndex(10, 10, { ...geometry, page: 1 }), 35);
});

test("resolveInsertionIndex 末尾空白格与网格边缘按追加/最近边界处理", () => {
  const geometry = {
    width: 700,
    height: 500,
    columns: 7,
    rows: 5,
    page: 0,
    pageSize: 35,
    count: 40,
  };
  // 第一页满页，右下角在最后一个图标右半边 -> 插到下标 34 之后即 35
  assert.equal(resolveInsertionIndex(700, 500, geometry), 35);
  assert.equal(resolveInsertionIndex(-100, -100, geometry), 0);
  // 第二页只有 5 个项目，指针在右下角空白格 -> 追加到全部项目之后
  assert.equal(resolveInsertionIndex(699, 499, { ...geometry, page: 1 }), 40);
});

test("resolveInsertionIndex 无项目或无尺寸时返回 null", () => {
  const geometry = {
    width: 700,
    height: 500,
    columns: 7,
    rows: 5,
    page: 0,
    pageSize: 35,
    count: 0,
  };
  assert.equal(resolveInsertionIndex(100, 100, geometry), null);
  assert.equal(resolveInsertionIndex(100, 100, { ...geometry, count: 5, width: 0 }), null);
});

test("resolveInsertionLine 把插入边界换算成当前页竖线位置", () => {
  const geometry = {
    page: 0,
    pageSize: 35,
    columns: 7,
    rows: 5,
    count: 40,
    pageWidth: 700,
    cellWidth: 100,
    cellHeight: 100,
  };
  // 插入到下标 9 之前：第 2 行第 3 列左边框 x=200，top=1*100+6
  assert.deepEqual(resolveInsertionLine(9, geometry), { x: 200, top: 106, height: 88 });
  // 第一页末尾之后（边界 35）：画在最后一个项目（下标 34，第 7 列）右边框；
  // 线条中心夹在页面右边界内 1.5px
  assert.equal(resolveInsertionLine(35, geometry)?.x, 698.5);
  assert.equal(resolveInsertionLine(35, geometry)?.top, 406);
  // 第二页第一个边界：x 加一页宽度 700，并夹在页面左边界内 1.5px
  assert.equal(resolveInsertionLine(35, { ...geometry, page: 1 })?.x, 701.5);
});

test("resolveInsertionLine 无项目或无尺寸时返回 null", () => {
  const geometry = {
    page: 0,
    pageSize: 35,
    columns: 7,
    rows: 5,
    count: 0,
    pageWidth: 700,
    cellWidth: 100,
    cellHeight: 100,
  };
  assert.equal(resolveInsertionLine(0, geometry), null);
  assert.equal(resolveInsertionLine(0, { ...geometry, count: 5, cellWidth: 0 }), null);
});

test("resolveEdgeFlip 只有靠近左右边缘才返回翻页方向", () => {
  assert.equal(resolveEdgeFlip(10, 700), -1);
  assert.equal(resolveEdgeFlip(56, 700), -1);
  assert.equal(resolveEdgeFlip(57, 700), 0);
  assert.equal(resolveEdgeFlip(350, 700), 0);
  assert.equal(resolveEdgeFlip(644, 700), 1);
  assert.equal(resolveEdgeFlip(690, 700), 1);
});
