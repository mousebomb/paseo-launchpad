import type { PluginProjectSnapshot, PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps, ProjectRef } from "@getpaseo/plugin/client";
import {
  useActionHandler,
  useActionScope,
  useHosts,
  usePaseo,
  useProject,
  useProjects,
  useRpc,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import { translations } from "./i18n";
import { Icon, ProjectIcon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Animated, Easing, PanResponder, Platform, Pressable, Text, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { computeMenuPlacement, projectCellId, resolveProjectMenuActions } from "../shared/context-menu";
import type { ProjectMenuAction } from "../shared/context-menu";
import { orderSettings, orderSettingsRpc } from "../shared/settings";
import type { OrderSettings } from "../shared/settings";
import {
  DRAG_EDGE_FLIP_DELAY_MS,
  DRAG_LONG_PRESS_MS,
  DRAG_PRESS_MOVE_TOLERANCE,
  DRAG_START_DISTANCE,
  mergeProjectOrder,
  moveItem,
  resolveEdgeFlip,
  resolveInsertionIndex,
  resolveInsertionLine,
  sameOrder,
} from "../shared/reorder";
import type { InsertionLinePosition } from "../shared/reorder";
import {
  getDesktopHost,
  openProjectInFileManager,
  readLocalServerId,
} from "./desktop";
import {
  LAYOUT_TIERS,
  MOBILE_TIER,
  chunkPages,
  clampPage,
  resolveLayoutTier,
} from "../shared/grid";
import { compareProjectsForQuery, scoreProject } from "../shared/fuzzy";
import type { LayoutTier } from "../shared/grid";
import { projectIconRadius } from "../shared/icon";
import type { WheelPagerCallbacks } from "../shared/wheel-pager";
import { computeDragTranslateX, computeOverlayShift } from "../shared/slide";
import {
  canStartPageSwipe,
  resolveSwipeAxis,
  resolveSwipeDirection,
  swipeDragOffset,
} from "../shared/swipe";
import type { SwipeAxis } from "../shared/swipe";
import { moveGridIndex } from "../shared/navigation";
import type { GridDirection } from "../shared/navigation";
import {
  attachEscapeKey,
  attachNativeDragBlocker,
  attachNavigationKeys,
  attachPointerTypeTracker,
  attachProjectContextMenu,
  attachTypeToSearch,
  attachWheelPager,
  getClientRect,
  getLastPointerType,
  getTextContentWidth,
  isPrimaryPointerButton,
  isTextTruncated,
  measureWindowRect,
} from "./web";
import type { ClientRect } from "./web";

/** 翻页滑动动画时长（ms） */
const PAGE_SLIDE_MS = 280;
/** 松手回弹动画时长（ms） */
const SNAP_BACK_MS = 200;
/** 拖拽浮层被「拎起」的放大动画时长（ms） */
const GHOST_LIFT_MS = 130;
/** 松手后浮层落回目标格的动画时长（ms） */
const GHOST_LAND_MS = 160;
/** 插入指示线出现/移动/消失动画时长（ms） */
const LINE_SHOW_MS = 120;
const LINE_MOVE_MS = 140;
const LINE_HIDE_MS = 90;
/** 松手后其他图标顺移到新槽位的动画时长（ms） */
const CELL_SHIFT_MS = 180;
/** 拖拽模式下其他图标左右摇摆的角度（度）与半周期时长（ms） */
const SHAKE_ANGLE_DEG = 1.4;
const SHAKE_SWING_MS = 55;
/** 悬停完整标题胶囊的水平内边距与边框宽度（px） */
const OVERLAY_PILL_PADDING_H = 8;
const OVERLAY_PILL_BORDER = 1;
/** 文本宽度之外的胶囊额外宽度：左右内边距 + 左右边框 + 2px 取整余量 */
const OVERLAY_PILL_CHROME = OVERLAY_PILL_PADDING_H * 2 + OVERLAY_PILL_BORDER * 2 + 2;

/** 右键菜单尺寸与边距（px）：固定宽度与行高，用于打开前估算位置 */
const MENU_WIDTH = 220;
const MENU_ITEM_HEIGHT = 36;
const MENU_PADDING_V = 4;
const MENU_GAP = 2;
const MENU_MARGIN = 8;

/** 鼠标悬停时在底部显示的当前项目信息 */
interface HoveredProject {
  displayName: string;
  rootPath: string;
}

/** 单元格样式：每个格子等宽等高铺满网格，空位也保留占位以保证位置稳定 */
function buildStyles(theme: PluginTheme, compact: boolean, tier: LayoutTier) {
  const baseFont = theme.fontSize?.base ?? 14;
  // 小屏档位（compact / mobile）更紧凑：图标框、间距、字号一起收一点
  const dense = tier.iconSize <= 52;
  const nameFont = dense ? Math.max(baseFont - 1, 11) : baseFont;
  const nameLine = nameFont + 6;
  const iconBox = tier.iconSize + 8;
  return {
    screen: {
      flex: 1,
      backgroundColor: theme.colors.surface0,
      paddingHorizontal: compact ? 12 : dense ? 16 : 24,
      paddingTop: compact ? 12 : dense ? 12 : 20,
      paddingBottom: compact ? 8 : dense ? 10 : 16,
    },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 12,
      marginBottom: dense ? 8 : 14,
    },
    searchBox: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 8,
      height: compact ? 38 : 40,
      flex: 1,
      maxWidth: compact ? undefined : 420,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      backgroundColor: theme.colors.surface1,
    },
    searchInput: {
      flex: 1,
      height: "100%" as const,
      fontSize: baseFont,
      paddingVertical: 0,
      // 输入文字与主题前景色保持一致（placeholder 另由 placeholderTextColor 指定）
      color: theme.colors.foreground,
    },
    count: {
      color: theme.colors.foregroundMuted,
      fontSize: baseFont - 1,
      flexShrink: 0,
    },
    grid: {
      flex: 1,
      // 横向拖拽/滑动时裁掉溢出到相邻区域的页面
      overflow: "hidden" as const,
      // 拖拽图标时避免选中网格里的项目名称文字
      userSelect: "none" as const,
    },
    strip: {
      height: "100%" as const,
    },
    // 项目格子按槽位绝对定位在页面条上，便于顺移动画
    cellWrapper: {
      position: "absolute" as const,
    },
    // 完整标题浮层可能伸出本格覆盖相邻格子：必须抬升整个绝对定位外层，
    // 否则后面的格子会因为 DOM/绘制顺序盖住浮层（格子带 transform 会各自形成层叠上下文）
    cellWrapperRaised: {
      zIndex: 25,
    },
    cell: {
      flex: 1,
      minWidth: 0,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      paddingHorizontal: 2,
      paddingVertical: 4,
      borderRadius: dense ? 12 : 16,
      gap: dense ? 6 : 8,
    },
    cellActive: {
      backgroundColor: theme.colors.surface1,
    },
    // 正在被拖拽的源格子：变淡作为占位
    cellDragging: {
      opacity: 0.3,
    },
    // 落位动画期间隐藏目标格，由落下的浮层接替显示
    cellLandingHidden: {
      opacity: 0,
    },
    // 共享的拖拽插入指示线：整条页面条里只渲染一条，位置切换时平滑滑动
    insertIndicator: {
      position: "absolute" as const,
      left: 0,
      top: 0,
      width: 3,
      // 让竖线中心对齐边界坐标
      marginLeft: -1.5,
      borderRadius: 2,
      backgroundColor: theme.colors.accent,
      zIndex: 40,
    },
    // 标题截断时把整个格子抬到上层，完整标题不会被相邻图标/下一行遮住
    cellRaised: {
      zIndex: 20,
    },
    iconBox: {
      width: iconBox,
      height: iconBox,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    // 图标裁切容器：与 Paseo 官方一致，圆角取图标边长的 25%；
    // Web 端再加一层 clip-path，避免带动画的浮层里 overflow 圆角裁切失效露出方形底
    iconClip: {
      width: tier.iconSize,
      height: tier.iconSize,
      borderRadius: projectIconRadius(tier.iconSize),
      overflow: "hidden" as const,
      ...(Platform.OS === "web"
        ? ({
            clipPath: `inset(0 round ${projectIconRadius(tier.iconSize)}px)`,
          } as object)
        : null),
    },
    name: {
      alignSelf: "stretch" as const,
      textAlign: "center" as const,
      color: theme.colors.foreground,
      fontSize: nameFont,
      fontWeight: "500" as const,
      lineHeight: nameLine,
    },
    // 标题区域：正常文字占位，完整标题浮层绝对定位在同一位置并居中于自己的图标
    nameWrap: {
      alignSelf: "stretch" as const,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    nameOverlayWrap: {
      position: "absolute" as const,
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      zIndex: 20,
    },
    nameOverlayPill: {
      flexShrink: 0,
      paddingHorizontal: OVERLAY_PILL_PADDING_H,
      paddingVertical: 1,
      borderRadius: 8,
      borderWidth: OVERLAY_PILL_BORDER,
      backgroundColor: theme.colors.surface1,
      borderColor: theme.colors.border,
    },
    hostLabel: {
      alignSelf: "stretch" as const,
      textAlign: "center" as const,
      color: theme.colors.foregroundMuted,
      fontSize: Math.max(nameFont - 2, 10),
      lineHeight: Math.max(nameFont, 12),
    },
    empty: {
      flex: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      gap: 8,
      paddingHorizontal: 24,
    },
    emptyTitle: {
      color: theme.colors.foreground,
      fontSize: baseFont + 4,
      fontWeight: "600" as const,
    },
    emptyHint: {
      color: theme.colors.foregroundMuted,
      fontSize: baseFont,
      textAlign: "center" as const,
    },
    footer: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: dense ? 8 : 16,
      paddingTop: dense ? 8 : 10,
      borderTopWidth: 1,
      borderTopColor: theme.colors.border,
    },
    hint: {
      flex: 1,
      color: theme.colors.foregroundMuted,
      fontSize: baseFont - 1,
    },
    pager: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: dense ? 6 : 10,
    },
    pageButton: {
      width: 32,
      height: 32,
      borderRadius: 8,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: theme.colors.surface1,
    },
    pageButtonDisabled: {
      opacity: 0.35,
    },
    dots: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 4,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.colors.border,
    },
    dotActive: {
      backgroundColor: theme.colors.accent,
    },
    pageLabel: {
      color: theme.colors.foregroundMuted,
      fontSize: baseFont - 1,
      textAlign: "center" as const,
      minWidth: compact ? 0 : 84,
    },
    // 拖拽浮层：跟手的图标与标题胶囊，覆盖在网格和页脚之上
    dragGhost: {
      position: "absolute" as const,
      left: 0,
      top: 0,
      zIndex: 120,
    },
    dragGhostBody: {
      alignItems: "center" as const,
      gap: 6,
    },
    // 浮层图标：阴影挂在同尺寸圆角容器上，阴影轮廓跟随图标圆角而不是方形
    dragGhostIcon: {
      width: tier.iconSize,
      height: tier.iconSize,
      borderRadius: projectIconRadius(tier.iconSize),
      overflow: "hidden" as const,
      shadowColor: "#000000",
      shadowOpacity: 0.3,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 14,
    },
    dragGhostNamePill: {
      maxWidth: "100%" as const,
      paddingHorizontal: 8,
      paddingVertical: 1,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    // 右键菜单：透明遮罩铺满启动台内容区，点击任意空白处关闭
    menuBackdrop: {
      position: "absolute" as const,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 90,
    },
    menu: {
      position: "absolute" as const,
      width: MENU_WIDTH,
      paddingVertical: MENU_PADDING_V,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
      shadowColor: "#000000",
      shadowOpacity: 0.22,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 12,
      zIndex: 100,
    },
    menuItem: {
      height: MENU_ITEM_HEIGHT,
      paddingHorizontal: 12,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 10,
    },
    menuItemActive: {
      backgroundColor: theme.colors.surface2,
    },
    menuItemLabel: {
      color: theme.colors.foreground,
      fontSize: baseFont,
      fontWeight: "500" as const,
    },
  };
}

