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
  options: WheelPagerOptions & { pageCount?: number; startPage?: number; stepMs?: number } = {},
) {
  const { pageCount = 5, startPage = 0, stepMs = 16, ...pagerOptions } = options;
  let page = startPage;
  // 可推进的测试时钟：每次取时间前进 stepMs，用于构造快/慢手势
  let time = 0;
  const now = () => {
    time += stepMs;
    return time;
  };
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
    { quietMs: 20, now, ...pagerOptions },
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

test("回归：慢速左滑拖动中立即右滑，位移跟手回退并提交上一页", async () => {
  // 每 100ms 移动 20px（0.2px/ms）属于慢速拖动，不会触发快速甩动提前提交
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16, stepMs: 100 });
  h.machine.handle(px(20, 0));
  h.machine.handle(px(20, 0));
  h.machine.handle(px(20, 0));
  assert.deepEqual(h.drags, [20, 40, 60]);
  assert.deepEqual(h.dragEnds, []); // 慢速拖动还没松手，不提交

  // 立即右滑（deltaX 为负），位移从 60 回退到 -70 并提交上一页
  h.machine.handle(px(-130, 0));
  assert.deepEqual(h.drags, [20, 40, 60, -70]);
  assert.deepEqual(h.dragEnds, [{ direction: -1, offset: -70 }]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: -1, offset: -70 }]); // 静默结束不重复回调
  assert.equal(h.current(), 1);
  h.machine.dispose();
});

test("快速甩动：位移过阈值就立刻提交翻页，不等松手和惯性结束", async () => {
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16, stepMs: 16 });
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.dragEnds, []); // 30px < 48px 阈值
  h.machine.handle(px(30, 0));
  // 第二次事件后立刻提交（此刻手指可能还贴着触控板、惯性也还没开始）
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 60 }]);
  assert.equal(h.current(), 1);

  // 之后的同向惯性尾巴被忽略：不继续拖动，也不重复提交
  h.machine.handle(px(20, 0));
  h.machine.handle(px(10, 0));
  h.machine.handle(px(5, 0));
  assert.deepEqual(h.drags, [30, 60]);
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 60 }]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 60 }]);
  assert.equal(h.current(), 1);
  h.machine.dispose();
});

test("慢速拖动不提前提交：速度低于甩动阈值时松手才判定提交", async () => {
  // 每 100ms 移动 20px（0.2px/ms）低于 0.35px/ms 甩动阈值
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16, stepMs: 100 });
  h.machine.handle(px(20, 0));
  h.machine.handle(px(20, 0));
  h.machine.handle(px(20, 0));
  h.machine.handle(px(20, 0));
  assert.deepEqual(h.drags, [20, 40, 60, 80]);
  assert.deepEqual(h.dragEnds, []); // 拖动距离已超过 48px，但速度不够快，仍在跟手

  await wait(40); // 静默视为松手
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 80 }]);
  assert.equal(h.current(), 1);
  h.machine.dispose();
});

test("提前提交后，惯性尾巴里的反向滑动可立即开始新拖动并翻回", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16, stepMs: 16 });
  h.machine.handle(px(30, 0));
  h.machine.handle(px(30, 0));
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 60 }]);
  assert.equal(h.current(), 3);

  // 同向惯性尾巴忽略
  h.machine.handle(px(15, 0));
  assert.deepEqual(h.drags, [30, 60]);

  // 反向滑动累计到 8px 切为新拖动（以新页为基准），继续滑动后快速甩动翻回
  h.machine.handle(px(-30, 0));
  assert.deepEqual(h.drags, [30, 60, -30]);
  h.machine.handle(px(-30, 0));
  assert.deepEqual(h.dragEnds, [
    { direction: 1, offset: 60 },
    { direction: -1, offset: -60 },
  ]);
  assert.equal(h.current(), 2);
  await wait(40);
  assert.equal(h.dragEnds.length, 2); // 不重复回调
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

test("横向手势已确定后，竖向抖动事件里的横向分量仍然累计", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  h.machine.handle(px(30, 0)); // 累计判定为横向手势
  assert.deepEqual(h.drags, [30]);
  h.machine.handle(px(4, 25)); // 竖向分量更大，但 deltaX=4 仍计入拖拽
  assert.deepEqual(h.drags, [30, 34]);
  h.machine.handle(px(10, 0));
  assert.deepEqual(h.drags, [30, 34, 44]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 44 }]);
  h.machine.dispose();
});

test("竖向翻页后立刻横向滑动：达到 8px 即切换为横向拖拽，不吞掉整段手势", async () => {
  const h = harness({ pageCount: 5, startPage: 0, quietMs: 16 });
  h.machine.handle(px(0, 100)); // 竖向翻页并锁定
  assert.deepEqual(h.pages, [1]);

  h.machine.handle(px(4, 0)); // 横向输入累计 4px，未到切换阈值
  assert.deepEqual(h.drags, []);
  h.machine.handle(px(4, 0)); // 累计 8px → 切换为横向拖拽
  assert.deepEqual(h.drags, [8]);
  h.machine.handle(px(0, 10)); // 原方向的竖向惯性（无横向位移）不影响拖拽
  assert.deepEqual(h.drags, [8]);
  h.machine.handle(px(30, 0)); // 继续横向跟手
  h.machine.handle(px(20, 0));
  assert.deepEqual(h.drags, [8, 38, 58]);

  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 1, offset: 58 }]);
  assert.equal(h.current(), 2);
  h.machine.dispose();
});

test("横向手势已确定后无条件累计 deltaX，夹带竖向抖动也不丢位移", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  h.machine.handle(px(20, 0)); // 判定为横向
  assert.deepEqual(h.drags, [20]);
  // 竖向分量占优的事件：deltaX 仍要累计，不能整事件丢弃
  h.machine.handle(px(5, 12));
  assert.deepEqual(h.drags, [20, 25]);
  h.machine.handle(px(10, 0));
  assert.deepEqual(h.drags, [20, 25, 35]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 35 }]);
  h.machine.dispose();
});

test("主轴按累计量判定并带死区：首个竖向噪声事件不会把横滑判成竖向", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  h.machine.handle(px(0, 2)); // 总和 2px < 6px 死区，先不判定
  assert.deepEqual(h.drags, []);
  assert.deepEqual(h.pages, []);
  h.machine.handle(px(10, 1)); // 累计横向 10、竖向 3 → 判为横向，且带上判定前的位移
  assert.deepEqual(h.drags, [10]);
  await wait(40);
  assert.deepEqual(h.dragEnds, [{ direction: 0, offset: 10 }]);
  h.machine.dispose();
});

test("斜向抖动（两轴接近）继续累计，主导轴明显后再判定", async () => {
  const h = harness({ pageCount: 5, startPage: 2, quietMs: 16 });
  h.machine.handle(px(4, 4)); // 总和 8px 已过死区，但两轴一样大 → 继续观察
  assert.deepEqual(h.drags, []);
  h.machine.handle(px(6, 0)); // 累计横向 10、竖向 4 → 判为横向
  assert.deepEqual(h.drags, [10]);
  h.machine.dispose();
});

test("主轴判为竖向时保留判定前的累计位移，且竖向累计不会丢失", () => {
  const h = harness({ pageCount: 5, startPage: 0 });
  h.machine.handle(px(1, 3)); // 总和 4px < 6px 死区，未判定
  assert.deepEqual(h.pages, []);
  h.machine.handle(px(0, 27)); // 竖向累计 30px ≥ 28px → 翻到下一页
  assert.deepEqual(h.pages, [1]);
  h.machine.dispose();
});
