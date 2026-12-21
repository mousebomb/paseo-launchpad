import assert from "node:assert/strict";
import test from "node:test";
import { createWheelPager } from "../shared/wheel-pager.ts";
import type { WheelDelta, WheelPagerOptions } from "../shared/wheel-pager.ts";

/** 构造一次像素模式的 wheel 事件 */
function px(deltaX: number, deltaY: number, extra: Partial<WheelDelta> = {}): WheelDelta {
  return { deltaX, deltaY, deltaMode: 0, ctrlKey: false, ...extra };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 最小模拟环境：记录竖向翻页、横向实时位移与松手结果。
 * 横向松手时若有提交方向，像真实界面一样更新当前页。
 */
function harness(
  options: WheelPagerOptions & { pageCount?: number; startPage?: number } = {},
) {
  const { pageCount = 5, startPage = 0, ...pagerOptions } = options;
  let page = startPage;
  const pages: number[] = [];
  const drags: number[] = [];
  const dragEnds: Array<{ direction: number; offset: number }> = [];
  const machine = createWheelPager(
    {
      canPage: (direction) => {
        const next = page + direction;
        return next >= 0 && next < pageCount;
      },
      onPage: (direction) => {
        pages.push(direction);
        page += direction;
      },
      onDrag: (offset) => drags.push(offset),
      onDragEnd: (direction, offset) => {
        dragEnds.push({ direction, offset });
        if (direction !== 0) page += direction;
      },
    },
    { quietMs: 20, ...pagerOptions },
  );
  return { machine, pages, drags, dragEnds, current: () => page };
}

test("竖向滚轮：一格就翻页，同方向惯性尾巴不会连翻", () => {
  const h = harness({ pageCount: 5 });
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.pages, [1]);
  // 惯性/连续滚动：仍处于锁定，忽略
  for (let i = 0; i < 6; i++) h.machine.handle(px(0, 20));
  assert.deepEqual(h.pages, [1]);
  assert.equal(h.current(), 1);
  assert.deepEqual(h.drags, []);
  assert.deepEqual(h.dragEnds, []);
  h.machine.dispose();
});

test("竖向锁定期间反向滚动立即翻回上一页，并继续按竖向离散翻页", () => {
  const h = harness({ pageCount: 5, startPage: 2 });
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.pages, [1]);
  assert.equal(h.current(), 3);

  h.machine.handle(px(0, -10));
  h.machine.handle(px(0, -10));
  assert.deepEqual(h.pages, [1]); // 还没到阈值
  h.machine.handle(px(0, -10));
  assert.deepEqual(h.pages, [1, -1]);
  assert.equal(h.current(), 2);
  h.machine.dispose();
});

test("竖向滚动到边界不翻页也不锁定，可立即反向滚动", () => {
  const single = harness({ pageCount: 1, startPage: 0 });
  single.machine.handle(px(0, 100));
  assert.deepEqual(single.pages, []);
  single.machine.handle(px(0, -100));
  assert.deepEqual(single.pages, []);
  single.machine.dispose();

  const last = harness({ pageCount: 5, startPage: 4 });
  last.machine.handle(px(0, 100));
  assert.deepEqual(last.pages, []);
  last.machine.handle(px(0, -100));
  assert.deepEqual(last.pages, [-1]);
  assert.equal(last.current(), 3);
  last.machine.dispose();
});

test("竖向手势静默超过 quietMs 后解除锁定，下一次同向滚动可再翻一页", async () => {
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16 });
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.pages, [1]);
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.pages, [1]); // 锁定期间忽略

  await wait(40);
  h.machine.handle(px(0, 100));
  assert.deepEqual(h.pages, [1, 1]);
  assert.equal(h.current(), 2);
  h.machine.dispose();
});

test("竖向：捏合缩放被忽略；行/页模式 delta 正确折算", () => {
  const h = harness({ pageCount: 5 });
  h.machine.handle(px(0, 100, { ctrlKey: true }));
  assert.deepEqual(h.pages, []);

  // 按行：2 行 × 16 = 32 ≥ 28
  h.machine.handle(px(0, 2, { deltaMode: 1 }));
  assert.deepEqual(h.pages, [1]);
  h.machine.dispose();

  const h2 = harness({ pageCount: 5, startPage: 2 });
  // 按页：1 页 → 上一页
  h2.machine.handle(px(0, -1, { deltaMode: 2 }));
  assert.deepEqual(h2.pages, [-1]);
  h2.machine.dispose();
});

test("横向拖拽：实时输出累计位移，未达提交阈值松手回弹", async () => {
  const h = harness({ pageCount: 5, startPage: 1, quietMs: 16 });
  h.machine.handle(px(10, 0));
  h.machine.handle(px(15, 0));
  assert.deepEqual(h.drags, [10, 25]);
  assert.deepEqual(h.pages, []);
  assert.deepEqual(h.dragEnds, []);

  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 25 }]);
  assert.equal(h.current(), 1); // 回弹，页码不变
  h.machine.dispose();
});

test("横向拖拽超过阈值（48px）松手提交翻页", async () => {
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16 });
  h.machine.handle(px(30, 0));
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.drags, [30, 60]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 60 }]);
  assert.equal(h.current(), 1);
  assert.deepEqual(h.pages, []); // 横向走拖拽提交，不走竖向 onPage
  h.machine.dispose();
});

test("回归：左滑拖动后立即右滑，位移跟手回退并提交上一页", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  // 左滑（deltaX 为正 → 朝向下一页）累计 60px
  h.machine.handle(px(60, 0));
  assert.deepEqual(h.drags, [60]);
  // 立即右滑（deltaX 为负），位移先回到 0 再到 -70，而不是被锁定丢弃
  h.machine.handle(px(-130, 0));
  assert.deepEqual(h.drags, [60, -70]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: -1, offset: -70 }]);
  assert.equal(h.current(), 1);
  h.machine.dispose();
});

test("横向拖到首/尾页边界：松手按回弹处理（不提交越界翻页）", async () => {
  const h = harness({ pageCount: 5, startPage: 4, quietMs: 16 });
  h.machine.handle(px(100, 0)); // 末页继续往左拉
  assert.deepEqual(h.drags, [100]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 100 }]);
  assert.equal(h.current(), 4);
  h.machine.dispose();
});

test("手势模式按首次主导轴确定：横向手势中的竖向抖动不改变拖拽位移", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  h.machine.handle(px(30, 0)); // 横向手势开始
  h.machine.handle(px(4, 25)); // 竖向主导的抖动：忽略
  assert.deepEqual(h.drags, [30]);
  h.machine.handle(px(10, 0)); // 横向位移继续累计
  assert.deepEqual(h.drags, [30, 40]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 40 }]);
  h.machine.dispose();
});

test("竖向翻页后的横向事件被忽略；静默后新的横向手势恢复跟手", async () => {
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16 });
  h.machine.handle(px(0, 100)); // 竖向翻页并锁定
  h.machine.handle(px(100, 0)); // 锁定期间横向事件忽略
  assert.deepEqual(h.drags, []);
  assert.deepEqual(h.pages, [1]);

  await wait(40);
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.drags, [30]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 30 }]);
  h.machine.dispose();
});