type LaunchpadStyles = ReturnType<typeof buildStyles>;

/** 项目在列表中的唯一标识，与 React key 共用 */
function projectKey(ref: ProjectRef): string {
  return `${ref.hostId}:${ref.id}`;
}

/** 单个项目格子：读取项目快照并渲染大图标 + 名称；按住拖动可调整顺序 */
function ProjectCell({
  projectRef,
  index,
  theme,
  styles,
  iconSize,
  hostLabel,
  columns,
  columnIndex,
  gridWidth,
  slotX,
  slotY,
  cellWidth,
  cellHeight,
  pageIndex,
  selected,
  dragging,
  landingHidden,
  animateLayout,
  dragDisabled,
  shaking,
  shakeDirection,
  shakeValue,
  onSelect,
  onOpen,
  onHover,
  onDragStart,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onPressActiveChange,
}: {
  projectRef: ProjectRef;
  /** 当前项目在扁平显示顺序中的下标 */
  index: number;
  theme: PluginTheme;
  styles: LaunchpadStyles;
  iconSize: number;
  hostLabel: string | null;
  /** 当前档位列数、本格列索引与网格总宽度，用于把靠边标题胶囊夹回屏幕内 */
  columns: number;
  columnIndex: number;
  gridWidth: number;
  /** 格子相对整条页面条的槽位坐标与尺寸（绝对定位，松手后从旧槽位顺移过来） */
  slotX: number;
  slotY: number;
  cellWidth: number;
  cellHeight: number;
  /** 所在页码（跨页移动时不做顺移，避免横跨整页飞行） */
  pageIndex: number;
  /** 是否当前选中（鼠标悬停或键盘方向键选中） */
  selected: boolean;
  /** 是否正在被拖拽（源格子变淡占位） */
  dragging: boolean;
  /** 松手落位动画期间隐藏目标格内容，由浮层飞到后再显示 */
  landingHidden: boolean;
  /** 是否启用槽位顺移动画（移动端关闭） */
  animateLayout: boolean;
  /** 搜索态等场景禁用拖拽 */
  dragDisabled: boolean;
  /** 是否参与拖拽模式的左右摇摆（仅 Web 启用，当前被拖拽的源格子不摇） */
  shaking: boolean;
  /** 摇摆方向：相邻格子取反，形成交错感 */
  shakeDirection: 1 | -1;
  /** 共享的摇摆进度动画值（-1 ~ 1） */
  shakeValue: Animated.Value;
  onSelect: () => void;
  onOpen: (projectRef: ProjectRef) => void;
  onHover: (project: HoveredProject | null) => void;
  onDragStart: (index: number, clientX: number, clientY: number) => void;
  onDragMove: (clientX: number, clientY: number) => void;
  onDragEnd: (clientX: number, clientY: number) => void;
  onDragCancel: () => void;
  /** 按压候选状态变化（按下到松手期间为 true）：期间屏蔽翻页 / 键盘 / 打字搜索 */
  onPressActiveChange: (active: boolean) => void;
}) {
  const { t } = useTranslation(translations);
  const project = useProject(projectRef);
  // 项目名被省略号截断时，选中/悬停显示完整标题浮层；null 表示当前不显示
  const [overlayShift, setOverlayShift] = useState<number | null>(null);
  const nameRef = useRef<ComponentRef<typeof Text>>(null);

  // 槽位变化时的 FLIP 顺移：格子已经在新的 left/top 上，用反向 translate 从旧槽位滑回 0
  const flipX = useRef(new Animated.Value(0)).current;
  const flipY = useRef(new Animated.Value(0)).current;
  const flipAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const prevSlotRef = useRef<{
    x: number;
    y: number;
    page: number;
    width: number;
    height: number;
  } | null>(null);

  // 用 layout effect 在浏览器绘制前把格子拉回旧槽位，避免先闪到新位置再动画
  useLayoutEffect(() => {
    const prev = prevSlotRef.current;
    prevSlotRef.current = {
      x: slotX,
      y: slotY,
      page: pageIndex,
      width: cellWidth,
      height: cellHeight,
    };
    if (!prev) return;
    // 移动端关闭动画：直接落位
    if (!animateLayout) {
      flipAnimRef.current?.stop();
      flipX.setValue(0);
      flipY.setValue(0);
      return;
    }
    // 跨页或格子尺寸变化（换档/缩放窗口）直接落位，不做横跨页面的飞行
    if (prev.page !== pageIndex || prev.width !== cellWidth || prev.height !== cellHeight) {
      return;
    }
    const dx = prev.x - slotX;
    const dy = prev.y - slotY;
    if (dx === 0 && dy === 0) return;
    flipAnimRef.current?.stop();
    flipX.setValue(dx);
    flipY.setValue(dy);
    const anim = Animated.parallel([
      Animated.timing(flipX, {
        toValue: 0,
        duration: CELL_SHIFT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(flipY, {
        toValue: 0,
        duration: CELL_SHIFT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]);
    flipAnimRef.current = anim;
    anim.start(() => {
      if (flipAnimRef.current === anim) flipAnimRef.current = null;
    });
  }, [slotX, slotY, pageIndex, cellWidth, cellHeight, animateLayout, flipX, flipY]);

  // 卸载时停止顺移动画
  useEffect(() => {
    return () => {
      flipAnimRef.current?.stop();
    };
  }, []);

  // 拖拽模式入口：
  // - 鼠标 / 触控笔：按下后移动超过 DRAG_START_DISTANCE 立即进入拖拽，或长按 DRAG_LONG_PRESS_MS 进入；
  // - 触屏：长按 DRAG_LONG_PRESS_MS 且位移未超容差进入拖拽，提前滑动让位给翻页。
  const dragModeRef = useRef(false);
  const pointerIsTouchRef = useRef(true);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerMovedRef = useRef(false);
  const pointerRef = useRef({ x: 0, y: 0 });
  // 按下到松手期间（含长按、拖拽、滑动让位）屏蔽点击，避免松手误开项目
  const suppressPressRef = useRef(false);
  const suppressPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragDisabledRef = useRef(dragDisabled);
  dragDisabledRef.current = dragDisabled;
  const openRef = useRef<() => void>(() => {});
  openRef.current = () => onOpen(projectRef);
  // 按压候选标记上报给父级：按下到松手期间禁止翻页 / 键盘 / 打字搜索改页
  const pressActiveRef = useRef(false);
  const pressActiveChangeRef = useRef(onPressActiveChange);
  pressActiveChangeRef.current = onPressActiveChange;
  const setPressActive = (active: boolean) => {
    if (pressActiveRef.current === active) return;
    pressActiveRef.current = active;
    pressActiveChangeRef.current(active);
  };

  const clearPressTimer = () => {
    if (pressTimerRef.current !== null) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };
  // 松手后紧接着到来的 click 仍要拦截；留到下一个事件循环再解除，避免挡住后续键盘激活
  const releasePressSuppressionSoon = () => {
    if (suppressPressTimerRef.current !== null) {
      clearTimeout(suppressPressTimerRef.current);
    }
    suppressPressTimerRef.current = setTimeout(() => {
      suppressPressRef.current = false;
      suppressPressTimerRef.current = null;
    }, 0);
  };
  useEffect(() => {
    return () => {
      clearPressTimer();
      setPressActive(false);
      if (suppressPressTimerRef.current !== null) {
        clearTimeout(suppressPressTimerRef.current);
        suppressPressTimerRef.current = null;
      }
    };
  }, []);

  const indexRef = useRef(index);
  indexRef.current = index;
  const dragCallbacksRef = useRef({
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
  });
  dragCallbacksRef.current = {
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
  };

  // 格子外层统一接管指针：鼠标移动起拖、触屏长按起拖；
  // 未进入拖拽时允许网格翻页手势抢占（仅触屏），鼠标移动不会翻页
  const dragPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        // 捕获阶段接管主键 / 触摸（右键留给上下文菜单），由本格统一处理点击、长按与拖动
        onStartShouldSetPanResponderCapture: () => {
          if (
            Platform.OS === "web" &&
            getLastPointerType() !== "touch" &&
            !isPrimaryPointerButton()
          ) {
            return false;
          }
          return true;
        },
        onPanResponderGrant: (_event, gesture) => {
          suppressPressRef.current = true;
          setPressActive(true);
          if (suppressPressTimerRef.current !== null) {
            clearTimeout(suppressPressTimerRef.current);
            suppressPressTimerRef.current = null;
          }
          pointerMovedRef.current = false;
          dragModeRef.current = false;
          pointerRef.current = { x: gesture.x0, y: gesture.y0 };
          const isTouch = Platform.OS !== "web" || getLastPointerType() === "touch";
          pointerIsTouchRef.current = isTouch;
          clearPressTimer();
          // 鼠标 / 触控笔与触屏都启动长按计时：到点未移动即可进入拖拽；
          // 鼠标提前移动超过起拖距离会直接起拖并清掉计时
          if (dragDisabledRef.current) return;
          pressTimerRef.current = setTimeout(() => {
            pressTimerRef.current = null;
            if (dragDisabledRef.current || pointerMovedRef.current) return;
            dragModeRef.current = true;
            dragCallbacksRef.current.onDragStart(
              indexRef.current,
              pointerRef.current.x,
              pointerRef.current.y,
            );
          }, DRAG_LONG_PRESS_MS);
        },
        onPanResponderMove: (_event, gesture) => {
          pointerRef.current = { x: gesture.moveX, y: gesture.moveY };
          if (dragModeRef.current) {
            dragCallbacksRef.current.onDragMove(gesture.moveX, gesture.moveY);
            return;
          }
          const distance = Math.hypot(gesture.dx, gesture.dy);
          if (pointerIsTouchRef.current) {
            // 长按候选期间位移超过容差：取消长按（触屏让位给网格翻页）
            if (!pointerMovedRef.current && distance > DRAG_PRESS_MOVE_TOLERANCE) {
              pointerMovedRef.current = true;
              clearPressTimer();
            }
            return;
          }
          // 鼠标 / 触控笔：移动超过起拖距离立即进入拖拽模式
          if (!pointerMovedRef.current && distance > DRAG_START_DISTANCE) {
            pointerMovedRef.current = true;
            clearPressTimer();
            if (dragDisabledRef.current) return;
            dragModeRef.current = true;
            dragCallbacksRef.current.onDragStart(
              indexRef.current,
              gesture.moveX,
              gesture.moveY,
            );
          }
        },
        onPanResponderRelease: () => {
          clearPressTimer();
          setPressActive(false);
          const wasDragging = dragModeRef.current;
          dragModeRef.current = false;
          if (wasDragging) {
            dragCallbacksRef.current.onDragEnd(pointerRef.current.x, pointerRef.current.y);
          } else if (!pointerMovedRef.current) {
            // 未进入拖拽且几乎没移动：普通点击，打开项目
            openRef.current();
          }
          releasePressSuppressionSoon();
        },
        onPanResponderTerminate: () => {
          clearPressTimer();
          setPressActive(false);
          if (dragModeRef.current) {
            dragModeRef.current = false;
            dragCallbacksRef.current.onDragCancel();
          }
          releasePressSuppressionSoon();
        },
        // 未进入拖拽模式时允许网格翻页手势抢占；进入拖拽后独占总手势
        onPanResponderTerminationRequest: () => !dragModeRef.current,
      }),
    [],
  );
  // 拖拽模式下摇摆角度：相邻格子方向相反；未处于摇摆状态时不加旋转
  const shakeRotate = useMemo(
    () =>
      shakeValue.interpolate({
        inputRange: [-1, 1],
        outputRange: [
          `${-SHAKE_ANGLE_DEG * shakeDirection}deg`,
          `${SHAKE_ANGLE_DEG * shakeDirection}deg`,
        ],
      }),
    [shakeValue, shakeDirection],
  );

  // 成为选中项时测量标题是否真的被截断（Web 端比较 scrollWidth 与 clientWidth）
  useEffect(() => {
    if (!selected || !project) {
      setOverlayShift(null);
      return;
    }
    if (!isTextTruncated(nameRef.current)) {
      setOverlayShift(null);
      return;
    }
    // 用完整单行文本宽度估算胶囊宽度，再算出不超出网格左右边界的水平平移量
    const textWidth = getTextContentWidth(nameRef.current);
    const pillWidth = textWidth > 0 ? textWidth + OVERLAY_PILL_CHROME : 0;
    const cellWidth = columns > 0 ? gridWidth / columns : 0;
    const centerX = (columnIndex + 0.5) * cellWidth;
    setOverlayShift(
      pillWidth > 0 && gridWidth > 0
        ? computeOverlayShift(centerX, pillWidth, gridWidth)
        : 0,
    );
  }, [selected, columns, columnIndex, gridWidth, project?.displayName]);

  // 选中项变化时同步底栏显示的完整路径
  useEffect(() => {
    if (!selected || !project) return;
    onHover(project);
    return () => onHover(null);
  }, [selected, project, onHover]);

  // 项目快照可能暂时缺失（例如刚移除），保留空位避免布局跳动
  if (!project) {
    return <View style={styles.cell} />;
  }

  const showFullTitle = selected && overlayShift !== null;

  return (
    <Animated.View
      style={[
        styles.cellWrapper,
        {
          left: slotX,
          top: slotY,
          width: cellWidth,
          height: cellHeight,
          transform: [
            { translateX: flipX },
            { translateY: flipY },
            ...(shaking ? [{ rotate: shakeRotate }] : []),
          ],
        },
        showFullTitle && styles.cellWrapperRaised,
      ]}
      {...dragPanResponder.panHandlers}
    >
      <Pressable
        nativeID={projectCellId(projectKey(projectRef))}
        accessibilityRole="button"
        accessibilityLabel={t("project.openLabel", { project: project.displayName })}
        onPress={() => {
          // 指针按压由外层 PanResponder 处理，这里的点击只留给键盘 / 辅助功能激活；
          // 指针手势期间误触发的 click 直接拦掉
          if (suppressPressRef.current) return;
          onOpen(projectRef);
        }}
        onHoverIn={onSelect}
        onFocus={onSelect}
        style={[
          styles.cell,
          selected && styles.cellActive,
          dragging && styles.cellDragging,
          landingHidden && styles.cellLandingHidden,
          showFullTitle && styles.cellRaised,
        ]}
      >
        <View style={styles.iconBox}>
          <View style={styles.iconClip}>
            <ProjectIcon project={projectRef} size={iconSize} displayName={project.displayName} />
          </View>
        </View>
        <View style={styles.nameWrap}>
          <Text
            ref={nameRef}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={styles.name}
          >
            {project.displayName}
          </Text>
          {showFullTitle ? (
            <View pointerEvents="none" style={styles.nameOverlayWrap}>
              <View
                style={[
                  styles.nameOverlayPill,
                  // 靠边时整体向内平移，允许不再居中对齐图标，保证文字不被网格裁剪
                  overlayShift !== null && overlayShift !== 0
                    ? { transform: [{ translateX: overlayShift }] }
                    : null,
                ]}
              >
                <Text numberOfLines={1} style={styles.name}>
                  {project.displayName}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
        {hostLabel ? (
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.hostLabel}>
            {hostLabel}
          </Text>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

/** 浮层里的图标与标题胶囊（拖拽跟随与落位动画共用） */
function GhostVisual({
  projectRef,
  styles,
  iconSize,
}: {
  projectRef: ProjectRef;
  styles: LaunchpadStyles;
  iconSize: number;
}) {
  const project = useProject(projectRef);
  if (!project) return null;
  return (
    <>
      <View style={styles.dragGhostIcon}>
        <View style={styles.iconClip}>
          <ProjectIcon project={projectRef} size={iconSize} displayName={project.displayName} />
        </View>
      </View>
      <View style={styles.dragGhostNamePill}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.name}>
          {project.displayName}
        </Text>
      </View>
    </>
  );
}

/** 拖拽浮层：跟随指针，开始拖动时轻微放大淡入，不拦截指针事件 */
function DragGhost({
  projectRef,
  styles,
  iconSize,
  cellWidth,
  x,
  y,
  animated,
}: {
  projectRef: ProjectRef;
  styles: LaunchpadStyles;
  iconSize: number;
  cellWidth: number;
  /** 指针相对启动台容器左上角的坐标 */
  x: number;
  y: number;
  /** 是否启用拎起动画（移动端关闭，直接显示浮层） */
  animated: boolean;
}) {
  const scale = useRef(new Animated.Value(animated ? 0.9 : 1)).current;
  const opacity = useRef(new Animated.Value(animated ? 0 : 1)).current;

  useEffect(() => {
    if (!animated) return;
    const anim = Animated.parallel([
      Animated.timing(scale, {
        toValue: 1.06,
        duration: GHOST_LIFT_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: GHOST_LIFT_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [animated, scale, opacity]);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.dragGhost,
        {
          width: cellWidth,
          transform: [
            { translateX: x - cellWidth / 2 },
            // 让图标中心对准指针
            { translateY: y - (iconSize + 8) / 2 },
          ],
        },
      ]}
    >
      {animated ? (
        <Animated.View
          style={[styles.dragGhostBody, { opacity, transform: [{ scale }] }]}
        >
          <GhostVisual projectRef={projectRef} styles={styles} iconSize={iconSize} />
        </Animated.View>
      ) : (
        <View style={styles.dragGhostBody}>
          <GhostVisual projectRef={projectRef} styles={styles} iconSize={iconSize} />
        </View>
      )}
    </View>
  );
}

/** 松手后的落位浮层：从释放位置飞到目标格中心，同时缩小淡出 */
function LandingGhost({
  projectRef,
  styles,
  iconSize,
  cellWidth,
  fromX,
  fromY,
  toX,
  toY,
  onDone,
}: {
  projectRef: ProjectRef;
  styles: LaunchpadStyles;
  iconSize: number;
  cellWidth: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  onDone: () => void;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: GHOST_LAND_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    anim.start((result) => {
      if (result.finished) onDoneRef.current();
    });
    return () => anim.stop();
  }, [progress]);

  // 外层用普通数字先把浮层钉在释放位置，首帧绝不会闪到左上角；
  // 内层再用 Animated 位移到目标格中心（首帧位移 0 也正好等于释放位置）
  const moveX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, toX - fromX],
  });
  const moveY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, toY - fromY],
  });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] });
  const opacity = progress.interpolate({
    inputRange: [0, 0.65, 1],
    outputRange: [1, 1, 0],
  });

  return (
    <View
      pointerEvents="none"
      style={[
        styles.dragGhost,
        {
          width: cellWidth,
          transform: [
            { translateX: fromX - cellWidth / 2 },
            { translateY: fromY - (iconSize + 8) / 2 },
          ],
        },
      ]}
    >
      <Animated.View
        style={[
          styles.dragGhostBody,
          { opacity, transform: [{ translateX: moveX }, { translateY: moveY }, { scale }] },
        ]}
      >
        <GhostVisual projectRef={projectRef} styles={styles} iconSize={iconSize} />
      </Animated.View>
    </View>
  );
}

