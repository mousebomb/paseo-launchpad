import assert from "node:assert/strict";
import test from "node:test";
import {
  SWIPE_COMMIT_DISTANCE,
  SWIPE_FLICK_MIN_DISTANCE,
  SWIPE_FLICK_VELOCITY,
  SWIPE_START_SLOP,
  canStartPageSwipe,
  resolveSwipeAxis,
  resolveSwipeDirection,
  swipeDragOffset,
} from "../shared/swipe.ts";
import { DRAG_PRESS_MOVE_TOLERANCE } from "../shared/reorder.ts";

/** 构造一次松手样本 */
function sample(dx: number, dy: number, vx = 0, vy = 0) {
  return { dx, dy, vx, vy };
}

test("主轴判定：横向或竖向明显主导才成立，死区内与斜向不抢占", () => {
  assert.equal(resolveSwipeAxis(0, 0), null);
  assert.equal(resolveSwipeAxis(7, 0), null);
  assert.equal(resolveSwipeAxis(8, 0), "horizontal");
  assert.equal(resolveSwipeAxis(-10, 2), "horizontal");
  assert.equal(resolveSwipeAxis(2, -12), "vertical");
  // 斜向 45° 两轴接近，暂不判定主轴
  assert.equal(resolveSwipeAxis(10, 9), null);
});

test("横向：位移达到提交距离才翻页，方向为左滑下一页、右滑上一页", () => {
  const all = () => true;
  assert.equal(resolveSwipeDirection("horizontal", sample(-30, 0), all), 0);
  assert.equal(resolveSwipeDirection("horizontal", sample(-SWIPE_COMMIT_DISTANCE, 0), all), 1);
  assert.equal(resolveSwipeDirection("horizontal", sample(SWIPE_COMMIT_DISTANCE, 0), all), -1);
});

test("竖向：向上滑下一页、向下滑上一页", () => {
  const all = () => true;
  assert.equal(resolveSwipeDirection("vertical", sample(0, -SWIPE_COMMIT_DISTANCE), all), 1);
  assert.equal(resolveSwipeDirection("vertical", sample(0, SWIPE_COMMIT_DISTANCE), all), -1);
});

test("快速轻扫：位移不大但达到最小位移且速度够快也翻页", () => {
  const all = () => true;
  assert.equal(
    resolveSwipeDirection("horizontal", sample(-SWIPE_FLICK_MIN_DISTANCE, 0, -SWIPE_FLICK_VELOCITY), all),
    1,
  );
  // 极短位移即使速度很高也不算，避免抖动误翻
  assert.equal(
    resolveSwipeDirection("horizontal", sample(-SWIPE_FLICK_MIN_DISTANCE + 1, 0, -2), all),
    0,
  );
  // 速度不够、位移也不够：回弹
  assert.equal(resolveSwipeDirection("horizontal", sample(-40, 0, -0.1), all), 0);
});

test("方向取实际位移符号：松手前回拉时按净位移判断", () => {
  const all = () => true;
  // 净位移向左（-60），即使瞬时速度为向右，也按下一页
  assert.equal(resolveSwipeDirection("horizontal", sample(-60, 0, 0.8), all), 1);
});

test("首尾页 / 单页方向不可翻时返回 0（界面回弹）", () => {
  const onlyNext = (direction: number) => direction === 1;
  assert.equal(resolveSwipeDirection("horizontal", sample(-80, 0), onlyNext), 1);
  assert.equal(resolveSwipeDirection("horizontal", sample(80, 0), onlyNext), 0);
  assert.equal(resolveSwipeDirection("vertical", sample(0, 80), () => false), 0);
});

test("横向拖拽位移与滚轮约定一致：手指左滑得到正 offset（朝下一页）", () => {
  assert.equal(swipeDragOffset(-30), 30);
  assert.equal(swipeDragOffset(30), -30);
});

test("Web 端只允许触摸指针触发翻页，鼠标与触控笔拖动不翻页", () => {
  assert.equal(canStartPageSwipe("touch", "web"), true);
  assert.equal(canStartPageSwipe("mouse", "web"), false);
  assert.equal(canStartPageSwipe("pen", "web"), false);
  assert.equal(canStartPageSwipe(undefined, "web"), false);
  // 原生端始终由触摸驱动，不做指针类型限制
  assert.equal(canStartPageSwipe("mouse", "ios"), true);
  assert.equal(canStartPageSwipe("mouse", "android"), true);
});

test("长按拖拽位移容差不超过翻页起始死区，触屏滑动能先被翻页手势接管", () => {
  assert.equal(DRAG_PRESS_MOVE_TOLERANCE <= SWIPE_START_SLOP, true);
});
