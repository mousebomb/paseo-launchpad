import type { PluginProjectSnapshot, PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps, ProjectRef } from "@getpaseo/plugin/client";
import {
  useActionHandler,
  useActionScope,
  useHosts,
  usePaseo,
  useProject,
  useProjects,
  useTranslation,
} from "@getpaseo/plugin/client";
import { translations } from "./i18n";
import { Icon, ProjectIcon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Animated, Easing, PanResponder, Pressable, Text, View } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import { computeMenuPlacement, resolveProjectMenuActions } from "../shared/context-menu";
import type { ProjectMenuAction } from "../shared/context-menu";
import {
  getDesktopHost,
  openProjectInFileManager,
  openProjectInNewWindow,
  readLocalServerId,
} from "./desktop";
import {
  LAYOUT_TIERS,
  MOBILE_TIER,
  chunkPages,
  clampPage,
  layoutPage,
  resolveLayoutTier,
} from "../shared/grid";
import { compareProjectsForQuery, scoreProject } from "../shared/fuzzy";
import type { LayoutTier } from "../shared/grid";
import { projectIconRadius } from "../shared/icon";
import type { WheelPagerCallbacks } from "../shared/wheel-pager";
import { computeDragTranslateX, computeOverlayShift } from "../shared/slide";
import { resolveSwipeAxis, resolveSwipeDirection, swipeDragOffset } from "../shared/swipe";
import type { SwipeAxis } from "../shared/swipe";
import { moveGridIndex } from "../shared/navigation";
import type { GridDirection } from "../shared/navigation";
import {
  attachEscapeKey,
  attachNavigationKeys,
  attachProjectContextMenu,
  attachTypeToSearch,
  attachWheelPager,
  getClientRect,
  getTextContentWidth,
  isTextTruncated,
} from "./web";

