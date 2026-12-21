import assert from "node:assert/strict";
import test from "node:test";
import { createWheelPager } from "../shared/wheel-pager.ts";
import type { WheelDelta } from "../shared/wheel-pager.ts";

/** 构造一次像素模式的 wheel 事件 */
function px(deltaX: number, deltaY: number, extra: Partial<WheelDelta> = {}): WheelDelta {
  return { deltaX, deltaY, deltaMode: 0, ctrlKey: false, ...extra };
}

/** 带页码边界的最小环境：记录翻页调用并维护当前页 */
function harness(pageCount: number, startPage = 0, quietMs = 20) {
  let page = startPage;
  const calls: number[] = [];
  const machine = createWheelPager(
    {
      canPage: (direction) => {
        const next = page + direction;
        return next >= 0 && next < pageCount;
      },
      onPage: (direction) => {
        calls.push(direction);
        page += direction;
      },
    },
    { quietMs },
  );
  return { machine, calls, current: () => page };
}

test("鼠标滚轮：一格就翻页，同方向惯性尾巴不会连翻", () => {
  const h = harness(5);
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.calls, [1]);
  // 惯性/连续滚动：仍处于锁定，忽略
  for (let i = 0; i < 6; i++) h.machine.handle(px(0, 20));
  assert.deepEqual(h.calls, [1]);
  assert.equal(h.current(), 1);
  h.machine.dispose();
});

test("触控板小额累计到阈值才翻页，主导轴优先", () => {
  const h = harness(5);
  // 横向小额 10 × 2 = 20 < 28，不翻页
  h.machine.handle(px(10, 2));
  h.machine.handle(px(10, 2));
  assert.deepEqual(h.calls, []);
  // 第 3 次累计 30 ≥ 28 → 下一页
  h.machine.handle(px(10, 2));
  assert.deepEqual(h.calls, [1]);
  h.machine.dispose();
});

test("回归：左滑翻页后锁定期间立即右滑，能马上翻回上一页", () => {
  const h = harness(5, 2);
  // 左滑（deltaX 为正）→ 下一页
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.calls, [1]);
  assert.equal(h.current(), 3);

  // 不等惯性结束、立即右滑（deltaX 为负），累计反向达到阈值 → 立刻上一页
  h.machine.handle(px(-10, 0));
  h.machine.handle(px(-12, 0));
  assert.deepEqual(h.calls, [1]); // 还没到阈值
  h.machine.handle(px(-8, 0));
  assert.deepEqual(h.calls, [1, -1]);
  assert.equal(h.current(), 2);
  h.machine.dispose();
});

test("锁定期间夹杂同向惯性事件，不影响反向手势的累计", () => {
  const h = harness(5, 2);
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.calls, [1]);

  // 反向开始
  h.machine.handle(px(-20, 0));
  // 旧方向惯性尾巴插进来
  h.machine.handle(px(8, 0));
  // 继续反向
  h.machine.handle(px(-10, 0));
  assert.deepEqual(h.calls, [1, -1]);
  h.machine.dispose();
});

test("竖向滚轮向上翻上一页；横向/竖向主导轴切换", () => {
  const h = harness(5, 2);
  h.machine.handle(px(0, -100));
  assert.deepEqual(h.calls, [-1]);
  // 锁定解除后，纵向为主的事件走下一页
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      h.machine.handle(px(5, 40));
      assert.deepEqual(h.calls, [-1, 1]);
      h.machine.dispose();
      resolve();
    }, 35);
  });
});

test("已到边界不翻页也不锁定，可立即反向滚动", () => {
  // 只有 1 页：任何方向都无页可翻
  const single = harness(1, 0);
  single.machine.handle(px(0, 100));
  assert.deepEqual(single.calls, []);
  single.machine.handle(px(0, -100));
  assert.deepEqual(single.calls, []);
  single.machine.dispose();

  // 最后一页：继续往下滚不翻页；立刻向上滚能翻到上一页
  const last = harness(5, 4);
  last.machine.handle(px(0, 100));
  assert.deepEqual(last.calls, []);
  last.machine.handle(px(0, -100));
  assert.deepEqual(last.calls, [-1]);
  assert.equal(last.current(), 3);
  last.machine.dispose();
});

test("手势静默超过 quietMs 后解除锁定，下一次同向滑动可再次翻页", async () => {
  const h = harness(5, 0, 16);
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.calls, [1]);
  // 锁定期间同向事件被忽略
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.calls, [1]);

  // 等惯性和静默时间结束
  await new Promise((resolve) => setTimeout(resolve, 40));
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.calls, [1, 1]);
  assert.equal(h.current(), 2);
  h.machine.dispose();
});

test("捏合缩放（ctrlKey）被忽略；行/页模式的 delta 正确折算", () => {
  const h = harness(5);
  h.machine.handle(px(0, 100, { ctrlKey: true }));
  assert.deepEqual(h.calls, []);

  // 按行：2 行 × 16 = 32 ≥ 28
  h.machine.handle(px(0, 2, { deltaMode: 1 }));
  assert.deepEqual(h.calls, [1]);
  h.machine.dispose();

  const h2 = harness(5, 2);
  // 按页：1 页 → 翻上一页
  h2.machine.handle(px(0, -1, { deltaMode: 2 }));
  assert.deepEqual(h2.calls, [-1]);
  h2.machine.dispose();
});