/** 拖拽插入指示线：位置变化时平滑滑到新边界，出现/消失时纵向展开收起 */
function InsertionIndicator({
  styles,
  x,
  top,
  height,
  visible,
  page,
}: {
  styles: LaunchpadStyles;
  /** 竖线中心相对整条页面条的 x 坐标 */
  x: number;
  top: number;
  height: number;
  visible: boolean;
  /** 当前页码，翻页时位置直接对齐当前页，不跨页滑动 */
  page: number;
}) {
  const lineX = useRef(new Animated.Value(x)).current;
  const lineY = useRef(new Animated.Value(top)).current;
  const scaleY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const prevVisibleRef = useRef(false);
  const prevPageRef = useRef(page);
  const positionAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const visibilityAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    const pageChanged = prevPageRef.current !== page;
    prevVisibleRef.current = visible;
    prevPageRef.current = page;

    if (!visible) {
      if (!wasVisible) return;
      visibilityAnimRef.current?.stop();
      const hide = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: LINE_HIDE_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(scaleY, {
          toValue: 0,
          duration: LINE_HIDE_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
      ]);
      visibilityAnimRef.current = hide;
      hide.start();
      return;
    }

    if (!wasVisible || pageChanged) {
      // 首次出现或翻页后：位置直接对齐，不跨页滑动
      positionAnimRef.current?.stop();
      lineX.setValue(x);
      lineY.setValue(top);
    } else {
      positionAnimRef.current?.stop();
      const move = Animated.parallel([
        Animated.timing(lineX, {
          toValue: x,
          duration: LINE_MOVE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
        Animated.timing(lineY, {
          toValue: top,
          duration: LINE_MOVE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]);
      positionAnimRef.current = move;
      move.start();
    }

    if (!wasVisible) {
      visibilityAnimRef.current?.stop();
      scaleY.setValue(0);
      const show = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: LINE_SHOW_MS,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(scaleY, {
          toValue: 1,
          duration: LINE_SHOW_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]);
      visibilityAnimRef.current = show;
      show.start();
    }
  }, [visible, x, top, page, lineX, lineY, scaleY, opacity]);

  // 卸载时停止未完成的动画
  useEffect(() => {
    return () => {
      positionAnimRef.current?.stop();
      visibilityAnimRef.current?.stop();
    };
  }, []);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.insertIndicator,
        {
          height,
          opacity,
          transform: [{ translateX: lineX }, { translateY: lineY }, { scaleY }],
        },
      ]}
    />
  );
}