/** 翻页滑动动画时长（ms） */
const PAGE_SLIDE_MS = 280;
/** 松手回弹动画时长（ms） */
const SNAP_BACK_MS = 200;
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
    },
    strip: {
      flexDirection: "row" as const,
      height: "100%" as const,
    },
    page: {
      height: "100%" as const,
    },
    row: {
      flex: 1,
      flexDirection: "row" as const,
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
    // 图标裁切容器：与 Paseo 官方一致，圆角取图标边长的 25%
    iconClip: {
      width: tier.iconSize,
      height: tier.iconSize,
      borderRadius: projectIconRadius(tier.iconSize),
      overflow: "hidden" as const,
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

/** 单个项目格子：读取项目快照并渲染大图标 + 名称 */
function ProjectCell({
  projectRef,
  theme,
  styles,
  iconSize,
  hostLabel,
  columns,
  columnIndex,
  gridWidth,
  selected,
  onSelect,
  onOpen,
  onHover,
}: {
  projectRef: ProjectRef;
  theme: PluginTheme;
  styles: LaunchpadStyles;
  iconSize: number;
  hostLabel: string | null;
  /** 当前档位列数、本格列索引与网格总宽度，用于把靠边标题胶囊夹回屏幕内 */
  columns: number;
  columnIndex: number;
  gridWidth: number;
  /** 是否当前选中（鼠标悬停或键盘方向键选中） */
  selected: boolean;
  onSelect: () => void;
  onOpen: (projectRef: ProjectRef) => void;
  onHover: (project: HoveredProject | null) => void;
}) {
  const { t } = useTranslation(translations);
  const project = useProject(projectRef);
  // 项目名被省略号截断时，选中/悬停显示完整标题浮层；null 表示当前不显示
  const [overlayShift, setOverlayShift] = useState<number | null>(null);
  const nameRef = useRef<ComponentRef<typeof Text>>(null);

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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("project.openLabel", { project: project.displayName })}
      onPress={() => onOpen(projectRef)}
      onHoverIn={onSelect}
      onFocus={onSelect}
      style={[styles.cell, selected && styles.cellActive, showFullTitle && styles.cellRaised]}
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
  onAction: (action: ProjectMenuAction, rootPath: string) => void;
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
            action === "openInNewWindow"
              ? t("projectMenu.openInNewWindow")
              : t("projectMenu.openInFileManager");
          const iconName = action === "openInNewWindow" ? "ExternalLink" : "FolderOpen";
          return (
            <Pressable
              key={action}
              accessibilityRole="menuitem"
              accessibilityLabel={label}
              onHoverIn={() => setActiveAction(action)}
              onHoverOut={() =>
                setActiveAction((current) => (current === action ? null : current))
              }
              onPress={() => onAction(action, project.rootPath)}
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

/**
 * 启动台整页：搜索 + 响应式分页网格 + 翻页栏。
 * 所有页横向排成一条「页面条」，翻页时整条页面滑动；
 * 触控板横向手势时页面条实时跟手位移，松手再决定提交翻页或回弹。
 * 顺序完全沿用 Paseo 原生项目列表顺序（即添加时间，旧 → 新），不做二次排序。
 */
export function LaunchpadScreen({ theme, layout }: PluginScreenProps) {
  const { t } = useTranslation(translations);
  const paseo = usePaseo();
  const hosts = useHosts();
  const compact = layout.compact;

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
  // 可见项目的唯一 key 列表，与当前分页一一对应，用于键盘选中定位
  const visibleKeys = useMemo(() => visibleRefs.map(projectKey), [visibleRefs]);
  const selectedIndex = selectedKey ? visibleKeys.indexOf(selectedKey) : -1;
  const selectedRef = selectedIndex >= 0 ? visibleRefs[selectedIndex] : null;
  // 右键菜单监听在 effect 中绑定，通过 ref 读取最新的选中项目
  const selectedRefRef = useRef<ProjectRef | null>(null);
  selectedRefRef.current = selectedRef;

  // 根据网格区域实际宽高选择响应式档位；首次测量前按平台给默认档位
  const tier = useMemo<LayoutTier>(() => {
    if (gridSize) return resolveLayoutTier(gridSize.width, gridSize.height);
    return compact ? MOBILE_TIER : LAYOUT_TIERS[0];
  }, [gridSize, compact]);
  const pageSize = tier.columns * tier.rows;
  const iconSize = tier.iconSize;
  const styles = useMemo(() => buildStyles(theme, compact, tier), [theme, compact, tier]);
  const gridWidth = gridSize?.width ?? 0;

  // 每页项目数随档位变化；分页结果保持原生顺序
  const pages = useMemo(() => chunkPages(visibleRefs, pageSize), [visibleRefs, pageSize]);
  const pageCount = pages.length;
  const currentPage = clampPage(searching ? searchPage : page, pageCount);
  // 每页的固定格子布局；页数、行列数变化时才重算
  const pageGrids = useMemo(
    () => pages.map((pageRefs) => layoutPage(pageRefs, tier.columns, tier.rows)),
    [pages, tier.columns, tier.rows],
  );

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
  // 仅移动超过死区且判定出主导轴后才抢占 responder，普通点击项目卡片不受影响。
  const touchPanResponder = useMemo(() => {
    const shouldClaim = (
      _event: unknown,
      gesture: { dx: number; dy: number },
    ): boolean => {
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

  // 卸载时停止未完成的滑动动画
  useEffect(() => {
    return () => {
      slideAnimRef.current?.stop();
    };
  }, []);

  // 窗口尺寸变化导致档位切换时：回到第一页并立即对齐页面条（不播放滑回第 0 页的动画）
  const tierId = tier.id;
  useEffect(() => {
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
      isActive: () => scopeActiveRef.current,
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
  useActionHandler("page.prev", () => changePage(currentPage - 1), {
    scope,
    enabled: currentPage > 0,
  });
  useActionHandler("page.next", () => changePage(currentPage + 1), {
    scope,
    enabled: currentPage < pageCount - 1,
  });

  // 滚轮 / 触控板翻页：回调放 ref 里，监听器只在挂载时绑定一次
  const wheelCallbacksRef = useRef<WheelPagerCallbacks>({
    canPage: () => false,
    onPage: () => {},
  });
  wheelCallbacksRef.current = {
    canPage: (direction) => {
      const target = currentPage + direction;
      return target >= 0 && target < pageCount;
    },
    onPage: (direction) => {
      // 竖向滚轮：离散翻页，页码变化后由同步 effect 播放滑动动画
      changePage(currentPage + direction);
    },
    onDrag: (offset) => {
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
  };

  /** 点击项目：走原生「新建工作区」流程并预选该项目 */
  const openProject = (projectRef: ProjectRef) => {
    paseo.projects.ref(projectRef).open();
  };

  /** 执行项目右键菜单动作，失败时用 toast 提示 */
  const handleProjectMenuAction = (action: ProjectMenuAction, rootPath: string) => {
    setContextMenu(null);
    const host = desktopHost;
    if (!host) return;
    const run =
      action === "openInNewWindow"
        ? openProjectInNewWindow(host, rootPath)
        : openProjectInFileManager(host, rootPath);
    run.catch(() => {
      toast.error(
        action === "openInNewWindow"
          ? t("projectMenu.openInNewWindowFailed")
          : t("projectMenu.openInFileManagerFailed"),
      );
    });
  };

  // 右键项目图标：仅桌面端且项目属于本地主机时弹出菜单，否则不接管默认右键
  useEffect(() => {
    return attachProjectContextMenu(gridRef.current, {
      onContextMenu: ({ x, y }) => {
        const projectRef = selectedRefRef.current;
        if (!projectRef) return false;
        const actions = resolveProjectMenuActions({
          hasDesktopHost: desktopHost !== null,
          localServerId,
          hostId: projectRef.hostId,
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
      const count = visibleRefs.length;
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
        ) : gridWidth > 0 ? (
          // 所有页横向排成一条页面条，translateX 控制当前页
          <Animated.View
            style={[
              styles.strip,
              { width: gridWidth * pageCount, transform: [{ translateX: slideX }] },
            ]}
          >
            {pageGrids.map((gridRows, pageIndex) => (
              <View key={pageIndex} style={[styles.page, { width: gridWidth }]}>
                {gridRows.map((row, rowIndex) => (
                  <View key={rowIndex} style={styles.row}>
                    {row.map((ref, colIndex) =>
                      ref ? (
                        <ProjectCell
                          key={projectKey(ref)}
                          projectRef={ref}
                          theme={theme}
                          styles={styles}
                          iconSize={iconSize}
                          hostLabel={showHosts ? (hostLabels.get(ref.hostId) ?? ref.hostId) : null}
                          columns={tier.columns}
                          columnIndex={colIndex}
                          gridWidth={gridWidth}
                          selected={selectedKey === projectKey(ref)}
                          onSelect={() => setSelectedKey(projectKey(ref))}
                          onOpen={openProject}
                          onHover={setHovered}
                        />
                      ) : (
                        <View key={colIndex} style={styles.cell} />
                      ),
                    )}
                  </View>
                ))}
              </View>
            ))}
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
    </View>
  );
}
