import assert from "node:assert/strict";
import test from "node:test";
import {
  computeMenuPlacement,
  isPrimaryContextSafePress,
  parseProjectCellId,
  pickFileManagerTarget,
  projectCellId,
  resolveProjectMenuActions,
} from "../shared/context-menu.ts";

test("只有桌面端且项目属于本地主机时才显示文件管理器动作，其余项目仍有菜单", () => {
  // Electron + 本地主机：打开类两项都显示
  assert.deepEqual(
    resolveProjectMenuActions({
      hasDesktopHost: true,
      localServerId: "host-a",
      hostId: "host-a",
      orderIndex: 0,
      orderCount: 1,
    }),
    ["openNewWorkspace", "openInFileManager"],
  );
  // Web / 移动端没有桌面桥接：仍有新建工作区，但不显示文件管理器
  assert.deepEqual(
    resolveProjectMenuActions({
      hasDesktopHost: false,
      localServerId: "host-a",
      hostId: "host-a",
      orderIndex: 1,
      orderCount: 3,
    }),
    ["openNewWorkspace", "moveToFront", "moveToEnd"],
  );
  // 远端主机项目：不显示文件管理器，但可新建工作区与排序
  assert.deepEqual(
    resolveProjectMenuActions({
      hasDesktopHost: true,
      localServerId: "host-a",
      hostId: "host-b",
      orderIndex: 1,
      orderCount: 3,
    }),
    ["openNewWorkspace", "moveToFront", "moveToEnd"],
  );
  // 本地 daemon 信息还没读到：先隐藏文件管理器，其余动作保留
  assert.deepEqual(
    resolveProjectMenuActions({
      hasDesktopHost: true,
      localServerId: null,
      hostId: "host-a",
      orderIndex: 1,
      orderCount: 3,
    }),
    ["openNewWorkspace", "moveToFront", "moveToEnd"],
  );
});

test("排序动作按项目位置动态显示：最前隐藏移到最前，最末隐藏移到最末", () => {
  const base = { hasDesktopHost: true, localServerId: "host-a", hostId: "host-a" };
  // 中间项：两项排序动作都有
  assert.deepEqual(
    resolveProjectMenuActions({ ...base, orderIndex: 1, orderCount: 3 }),
    ["openNewWorkspace", "openInFileManager", "moveToFront", "moveToEnd"],
  );
  // 最前项：不显示「移动到最前」
  assert.deepEqual(
    resolveProjectMenuActions({ ...base, orderIndex: 0, orderCount: 3 }),
    ["openNewWorkspace", "openInFileManager", "moveToEnd"],
  );
  // 最末项：不显示「移动到最末」
  assert.deepEqual(
    resolveProjectMenuActions({ ...base, orderIndex: 2, orderCount: 3 }),
    ["openNewWorkspace", "openInFileManager", "moveToFront"],
  );
  // 单个项目：两项排序动作都不显示
  assert.deepEqual(
    resolveProjectMenuActions({ ...base, orderIndex: 0, orderCount: 1 }),
    ["openNewWorkspace", "openInFileManager"],
  );
  // 搜索态（orderIndex = -1）或不在顺序中：不显示排序动作
  assert.deepEqual(
    resolveProjectMenuActions({ ...base, orderIndex: -1, orderCount: 3 }),
    ["openNewWorkspace", "openInFileManager"],
  );
});

test("挑选本地文件管理器 target，忽略编辑器 target", () => {
  const targets = [
    { id: "vscode", kind: "editor" },
    { id: "finder", kind: "file-manager" },
    { id: "explorer", kind: "file-manager" },
  ];
  assert.equal(pickFileManagerTarget(targets)?.id, "finder");
  assert.equal(pickFileManagerTarget([{ id: "vscode", kind: "editor" }]), null);
  assert.equal(pickFileManagerTarget([]), null);
});

test("项目格子 DOM id 与项目 key 可互相解析，非格子 id 返回 null", () => {
  const id = projectCellId("host-a:project-1");
  assert.equal(id, "launchpad-project-host-a:project-1");
  assert.equal(parseProjectCellId(id), "host-a:project-1");
  // 其他元素的 id、空 id、只有前缀的 id 都不算项目格子
  assert.equal(parseProjectCellId(null), null);
  assert.equal(parseProjectCellId(""), null);
  assert.equal(parseProjectCellId("launchpad-project-"), null);
  assert.equal(parseProjectCellId("other-host-a:project-1"), null);
});

test("右键菜单默认出现在指针右下方", () => {
  const placement = computeMenuPlacement({
    pointerX: 100,
    pointerY: 120,
    menuWidth: 220,
    menuHeight: 80,
    containerWidth: 1000,
    containerHeight: 700,
  });
  assert.deepEqual(placement, { left: 102, top: 122 });
});

test("右侧或下方放不下时翻到指针左上方", () => {
  const placement = computeMenuPlacement({
    pointerX: 950,
    pointerY: 680,
    menuWidth: 220,
    menuHeight: 80,
    containerWidth: 1000,
    containerHeight: 700,
  });
  // 翻到左侧：950 - 2 - 220 = 728；翻到上方：680 - 2 - 80 = 598
  assert.deepEqual(placement, { left: 728, top: 598 });
});

test("翻边后仍越界时夹在容器边距内", () => {
  // 指针极靠近左上角：翻边前不会越界，但向左/向上翻后可能小于边距
  const nearRightEdge = computeMenuPlacement({
    pointerX: 890,
    pointerY: 10,
    menuWidth: 220,
    menuHeight: 80,
    containerWidth: 1000,
    containerHeight: 700,
    margin: 8,
    gap: 2,
  });
  // 890 + 2 + 220 = 1112 > 992，翻到左侧 890 - 2 - 220 = 668
  assert.deepEqual(nearRightEdge, { left: 668, top: 12 });

  const nearTopLeft = computeMenuPlacement({
    pointerX: 0,
    pointerY: 0,
    menuWidth: 220,
    menuHeight: 80,
    containerWidth: 1000,
    containerHeight: 700,
  });
  assert.deepEqual(nearTopLeft, { left: 8, top: 8 });
});

test("主键按压判定排除右键与 macOS Ctrl+点击（上下文菜单），触摸始终有效", () => {
  // 鼠标主键、触控笔主键：普通按压
  assert.equal(isPrimaryContextSafePress({ pointerType: "mouse", button: 0, ctrlKey: false }), true);
  assert.equal(isPrimaryContextSafePress({ pointerType: "pen", button: 0, ctrlKey: false }), true);
  // 右键 / 中键：交给上下文菜单或忽略
  assert.equal(isPrimaryContextSafePress({ pointerType: "mouse", button: 2, ctrlKey: false }), false);
  assert.equal(isPrimaryContextSafePress({ pointerType: "mouse", button: 1, ctrlKey: false }), false);
  // macOS Ctrl+点击（button 仍为 0）：等效右键菜单，不能当作普通点击
  assert.equal(isPrimaryContextSafePress({ pointerType: "mouse", button: 0, ctrlKey: true }), false);
  // 触摸没有 button/ctrl 语义，始终是普通按压
  assert.equal(isPrimaryContextSafePress({ pointerType: "touch", button: 0, ctrlKey: true }), true);
});

test("容器比菜单还小时贴住边距不出现负坐标", () => {
  const placement = computeMenuPlacement({
    pointerX: 50,
    pointerY: 50,
    menuWidth: 220,
    menuHeight: 80,
    containerWidth: 180,
    containerHeight: 60,
    margin: 8,
  });
  assert.deepEqual(placement, { left: 8, top: 8 });
});