/** 当前打开的右键菜单：目标项目、可用动作、相对启动台容器左上角的指针坐标与容器尺寸 */
interface ContextMenuState {
  projectRef: ProjectRef;
  actions: ProjectMenuAction[];
  x: number;
  y: number;
  bounds: { width: number; height: number };
}

/** 项目右键菜单浮层：透明遮罩 + 按主题色绘制的菜单卡片 */
function ProjectContextMenu({
  menu,
  theme,
  styles,
  onClose,
  onAction,
}: {
  menu: ContextMenuState;
  theme: PluginTheme;
  styles: LaunchpadStyles;
  onClose: () => void;
  onAction: (action: ProjectMenuAction, projectRef: ProjectRef, rootPath: string) => void;
}) {
  const { t } = useTranslation(translations);
  const project = useProject(menu.projectRef);
  const [activeAction, setActiveAction] = useState<ProjectMenuAction | null>(null);

  // 项目快照可能刚好缺失（例如被移除），此时不显示菜单
  if (!project) return null;

  const menuHeight = MENU_PADDING_V * 2 + menu.actions.length * MENU_ITEM_HEIGHT;
  const placement = computeMenuPlacement({
    pointerX: menu.x,
    pointerY: menu.y,
    menuWidth: MENU_WIDTH,
    menuHeight,
    containerWidth: menu.bounds.width,
    containerHeight: menu.bounds.height,
    margin: MENU_MARGIN,
    gap: MENU_GAP,
  });

  return (
    <>
      <Pressable focusable={false} onPress={onClose} style={styles.menuBackdrop} />
      <View
        accessibilityRole="menu"
        style={[styles.menu, { left: placement.left, top: placement.top }]}
      >
        {menu.actions.map((action) => {
          const label =
            action === "openNewWorkspace"
              ? t("projectMenu.openNewWorkspace")
              : action === "openInFileManager"
                ? t("projectMenu.openInFileManager")
                : action === "moveToFront"
                  ? t("projectMenu.moveToFront")
                  : t("projectMenu.moveToEnd");
          const iconName =
            action === "openNewWorkspace"
              ? "Plus"
              : action === "openInFileManager"
                ? "FolderOpen"
                : action === "moveToFront"
                  ? "ArrowUpToLine"
                  : "ArrowDownToLine";
          return (
            <Pressable
              key={action}
              accessibilityRole="menuitem"
              accessibilityLabel={label}
              onHoverIn={() => setActiveAction(action)}
              onHoverOut={() =>
                setActiveAction((current) => (current === action ? null : current))
              }
              onPress={() => onAction(action, menu.projectRef, project.rootPath)}
              style={[styles.menuItem, activeAction === action && styles.menuItemActive]}
            >
              <Icon name={iconName} size={16} color={theme.colors.foreground} />
              <Text numberOfLines={1} style={styles.menuItemLabel}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** 当前拖拽状态：源项目、插入边界下标与指针在启动台容器内的坐标 */
interface DragState {
  projectRef: ProjectRef;
  fromIndex: number;
  /** 插入边界下标 [0, count]：在该下标对应项目之前插入，count 表示追加到末尾 */
  insertIndex: number;
  /** 指针相对启动台容器左上角的坐标（用于浮层定位） */
  localX: number;
  localY: number;
}

/** 松手后浮层落回目标格的动画参数 */
interface LandingGhostState {
  projectRef: ProjectRef;
  /** 目标项目 key，用于落位期间隐藏目标格内容 */
  key: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  cellWidth: number;
}

/** 空顺序列表常量，避免每次渲染创建新数组触发 memo 重算 */
const EMPTY_ORDER: string[] = [];

/**
 * 启动台整页：搜索 + 响应式分页网格 + 翻页栏。
 * 所有页横向排成一条「页面条」，翻页时整条页面滑动；
 * 触控板横向手势时页面条实时跟手位移，松手再决定提交翻页或回弹。
 * 项目顺序默认沿用 Paseo 原生列表顺序（添加时间，旧 → 新），
 * 用户拖动图标后按主机级保存的自定义顺序显示（设备间共享）。
 */
export function LaunchpadScreen({ theme, layout }: PluginScreenProps) {
  const { t } = useTranslation(translations);
  const paseo = usePaseo();
  const hosts = useHosts();
  const compact = layout.compact;
  // 动效只在 Web / 桌面端启用；移动端原生渲染动画开销大，保持无动画的跟手效果
  const animationsEnabled = layout.platform === "web" && Platform.OS === "web";

  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [searchPage, setSearchPage] = useState(0);
  const [hovered, setHovered] = useState<HoveredProject | null>(null);
  // 当前选中的项目 key（鼠标悬停或键盘方向键共用同一份选中态）
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchFocusedRef = useRef(false);
  const [gridSize, setGridSize] = useState<{ width: number; height: number } | null>(null);
  // 右键菜单状态：null 表示当前没有打开菜单
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  // 拖拽状态：null 表示当前没有拖动图标
  const [dragState, setDragState] = useState<DragState | null>(null);
  // 松手后的落位浮层：动画结束后清空
  const [landingGhost, setLandingGhost] = useState<LandingGhostState | null>(null);
  // 上一次插入指示线的位置：拖拽结束后保留位置用于淡出
  const indicatorRef = useRef<InsertionLinePosition | null>(null);
  // 松手后先本地显示新顺序，等主机设置推送回来再清空，避免顺序闪回
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);

  // 主机级顺序设置（写在 daemon 的 plugin-settings 下，多端共享）
  const orderState = useSettings(orderSettings);
  const readOrderRpc = useRpc(orderSettingsRpc.read);
  const writeOrderRpc = useRpc(orderSettingsRpc.write);

  const toast = useToast();
  // 桌面端预加载桥接只在 Electron 下存在；非桌面端保持 null，右键菜单不启用
  const desktopHost = useMemo(() => getDesktopHost(), []);
  // 桌面端本地 daemon 的 serverId；只有与项目 hostId 一致时才显示右键菜单
  const [localServerId, setLocalServerId] = useState<string | null>(null);
  useEffect(() => {
    if (!desktopHost) return;
    let cancelled = false;
    readLocalServerId(desktopHost)
      .then((serverId) => {
        if (!cancelled) setLocalServerId(serverId);
      })
      .catch(() => {
        // 读不到本地 daemon 状态就按非本地处理，右键菜单保持隐藏
      });
    return () => {
      cancelled = true;
    };
  }, [desktopHost]);

  const screenRef = useRef<View>(null);
  const gridRef = useRef<View>(null);
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  // 直接打字接管时，等搜索词写入后再聚焦搜索框，光标自然落在末尾
  const pendingFocusRef = useRef(false);
  const slideX = useRef(new Animated.Value(0)).current;
  const slideAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  // 拖拽模式下其他图标左右摇摆的共享动画值（-1 ~ 1）
  const shakeValue = useRef(new Animated.Value(0)).current;
  const shakeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  // 翻页手势抢占后拦截松手 click，避免误开项目
  const suppressOpenRef = useRef(false);
  const suppressOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const searching = query.trim().length > 0;

  // 全量项目：用于总数与空状态判断
  const allRefs = useProjects();
  // 搜索时按显示名或路径模糊过滤，并沿用 Paseo 项目选择器的得分排序
  const searchQuery = useMemo(() => {
    if (!searching) return undefined;
    return {
      where: (project: PluginProjectSnapshot) => scoreProject(project, query) !== null,
      orderBy: (a: PluginProjectSnapshot, b: PluginProjectSnapshot) =>
        compareProjectsForQuery(query, a, b),
    };
  }, [query, searching]);
  const visibleRefs = useProjects(searchQuery);

  // 非搜索态按自定义顺序排列：主机保存的顺序 + 尚未落盘的本轮顺序 + 新项目追加到末尾
  const nativeKeys = useMemo(() => allRefs.map(projectKey), [allRefs]);
  const savedOrder =
    orderState.status === "ready" ? orderState.values.projectOrder : EMPTY_ORDER;
  const effectiveOrder = useMemo(
    () => mergeProjectOrder(nativeKeys, pendingOrder ?? savedOrder),
    [nativeKeys, pendingOrder, savedOrder],
  );
  const projectByKey = useMemo(() => {
    const map = new Map<string, ProjectRef>();
    for (const project of allRefs) map.set(projectKey(project), project);
    return map;
  }, [allRefs]);
  const displayRefs = useMemo<readonly ProjectRef[]>(() => {
    // 搜索态始终按匹配得分排序，不使用自定义顺序，也不允许拖动
    if (searching) return visibleRefs;
    return effectiveOrder
      .map((key) => projectByKey.get(key))
      .filter((project): project is ProjectRef => project !== undefined);
  }, [searching, visibleRefs, effectiveOrder, projectByKey]);
  // 可见项目的唯一 key 列表，与当前分页一一对应，用于键盘选中定位与拖拽顺序
  const visibleKeys = useMemo(() => displayRefs.map(projectKey), [displayRefs]);
  const selectedIndex = selectedKey ? visibleKeys.indexOf(selectedKey) : -1;
  const selectedRef = selectedIndex >= 0 ? displayRefs[selectedIndex] : null;
  // 右键回调通过 ref 读取最新的完整顺序、搜索态与项目映射
  const effectiveOrderRef = useRef<readonly string[]>(effectiveOrder);
  effectiveOrderRef.current = effectiveOrder;
  const searchingRef = useRef(searching);
  searchingRef.current = searching;
  // 右键回调通过 DOM id 反查项目快照，需读取最新映射
  const projectByKeyRef = useRef(projectByKey);
  projectByKeyRef.current = projectByKey;

  // 主机设置推送回刚保存的顺序后，清掉本地乐观顺序
  useEffect(() => {
    if (!pendingOrder || orderState.status !== "ready") return;
    if (sameOrder(orderState.values.projectOrder, pendingOrder)) {
      setPendingOrder(null);
    }
  }, [orderState, pendingOrder]);

  // 根据网格区域实际宽高选择响应式档位；首次测量前按平台给默认档位
  const tier = useMemo<LayoutTier>(() => {
    if (gridSize) return resolveLayoutTier(gridSize.width, gridSize.height);
    return compact ? MOBILE_TIER : LAYOUT_TIERS[0];
  }, [gridSize, compact]);
  const pageSize = tier.columns * tier.rows;
  const iconSize = tier.iconSize;
  const styles = useMemo(() => buildStyles(theme, compact, tier), [theme, compact, tier]);
  const gridWidth = gridSize?.width ?? 0;
  const gridHeight = gridSize?.height ?? 0;
  const cellWidth = tier.columns > 0 ? gridWidth / tier.columns : 0;
  const cellHeight = tier.rows > 0 ? gridHeight / tier.rows : 0;

  // 每页项目数随档位变化；分页结果保持当前显示顺序（自定义顺序或搜索得分顺序）
  const pages = useMemo(() => chunkPages(displayRefs, pageSize), [displayRefs, pageSize]);
  const pageCount = pages.length;
  const currentPage = clampPage(searching ? searchPage : page, pageCount);

  const totalCount = allRefs.length;

  // 供滚轮/触控板回调与动画 effect 读取的最新值
  const widthRef = useRef(gridWidth);
  const currentPageRef = useRef(currentPage);
  const pageCountRef = useRef(pageCount);
  const changePageRef = useRef<
    (next: number, options?: { keepSelection?: boolean }) => void
  >(() => {});
  const prevRestRef = useRef({ page: currentPage, width: gridWidth });
  const runSlideRef = useRef<(target: number, duration: number) => void>(() => {});
  /** 当前触摸手势判定出的主轴；null 表示没有进行中的拖拽手势 */
  const swipeAxisRef = useRef<SwipeAxis | null>(null);
  /** 判定主轴时已经移动的位移（PanResponder 获权后会把 dx/dy 清零，这里补回起滑死区） */
  const swipeStartRef = useRef({ dx: 0, dy: 0 });
  widthRef.current = gridWidth;
  currentPageRef.current = currentPage;
  pageCountRef.current = pageCount;

  // 拖拽几何与状态 ref：手势回调、自动翻页定时器通过 ref 读取最新值
  const geometryRef = useRef({
    columns: tier.columns,
    rows: tier.rows,
    pageSize,
    count: displayRefs.length,
    width: gridWidth,
    height: gridSize?.height ?? 0,
  });
  geometryRef.current = {
    columns: tier.columns,
    rows: tier.rows,
    pageSize,
    count: displayRefs.length,
    width: gridWidth,
    height: gridSize?.height ?? 0,
  };
  const displayKeysRef = useRef<readonly string[]>(visibleKeys);
  displayKeysRef.current = visibleKeys;
  const displayRefsRef = useRef<readonly ProjectRef[]>(displayRefs);
  displayRefsRef.current = displayRefs;
  const gridWindowRectRef = useRef<ClientRect | null>(null);
  const screenWindowRectRef = useRef<ClientRect | null>(null);
  const dragActiveRef = useRef(false);
  // 有项目格子处于按压候选期（按下到松手 / 起拖前）：期间禁止通过滚轮、键盘、打字搜索翻页或改词
  const pressCandidateRef = useRef(false);
  const dragPointerRef = useRef({ x: 0, y: 0 });
  const dragFromIndexRef = useRef(-1);
  const dragInsertRef = useRef(-1);
  const dragEdgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragEdgeSideRef = useRef<-1 | 0 | 1>(0);
  const dragLastFlipRef = useRef<-1 | 0 | 1>(0);
  const cancelDragRef = useRef<() => void>(() => {});

  /** 刷新网格与启动台容器在窗口中的矩形（用于坐标换算与浮层定位） */
  const refreshDragRects = () => {
    if (Platform.OS === "web") {
      const gridRect = getClientRect(gridRef.current);
      if (gridRect) gridWindowRectRef.current = gridRect;
      const screenRect = getClientRect(screenRef.current);
      if (screenRect) screenWindowRectRef.current = screenRect;
      return;
    }
    // 原生端 measureInWindow 是异步回调；长按启动拖拽时通常已有结果
    void measureWindowRect(gridRef.current).then((rect) => {
      if (rect) gridWindowRectRef.current = rect;
    });
    void measureWindowRect(screenRef.current).then((rect) => {
      if (rect) screenWindowRectRef.current = rect;
    });
  };

  /** 把窗口坐标换算成扁平列表中的插入边界下标 */
  const computeInsertionAt = (
    clientX: number,
    clientY: number,
    page: number,
  ): number | null => {
    const rect = gridWindowRectRef.current;
    const g = geometryRef.current;
    if (!rect) return null;
    return resolveInsertionIndex(clientX - rect.left, clientY - rect.top, {
      width: g.width,
      height: g.height,
      columns: g.columns,
      rows: g.rows,
      page,
      pageSize: g.pageSize,
      count: g.count,
    });
  };

  /** 清除边缘自动翻页计时器 */
  const clearEdgeTimer = () => {
    if (dragEdgeTimerRef.current !== null) {
      clearTimeout(dragEdgeTimerRef.current);
      dragEdgeTimerRef.current = null;
    }
    dragEdgeSideRef.current = 0;
  };

  /**
   * 拖拽中检测指针是否停在网格左右边缘：
   * 停留超过阈值后自动翻到相邻页；翻过一次后需先离开该侧边缘才能再次触发。
   */
  const updateEdgeFlip = (clientX: number, clientY: number) => {
    const rect = gridWindowRectRef.current;
    const g = geometryRef.current;
    if (!rect || g.width <= 0) return;
    const side = resolveEdgeFlip(clientX - rect.left, g.width);
    if (side === 0) {
      dragLastFlipRef.current = 0;
      clearEdgeTimer();
      return;
    }
    if (side === dragLastFlipRef.current) {
      clearEdgeTimer();
      return;
    }
    const nextPage = currentPageRef.current + side;
    if (nextPage < 0 || nextPage >= pageCountRef.current) {
      clearEdgeTimer();
      return;
    }
    // 同一侧已经在计时中，保持原计时器
    if (dragEdgeSideRef.current === side && dragEdgeTimerRef.current !== null) return;
    clearEdgeTimer();
    dragEdgeSideRef.current = side;
    dragEdgeTimerRef.current = setTimeout(() => {
      dragEdgeTimerRef.current = null;
      dragEdgeSideRef.current = 0;
      if (!dragActiveRef.current) return;
      const next = currentPageRef.current + side;
      if (next < 0 || next >= pageCountRef.current) return;
      dragLastFlipRef.current = side;
      changePageRef.current(next, { keepSelection: true });
      // 页码状态异步更新，这里按目标页立即重算落点，避免等高亮滞后一帧
      const point = dragPointerRef.current;
      const insertion = computeInsertionAt(point.x, point.y, next);
      if (insertion !== null) {
        dragInsertRef.current = insertion;
        setDragState((prev) => (prev ? { ...prev, insertIndex: insertion } : prev));
      }
    }, DRAG_EDGE_FLIP_DELAY_MS);
  };

  /** 开始其他图标的摇摆（仅 Web 动效启用时） */
  const startShake = () => {
    if (!animationsEnabled) return;
    shakeAnimRef.current?.stop();
    shakeValue.setValue(0);
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(shakeValue, {
          toValue: 1,
          duration: SHAKE_SWING_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(shakeValue, {
          toValue: -1,
          duration: SHAKE_SWING_MS * 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
        Animated.timing(shakeValue, {
          toValue: 0,
          duration: SHAKE_SWING_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: false,
        }),
      ]),
    );
    shakeAnimRef.current = anim;
    anim.start();
  };

  /** 停止摇摆并回正 */
  const stopShake = () => {
    shakeAnimRef.current?.stop();
    shakeAnimRef.current = null;
    shakeValue.setValue(0);
  };

  /** 松手后留到下一个事件循环再解除点击拦截，避免挡住后续键盘激活 */
  const releaseOpenSuppressionSoon = () => {
    if (suppressOpenTimerRef.current !== null) {
      clearTimeout(suppressOpenTimerRef.current);
    }
    suppressOpenTimerRef.current = setTimeout(() => {
      suppressOpenRef.current = false;
      suppressOpenTimerRef.current = null;
    }, 0);
  };

  /** 结束拖拽状态并清理计时器（不保存顺序） */
  const cleanupDrag = () => {
    dragActiveRef.current = false;
    stopShake();
    clearEdgeTimer();
    dragLastFlipRef.current = 0;
    dragFromIndexRef.current = -1;
    dragInsertRef.current = -1;
    setDragState(null);
    setLandingGhost(null);
  };

  /** 保存完整自定义顺序到主机设置；失败时提示并回退到主机当前顺序 */
  const persistOrder = async (keys: string[]) => {
    try {
      // 遇到 revision 冲突时按最新文档重试一次（与 Notification sounds 的保存策略一致）
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = await readOrderRpc({});
        if (current.status !== "ready") throw new Error(current.error);
        const values: OrderSettings = { projectOrder: keys };
        const result = await writeOrderRpc({ revision: current.revision, values });
        if (result.status === "saved") return;
        if (result.status === "invalid") throw new Error(result.error);
      }
      throw new Error("Order settings changed elsewhere");
    } catch {
      setPendingOrder((current) => (current === keys ? null : current));
      toast.error(t("order.saveFailed"));
      void orderState.reload();
    }
  };

  /** 项目格子按压候选状态变化（按下到松手期间屏蔽翻页 / 键盘 / 打字搜索） */
  const handlePressActiveChange = (active: boolean) => {
    pressCandidateRef.current = active;
  };

  /** 拖拽开始：记录源项目并显示浮层 */
  const handleDragStart = (index: number, clientX: number, clientY: number) => {
    if (searching) return;
    const projectRef = displayRefs[index];
    if (!projectRef) return;
    // 源项目必须仍在当前页：防止按压候选期间页面被意外切换导致拖错项目、写错顺序
    const pageSizeNow = geometryRef.current.pageSize;
    if (pageSizeNow > 0 && Math.floor(index / pageSizeNow) !== currentPageRef.current) return;
    refreshDragRects();
    clearEdgeTimer();
    setLandingGhost(null);
    setContextMenu(null);
    setHovered(null);
    setSelectedKey(null);
    dragActiveRef.current = true;
    dragFromIndexRef.current = index;
    const initialInsertion =
      computeInsertionAt(clientX, clientY, currentPageRef.current) ?? index;
    dragInsertRef.current = initialInsertion;
    dragLastFlipRef.current = 0;
    dragPointerRef.current = { x: clientX, y: clientY };
    const screenRect = screenWindowRectRef.current;
    setDragState({
      projectRef,
      fromIndex: index,
      insertIndex: initialInsertion,
      localX: screenRect ? clientX - screenRect.left : 0,
      localY: screenRect ? clientY - screenRect.top : 0,
    });
    // 长按进入拖拽模式后其余图标立刻开始摇摆，给出明确的编辑态反馈
    startShake();
    updateEdgeFlip(clientX, clientY);
  };

  /** 拖拽移动：更新浮层位置、插入指示线位置与边缘翻页计时 */
  const handleDragMove = (clientX: number, clientY: number) => {
    if (!dragActiveRef.current) return;
    dragPointerRef.current = { x: clientX, y: clientY };
    const screenRect = screenWindowRectRef.current;
    const localX = screenRect ? clientX - screenRect.left : 0;
    const localY = screenRect ? clientY - screenRect.top : 0;
    const insertion =
      computeInsertionAt(clientX, clientY, currentPageRef.current) ?? dragInsertRef.current;
    dragInsertRef.current = insertion;
    setDragState((prev) => (prev ? { ...prev, insertIndex: insertion, localX, localY } : prev));
    updateEdgeFlip(clientX, clientY);
  };

  /** 松手：按插入边界把源项目移到对应位置并保存到主机设置，同时启动落位动画 */
  const handleDragEnd = (_clientX: number, _clientY: number) => {
    if (!dragActiveRef.current) return;
    // 用最后一次移动记录的指针坐标，避免松手事件里的 moveX/moveY 缺失时把浮层起点算到屏幕左上角
    const point = dragPointerRef.current;
    const from = dragFromIndexRef.current;
    const insertion =
      computeInsertionAt(point.x, point.y, currentPageRef.current) ?? dragInsertRef.current;
    const keys = displayKeysRef.current;
    // 插入边界是原列表中的位置：源项目在边界之前时，移除源项目会让边界左移一位
    const target =
      from >= 0 && insertion >= 0 ? (insertion > from ? insertion - 1 : insertion) : from;
    const moved = from >= 0 && target !== from && from < keys.length;
    const destIndex = moved ? target : from;
    const projectRef = from >= 0 ? displayRefsRef.current[from] : undefined;

    // 计算落位浮层的起止坐标（必须在 cleanupDrag 清掉之前读取）
    const screenRect = screenWindowRectRef.current;
    const gridRect = gridWindowRectRef.current;
    const g = geometryRef.current;
    let landing: LandingGhostState | null = null;
    if (animationsEnabled && projectRef && screenRect && gridRect && g.width > 0 && g.height > 0) {
      const page = currentPageRef.current;
      const within = destIndex - page * g.pageSize;
      if (within >= 0 && within < g.pageSize) {
        const cw = g.width / g.columns;
        const ch = g.height / g.rows;
        const column = within % g.columns;
        const row = Math.floor(within / g.columns);
        landing = {
          projectRef,
          key: projectKey(projectRef),
          fromX: point.x - screenRect.left,
          fromY: point.y - screenRect.top,
          toX: gridRect.left - screenRect.left + column * cw + cw / 2,
          toY: gridRect.top - screenRect.top + row * ch + ch / 2,
          cellWidth: cw,
        };
      }
    }

    cleanupDrag();
    if (animationsEnabled && landing) setLandingGhost(landing);
    if (!moved) return;
    const next = moveItem(keys, from, target);
    setPendingOrder(next);
    void persistOrder(next);
  };

  const cancelDrag = () => {
    if (dragActiveRef.current) cleanupDrag();
  };
  cancelDragRef.current = cancelDrag;

  /** 把页面条滑到 target 像素位置（target 为负的页码偏移） */
  const runSlide = (target: number, duration: number) => {
    slideAnimRef.current?.stop();
    const anim = Animated.timing(slideX, {
      toValue: target,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    slideAnimRef.current = anim;
    anim.start(() => {
      if (slideAnimRef.current === anim) slideAnimRef.current = null;
    });
  };
  runSlideRef.current = runSlide;

  // 触摸滑动翻页（移动端原生触摸，Web 触摸屏同样生效）：
  // - 横向拖动：页面条跟手位移，松手按位移或轻扫速度提交翻页，否则回弹（边界有橡皮筋）；
  // - 竖向滑动：松手按位移或轻扫速度直接翻页（与桌面滚轮方向一致，上滑下一页）。
  // 仅移动超过死区且判定出主导轴后才抢占 responder，普通点击项目卡片不受影响；
  // Web / 桌面端只响应触摸指针，鼠标与触控笔拖动不翻页（PC 翻页走滚轮 / 触控板 / 按钮 / 键盘）。
  const touchPanResponder = useMemo(() => {
    const shouldClaim = (
      _event: unknown,
      gesture: { dx: number; dy: number },
    ): boolean => {
      if (!canStartPageSwipe(getLastPointerType(), Platform.OS)) return false;
      // 已进入图标拖拽模式时，把移动事件留给格子的拖拽手势
      if (dragActiveRef.current) return false;
      if (pageCountRef.current <= 1) return false;
      const axis = resolveSwipeAxis(gesture.dx, gesture.dy);
      if (!axis) return false;
      swipeAxisRef.current = axis;
      swipeStartRef.current = { dx: gesture.dx, dy: gesture.dy };
      return true;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: shouldClaim,
      onMoveShouldSetPanResponderCapture: shouldClaim,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        suppressOpenRef.current = true;
      },
      onPanResponderMove: (_event, gesture) => {
        if (swipeAxisRef.current !== "horizontal") return;
        const width = widthRef.current;
        if (width <= 0) return;
        slideAnimRef.current?.stop();
        slideAnimRef.current = null;
        // 补回获权前已滑过的死区位移，页面条从手指落点连续跟手
        const totalDx = gesture.dx + swipeStartRef.current.dx;
        slideX.setValue(
          computeDragTranslateX(
            currentPageRef.current,
            width,
            pageCountRef.current,
            swipeDragOffset(totalDx),
          ),
        );
      },
      onPanResponderRelease: (_event, gesture) => {
        const axis = swipeAxisRef.current;
        const start = swipeStartRef.current;
        swipeAxisRef.current = null;
        swipeStartRef.current = { dx: 0, dy: 0 };
        // 滑动松手后吞掉紧随其后的 click，避免误打开项目
        releaseOpenSuppressionSoon();
        if (!axis) return;
        const direction = resolveSwipeDirection(
          axis,
          {
            dx: gesture.dx + start.dx,
            dy: gesture.dy + start.dy,
            vx: gesture.vx,
            vy: gesture.vy,
          },
          (next) => {
            const target = currentPageRef.current + next;
            return target >= 0 && target < pageCountRef.current;
          },
        );
        if (axis === "horizontal" && direction === 0) {
          // 未达阈值或到边界：页面条从当前拖拽位置回弹到当前页
          const width = widthRef.current;
          if (width > 0) runSlideRef.current(-currentPageRef.current * width, SNAP_BACK_MS);
          return;
        }
        if (direction !== 0) changePageRef.current(currentPageRef.current + direction);
      },
      onPanResponderTerminate: () => {
        // 手势被系统打断时同样回弹，避免页面条停在半拖拽位置
        const axis = swipeAxisRef.current;
        swipeAxisRef.current = null;
        swipeStartRef.current = { dx: 0, dy: 0 };
        releaseOpenSuppressionSoon();
        if (axis !== "horizontal") return;
        const width = widthRef.current;
        if (width > 0) runSlideRef.current(-currentPageRef.current * width, SNAP_BACK_MS);
      },
    });
  }, [slideX]);

  // 页码或网格宽度变化时同步页面条位置：
  // 页码变化播放滑动动画；宽度变化（缩放窗口 / 切换档位）直接对齐，避免错位闪动
  useEffect(() => {
    const prev = prevRestRef.current;
    prevRestRef.current = { page: currentPage, width: gridWidth };
    if (gridWidth <= 0) return;
    const target = -currentPage * gridWidth;
    if (gridWidth !== prev.width) {
      slideAnimRef.current?.stop();
      slideAnimRef.current = null;
      slideX.setValue(target);
      return;
    }
    if (currentPage !== prev.page) {
      runSlide(target, PAGE_SLIDE_MS);
    }
  }, [currentPage, gridWidth, slideX]);

  // 卸载时停止未完成的滑动 / 摇摆动画与拖拽边缘计时器
  useEffect(() => {
    return () => {
      slideAnimRef.current?.stop();
      shakeAnimRef.current?.stop();
      if (dragEdgeTimerRef.current !== null) {
        clearTimeout(dragEdgeTimerRef.current);
        dragEdgeTimerRef.current = null;
      }
      if (suppressOpenTimerRef.current !== null) {
        clearTimeout(suppressOpenTimerRef.current);
        suppressOpenTimerRef.current = null;
      }
    };
  }, []);

  // 监听指针类型（Web 端区分触摸翻页与鼠标 / 触控笔操作）
  useEffect(() => {
    return attachPointerTypeTracker();
  }, []);

  // 拦截项目图标上的浏览器原生拖拽，保证鼠标拖动由 PanResponder 接管
  useEffect(() => {
    return attachNativeDragBlocker(gridRef.current);
  }, []);

  // 窗口尺寸变化导致档位切换时：回到第一页并立即对齐页面条（不播放滑回第 0 页的动画）
  const tierId = tier.id;
  useEffect(() => {
    cleanupDrag();
    slideAnimRef.current?.stop();
    slideAnimRef.current = null;
    slideX.setValue(0);
    prevRestRef.current = { page: 0, width: widthRef.current };
    setPage(0);
    setSearchPage(0);
    setHovered(null);
    setContextMenu(null);
    // 搜索态保持自动选中第一个结果；非搜索态清空选中
    setSelectedKey(searching ? (visibleKeys[0] ?? null) : null);
  }, [tierId, slideX]);

  /** 切换页码：搜索态用独立的页码，清空搜索后回到原来的页码 */
  const changePage = (next: number, options?: { keepSelection?: boolean }) => {
    const clamped = clampPage(next, pageCount);
    if (searching) {
      setSearchPage(clamped);
    } else {
      setPage(clamped);
    }
    // 翻页后菜单对应的格子已离开当前页，直接关闭
    setContextMenu(null);
    // 手动翻页时清掉旧的选中项；方向键跨页翻页时保留新页上的选中项
    if (!options?.keepSelection) {
      setSelectedKey(null);
      setHovered(null);
    }
  };
  changePageRef.current = changePage;

  const changeQuery = (text: string) => {
    setQuery(text);
    setSearchPage(0);
    setHovered(null);
    setContextMenu(null);
  };

  // 搜索词变化时：自动选中第一个筛选结果；清空搜索（或改词后无结果）则取消选中
  useEffect(() => {
    setSelectedKey(searching ? (visibleKeys[0] ?? null) : null);
    // 只在搜索词变化时重置，不随项目列表后台刷新重置用户的方向键选择
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  /** 该方向是否还有页可翻（滚轮 / 触控板手势与按钮共用） */
  const canPage = (direction: 1 | -1) => {
    const target = currentPage + direction;
    return target >= 0 && target < pageCount;
  };

  useEffect(() => {
    if (!pendingFocusRef.current) return;
    pendingFocusRef.current = false;
    searchInputRef.current?.focus();
  }, [query]);

  // 仅当启动台页面处于前台且聚焦时，PageUp / PageDown 才翻页
  const scope = useActionScope("launchpad");
  const scopeActiveRef = useRef(scope !== null);
  scopeActiveRef.current = scope !== null;

  // 焦点不在搜索框时直接敲字：自动填进搜索框并聚焦
  useEffect(() => {
    return attachTypeToSearch({
      isActive: () =>
        scopeActiveRef.current && !dragActiveRef.current && !pressCandidateRef.current,
      onSeed: (text) => {
        pendingFocusRef.current = true;
        setQuery((prev) => prev + text);
        setSearchPage(0);
        setHovered(null);
      },
      onFocusRequest: () => {
        searchInputRef.current?.focus();
      },
    });
  }, []);
  useActionHandler(
    "page.prev",
    () => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      changePage(currentPage - 1);
    },
    {
      scope,
      enabled: currentPage > 0,
    },
  );
  useActionHandler(
    "page.next",
    () => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      changePage(currentPage + 1);
    },
    {
      scope,
      enabled: currentPage < pageCount - 1,
    },
  );

  // 滚轮 / 触控板翻页：回调放 ref 里，监听器只在挂载时绑定一次
  const wheelCallbacksRef = useRef<WheelPagerCallbacks>({
    canPage: () => false,
    onPage: () => {},
  });
  wheelCallbacksRef.current = {
    canPage: (direction) => {
      if (dragActiveRef.current || pressCandidateRef.current) return false;
      const target = currentPage + direction;
      return target >= 0 && target < pageCount;
    },
    onPage: (direction) => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      // 竖向滚轮：离散翻页，页码变化后由同步 effect 播放滑动动画
      changePage(currentPage + direction);
    },
    onDrag: (offset) => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      // 横向触控板：页面条实时跟随手指位移（正 offset = 朝下一页，页面向左移动）
      setContextMenu(null);
      const width = widthRef.current;
      if (width <= 0) return;
      slideAnimRef.current?.stop();
      slideAnimRef.current = null;
      slideX.setValue(
        computeDragTranslateX(currentPageRef.current, width, pageCountRef.current, offset),
      );
    },
    onDragEnd: (direction, _offset) => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      const width = widthRef.current;
      if (width <= 0) return;
      if (direction === 0) {
        // 未达提交阈值或已到边界：回弹到当前页
        runSlide(-currentPageRef.current * width, SNAP_BACK_MS);
        return;
      }
      // 提交翻页：更新页码后由同步 effect 从当前拖拽位置继续滑到目标页
      changePageRef.current(currentPageRef.current + direction);
    },
  };
  useEffect(() => {
    return attachWheelPager(gridRef.current, {
      canPage: (direction) => wheelCallbacksRef.current.canPage(direction),
      onPage: (direction) => wheelCallbacksRef.current.onPage(direction),
      onDrag: (offset) => wheelCallbacksRef.current.onDrag?.(offset),
      onDragEnd: (direction, offset) => wheelCallbacksRef.current.onDragEnd?.(direction, offset),
    });
  }, []);

  /** 记录网格区域实际尺寸，用于响应式档位与滑动距离计算 */
  const handleGridLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setGridSize((prev) => {
      if (prev && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5) {
        return prev;
      }
      return { width, height };
    });
    // 布局变化后刷新网格与容器在窗口中的位置，供拖拽坐标换算使用
    refreshDragRects();
  };

  /** 点击项目：走原生「新建工作区」流程并预选该项目 */
  const openProject = (projectRef: ProjectRef) => {
    paseo.projects.ref(projectRef).open();
  };

  /** 图标格子点击打开：翻页手势刚结束时吞掉误触发的 click */
  const handleOpenFromCell = (projectRef: ProjectRef) => {
    if (suppressOpenRef.current) return;
    openProject(projectRef);
  };

  /** 执行项目右键菜单动作，失败时用 toast 提示 */
  const handleProjectMenuAction = (
    action: ProjectMenuAction,
    projectRef: ProjectRef,
    rootPath: string,
  ) => {
    setContextMenu(null);
    // 排序动作：复用拖拽的乐观顺序与保存流程，并把页面翻到图标新位置所在页
    if (action === "moveToFront" || action === "moveToEnd") {
      if (searchingRef.current) return;
      const order = effectiveOrderRef.current;
      const key = projectKey(projectRef);
      const from = order.indexOf(key);
      if (from < 0) return;
      const target = action === "moveToFront" ? 0 : order.length - 1;
      if (target === from) return;
      const next = moveItem(order, from, target);
      setPendingOrder(next);
      void persistOrder(next);
      if (pageSize > 0) changePageRef.current(Math.floor(target / pageSize));
      return;
    }
    // 新建工作区：与左键点击项目完全一致，走原生 open 流程
    if (action === "openNewWorkspace") {
      openProject(projectRef);
      return;
    }
    // 其余打开动作只剩系统文件管理器
    const host = desktopHost;
    if (!host) return;
    openProjectInFileManager(host, rootPath).catch(() => {
      toast.error(t("projectMenu.openInFileManagerFailed"));
    });
  };

  // 右键项目图标：任何项目都弹出菜单，仅文件管理器动作按桌面端本地主机条件隐藏
  useEffect(() => {
    return attachProjectContextMenu(gridRef.current, {
      onContextMenu: ({ x, y, projectKey: cellKey }) => {
        if (dragActiveRef.current) return false;
        // 以实际右键命中的格子为准，不能用方向键/悬停留下的当前选中项
        const projectRef = projectByKeyRef.current.get(cellKey);
        if (!projectRef) return false;
        const order = effectiveOrderRef.current;
        // 搜索态列表按匹配得分排序，自定义顺序不可见，因此不提供排序动作
        const orderIndex = searchingRef.current ? -1 : order.indexOf(projectKey(projectRef));
        const actions = resolveProjectMenuActions({
          hasDesktopHost: desktopHost !== null,
          localServerId,
          hostId: projectRef.hostId,
          orderIndex,
          orderCount: order.length,
        });
        if (actions.length === 0) return false;
        const rect = getClientRect(screenRef.current);
        if (!rect) return false;
        setContextMenu({
          projectRef,
          actions,
          x: x - rect.left,
          y: y - rect.top,
          bounds: { width: rect.width, height: rect.height },
        });
        return true;
      },
    });
  }, [desktopHost, localServerId]);

  // 右键菜单打开时按 Esc 关闭
  const contextMenuOpen = contextMenu !== null;
  useEffect(() => {
    if (!contextMenuOpen) return;
    return attachEscapeKey(() => true, () => setContextMenu(null));
  }, [contextMenuOpen]);

  // 拖拽中按 Esc 取消本次拖动（不保存顺序）
  const dragOpen = dragState !== null;
  useEffect(() => {
    if (!dragOpen) return;
    return attachEscapeKey(
      () => dragActiveRef.current,
      () => cancelDragRef.current(),
    );
  }, [dragOpen]);

  // 键盘导航回调放 ref 里，document 监听器只在挂载时绑定一次
  const navigationCallbacksRef = useRef<{
    onMove: (direction: GridDirection) => void;
    onConfirm: () => boolean;
  }>({
    onMove: () => {},
    onConfirm: () => false,
  });
  navigationCallbacksRef.current = {
    onMove: (direction) => {
      if (dragActiveRef.current || pressCandidateRef.current) return;
      const count = displayRefs.length;
      if (count === 0) return;
      const currentIndex = selectedKey ? visibleKeys.indexOf(selectedKey) : -1;
      // 首次按方向键时从当前页第一个项目开始选；否则按矩阵方向移动
      const nextIndex =
        currentIndex < 0
          ? Math.min(currentPage * pageSize, count - 1)
          : moveGridIndex(currentIndex, direction, tier.columns, count);
      const nextKey = visibleKeys[nextIndex];
      if (!nextKey || nextIndex === currentIndex) return;
      setSelectedKey(nextKey);
      // 选中项跨页时自动翻到对应页，并保留选中态
      const targetPage = Math.floor(nextIndex / pageSize);
      if (targetPage !== currentPage) {
        changePageRef.current(targetPage, { keepSelection: true });
      }
    },
    onConfirm: () => {
      if (dragActiveRef.current || pressCandidateRef.current) return false;
      if (!selectedRef) return false;
      openProject(selectedRef);
      return true;
    },
  };

  // 方向键切换选中项、回车打开选中项；焦点在搜索框时同样生效
  useEffect(() => {
    return attachNavigationKeys({
      isActive: () => scopeActiveRef.current,
      isSearchInputFocused: () => searchFocusedRef.current,
      onMove: (direction) => navigationCallbacksRef.current.onMove(direction),
      onConfirm: () => navigationCallbacksRef.current.onConfirm(),
    });
  }, []);

  // 多主机时给每个项目标注所属主机
  const showHosts = hosts.length > 1;
  const hostLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const host of hosts) map.set(host.serverId, host.label);
    return map;
  }, [hosts]);

  // 当前拖拽插入指示线的位置；拖拽结束后沿用最后一次位置做淡出动画
  const liveIndicator = dragState
    ? resolveInsertionLine(dragState.insertIndex, {
        page: currentPage,
        pageSize,
        columns: tier.columns,
        rows: tier.rows,
        count: displayRefs.length,
        pageWidth: gridWidth,
        cellWidth,
        cellHeight,
      })
    : null;
  if (liveIndicator) indicatorRef.current = liveIndicator;
  const indicator = liveIndicator ?? indicatorRef.current;

  return (
    <View ref={screenRef} style={styles.screen}>
      <View style={styles.header}>
        <View
          style={[
            styles.searchBox,
            { borderColor: searchFocused ? theme.colors.accent : theme.colors.border },
          ]}
        >
          <Icon name="Search" size={16} color={theme.colors.foregroundMuted} />
          <TextInput
            ref={searchInputRef}
            value={query}
            onChangeText={changeQuery}
            placeholder={t("search.placeholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel={t("search.inputLabel")}
            autoCorrect={false}
            autoCapitalize="none"
            onFocus={() => {
              searchFocusedRef.current = true;
              setSearchFocused(true);
            }}
            onBlur={() => {
              searchFocusedRef.current = false;
              setSearchFocused(false);
            }}
            style={styles.searchInput}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("search.clearLabel")}
              hitSlop={8}
              onPress={() => changeQuery("")}
            >
              <Icon name="X" size={16} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.count}>
          {searching
            ? t("search.results", { count: visibleRefs.length })
            : t("counts.projects", { count: totalCount })}
        </Text>
      </View>

      <View
        ref={gridRef}
        style={styles.grid}
        onLayout={handleGridLayout}
        {...touchPanResponder.panHandlers}
      >
        {totalCount === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{t("empty.noProjectsTitle")}</Text>
            <Text style={styles.emptyHint}>{t("empty.noProjectsHint")}</Text>
          </View>
        ) : visibleRefs.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{t("empty.noMatchesTitle")}</Text>
            <Text style={styles.emptyHint}>{t("empty.noMatchesHint")}</Text>
          </View>
        ) : gridWidth > 0 && gridHeight > 0 ? (
          // 所有页横向排成一条页面条，translateX 控制当前页；格子按槽位绝对定位
          <Animated.View
            style={[
              styles.strip,
              { width: gridWidth * pageCount, transform: [{ translateX: slideX }] },
            ]}
          >
            {displayRefs.map((ref, flatIndex) => {
              const pageIndex = Math.floor(flatIndex / pageSize);
              const withinPage = flatIndex - pageIndex * pageSize;
              const column = withinPage % tier.columns;
              const row = Math.floor(withinPage / tier.columns);
              const key = projectKey(ref);
              return (
                <ProjectCell
                  key={key}
                  projectRef={ref}
                  index={flatIndex}
                  theme={theme}
                  styles={styles}
                  iconSize={iconSize}
                  hostLabel={showHosts ? (hostLabels.get(ref.hostId) ?? ref.hostId) : null}
                  columns={tier.columns}
                  columnIndex={column}
                  gridWidth={gridWidth}
                  slotX={pageIndex * gridWidth + column * cellWidth}
                  slotY={row * cellHeight}
                  cellWidth={cellWidth}
                  cellHeight={cellHeight}
                  pageIndex={pageIndex}
                  selected={selectedKey === key}
                  dragging={dragState !== null && dragState.fromIndex === flatIndex}
                  landingHidden={animationsEnabled && landingGhost?.key === key}
                  animateLayout={animationsEnabled}
                  dragDisabled={searching || displayRefs.length <= 1}
                  onSelect={() => {
                    if (dragActiveRef.current) return;
                    setSelectedKey(key);
                  }}
                  onOpen={handleOpenFromCell}
                  onHover={(project) => {
                    if (dragActiveRef.current) return;
                    setHovered(project);
                  }}
                  onDragStart={handleDragStart}
                  onDragMove={handleDragMove}
                  onDragEnd={handleDragEnd}
                  onDragCancel={cancelDrag}
                  onPressActiveChange={handlePressActiveChange}
                  shaking={
                    animationsEnabled &&
                    dragState !== null &&
                    pageIndex === currentPage &&
                    dragState.fromIndex !== flatIndex
                  }
                  shakeDirection={flatIndex % 2 === 0 ? 1 : -1}
                  shakeValue={shakeValue}
                />
              );
            })}
            {animationsEnabled ? (
              <InsertionIndicator
                styles={styles}
                x={indicator?.x ?? 0}
                top={indicator?.top ?? 0}
                height={indicator?.height ?? 0}
                visible={dragState !== null && liveIndicator !== null}
                page={currentPage}
              />
            ) : liveIndicator ? (
              // 移动端不启用动画：静态显示当前插入位置
              <View
                pointerEvents="none"
                style={[
                  styles.insertIndicator,
                  {
                    height: liveIndicator.height,
                    transform: [
                      { translateX: liveIndicator.x },
                      { translateY: liveIndicator.top },
                    ],
                  },
                ]}
              />
            ) : null}
          </Animated.View>
        ) : null}
      </View>

      <View style={styles.footer}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.hint}>
          {hovered ? hovered.rootPath : t("footer.hint")}
        </Text>
        <View style={styles.pager}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("pager.previous")}
            disabled={currentPage <= 0}
            onPress={() => changePage(currentPage - 1)}
            style={[styles.pageButton, currentPage <= 0 && styles.pageButtonDisabled]}
          >
            <Icon name="ChevronLeft" size={18} color={theme.colors.foreground} />
          </Pressable>
          <View style={styles.dots}>
            {pages.map((_, index) => (
              <Pressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={t("pager.page", { page: index + 1 })}
                hitSlop={6}
                onPress={() => changePage(index)}
              >
                <View style={[styles.dot, index === currentPage && styles.dotActive]} />
              </Pressable>
            ))}
          </View>
          <Text style={styles.pageLabel}>
            {t("pager.indicator", {
              page: pageCount > 0 ? currentPage + 1 : 0,
              pageCount,
            })}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("pager.next")}
            disabled={currentPage >= pageCount - 1}
            onPress={() => changePage(currentPage + 1)}
            style={[
              styles.pageButton,
              currentPage >= pageCount - 1 && styles.pageButtonDisabled,
            ]}
          >
            <Icon name="ChevronRight" size={18} color={theme.colors.foreground} />
          </Pressable>
        </View>
      </View>
      {contextMenu ? (
        <ProjectContextMenu
          menu={contextMenu}
          theme={theme}
          styles={styles}
          onClose={() => setContextMenu(null)}
          onAction={handleProjectMenuAction}
        />
      ) : null}
      {dragState && cellWidth > 0 ? (
        <DragGhost
          projectRef={dragState.projectRef}
          styles={styles}
          iconSize={iconSize}
          cellWidth={cellWidth}
          x={dragState.localX}
          y={dragState.localY}
          animated={animationsEnabled}
        />
      ) : null}
      {animationsEnabled && landingGhost ? (
        <LandingGhost
          projectRef={landingGhost.projectRef}
          styles={styles}
          iconSize={iconSize}
          cellWidth={landingGhost.cellWidth}
          fromX={landingGhost.fromX}
          fromY={landingGhost.fromY}
          toX={landingGhost.toX}
          toY={landingGhost.toY}
          onDone={() => {
            setLandingGhost((current) => (current === landingGhost ? null : current));
          }}
        />
      ) : null}
    </View>
  );
}
