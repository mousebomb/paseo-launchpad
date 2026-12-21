import type { PluginProjectSnapshot, PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps, ProjectRef } from "@getpaseo/plugin/client";
import {
  useActionHandler,
  useActionScope,
  useHosts,
  usePaseo,
  useProject,
  useProjects,
} from "@getpaseo/plugin/client";
import { Icon, ProjectIcon, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  PAGE_SIZE,
  chunkPages,
  clampPage,
  layoutPage,
  matchesProject,
} from "../shared/grid";

/** 鼠标悬停时在底部显示的当前项目信息 */
interface HoveredProject {
  displayName: string;
  rootPath: string;
}

/** 单元格样式：每个格子占 1/6 宽、1/4 高，空位也保留占位以保证位置稳定 */
function buildStyles(theme: PluginTheme, compact: boolean, iconSize: number) {
  const baseFont = theme.fontSize?.base ?? 14;
  const iconBox = iconSize + 24;
  return {
    screen: {
      flex: 1,
      backgroundColor: theme.colors.surface0,
      paddingHorizontal: compact ? 12 : 24,
      paddingTop: compact ? 12 : 20,
      paddingBottom: compact ? 8 : 16,
    },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      gap: 12,
      marginBottom: compact ? 8 : 16,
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
    },
    count: {
      color: theme.colors.foregroundMuted,
      fontSize: baseFont - 1,
    },
    grid: {
      flex: 1,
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
      paddingHorizontal: 4,
      paddingVertical: 4,
      borderRadius: 16,
      gap: compact ? 6 : 10,
    },
    cellActive: {
      backgroundColor: theme.colors.surface1,
    },
    iconBox: {
      width: iconBox,
      height: iconBox,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    name: {
      alignSelf: "stretch" as const,
      textAlign: "center" as const,
      color: theme.colors.foreground,
      fontSize: baseFont,
      fontWeight: "500" as const,
      lineHeight: baseFont + 6,
    },
    hostLabel: {
      alignSelf: "stretch" as const,
      textAlign: "center" as const,
      color: theme.colors.foregroundMuted,
      fontSize: Math.max(baseFont - 3, 10),
      lineHeight: Math.max(baseFont - 1, 12),
    },
    empty: {
      flex: 1,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      gap: 8,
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
      gap: 16,
      paddingTop: compact ? 8 : 12,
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
      gap: compact ? 8 : 12,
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
      minWidth: compact ? 0 : 84,
      textAlign: "center" as const,
    },
  };
}

type LaunchpadStyles = ReturnType<typeof buildStyles>;

/** 单个项目格子：读取项目快照并渲染大图标 + 名称 */
function ProjectCell({
  projectRef,
  theme,
  styles,
  iconSize,
  hostLabel,
  onOpen,
  onHover,
}: {
  projectRef: ProjectRef;
  theme: PluginTheme;
  styles: LaunchpadStyles;
  iconSize: number;
  hostLabel: string | null;
  onOpen: (projectRef: ProjectRef) => void;
  onHover: (project: HoveredProject | null) => void;
}) {
  const project = useProject(projectRef);
  const [active, setActive] = useState(false);

  // 项目快照可能暂时缺失（例如刚移除），保留空位避免布局跳动
  if (!project) {
    return <View style={styles.cell} />;
  }

  const activate = () => {
    setActive(true);
    onHover(project);
  };
  const deactivate = () => {
    setActive(false);
    onHover(null);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`打开 ${project.displayName}，新建工作区`}
      onPress={() => onOpen(projectRef)}
      onHoverIn={activate}
      onHoverOut={deactivate}
      onFocus={activate}
      onBlur={deactivate}
      style={[styles.cell, active && styles.cellActive]}
    >
      <View style={styles.iconBox}>
        <ProjectIcon project={projectRef} size={iconSize} displayName={project.displayName} />
      </View>
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.name}>
        {project.displayName}
      </Text>
      {hostLabel ? (
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.hostLabel}>
          {hostLabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * 启动台整页：搜索 + 固定 6 × 4 分页网格 + 翻页栏。
 * 顺序完全沿用 Paseo 原生项目列表顺序（即添加时间，旧 → 新），不做二次排序。
 */
export function LaunchpadScreen({ theme, layout }: PluginScreenProps) {
  const paseo = usePaseo();
  const hosts = useHosts();
  const compact = layout.compact;
  const iconSize = compact ? 56 : 80;
  const styles = useMemo(() => buildStyles(theme, compact, iconSize), [theme, compact, iconSize]);

  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [searchPage, setSearchPage] = useState(0);
  const [hovered, setHovered] = useState<HoveredProject | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);

  const searching = query.trim().length > 0;

  // 全量项目：用于总数与空状态判断
  const allRefs = useProjects();
  // 搜索时按显示名或路径过滤；不搜索时直接复用全量列表
  const searchQuery = useMemo(
    () => ({
      where: (project: PluginProjectSnapshot) => matchesProject(project, query),
    }),
    [query],
  );
  const visibleRefs = useProjects(searching ? searchQuery : undefined);

  // 每页固定 24 个；分页结果保持原生顺序
  const pages = useMemo(() => chunkPages(visibleRefs, PAGE_SIZE), [visibleRefs]);
  const pageCount = pages.length;
  const currentPage = clampPage(searching ? searchPage : page, pageCount);
  const rows = useMemo(() => layoutPage(pages[currentPage] ?? []), [pages, currentPage]);

  const totalCount = allRefs.length;

  /** 切换页码：搜索态用独立的页码，清空搜索后回到原来的页码 */
  const changePage = (next: number) => {
    const clamped = clampPage(next, pageCount);
    if (searching) {
      setSearchPage(clamped);
    } else {
      setPage(clamped);
    }
    setHovered(null);
  };

  const changeQuery = (text: string) => {
    setQuery(text);
    setSearchPage(0);
    setHovered(null);
  };

  // 仅当启动台页面处于前台且聚焦时，PageUp / PageDown 才翻页
  const scope = useActionScope("launchpad");
  useActionHandler("page.prev", () => changePage(currentPage - 1), {
    scope,
    enabled: !searching && currentPage > 0,
  });
  useActionHandler("page.next", () => changePage(currentPage + 1), {
    scope,
    enabled: !searching && currentPage < pageCount - 1,
  });

  /** 点击项目：走原生「新建工作区」流程并预选该项目 */
  const openProject = (projectRef: ProjectRef) => {
    paseo.projects.ref(projectRef).open();
  };

  // 多主机时给每个项目标注所属主机
  const showHosts = hosts.length > 1;
  const hostLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const host of hosts) map.set(host.serverId, host.label);
    return map;
  }, [hosts]);

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View
          style={[
            styles.searchBox,
            { borderColor: searchFocused ? theme.colors.accent : theme.colors.border },
          ]}
        >
          <Icon name="Search" size={16} color={theme.colors.foregroundMuted} />
          <TextInput
            value={query}
            onChangeText={changeQuery}
            placeholder="搜索项目名称或路径…"
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel="搜索项目"
            autoCorrect={false}
            autoCapitalize="none"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            style={styles.searchInput}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清除搜索"
              hitSlop={8}
              onPress={() => changeQuery("")}
            >
              <Icon name="X" size={16} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.count}>
          {searching ? `找到 ${visibleRefs.length} 个` : `共 ${totalCount} 个项目`}
        </Text>
      </View>

      <View style={styles.grid}>
        {totalCount === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>还没有项目</Text>
            <Text style={styles.emptyHint}>先在 Paseo 里添加项目，它们会按添加时间出现在这里。</Text>
          </View>
        ) : visibleRefs.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>没有匹配的项目</Text>
            <Text style={styles.emptyHint}>换个关键词，或清除搜索回到全部项目。</Text>
          </View>
        ) : (
          rows.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.row}>
              {row.map((ref, colIndex) =>
                ref ? (
                  <ProjectCell
                    key={`${ref.hostId}:${ref.id}`}
                    projectRef={ref}
                    theme={theme}
                    styles={styles}
                    iconSize={iconSize}
                    hostLabel={showHosts ? (hostLabels.get(ref.hostId) ?? ref.hostId) : null}
                    onOpen={openProject}
                    onHover={setHovered}
                  />
                ) : (
                  <View key={colIndex} style={styles.cell} />
                ),
              )}
            </View>
          ))
        )}
      </View>

      <View style={styles.footer}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.hint}>
          {hovered
            ? hovered.rootPath
            : "点击项目进入新建工作区 · PageUp / PageDown 翻页"}
        </Text>
        <View style={styles.pager}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="上一页"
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
                accessibilityLabel={`第 ${index + 1} 页`}
                hitSlop={6}
                onPress={() => changePage(index)}
              >
                <View style={[styles.dot, index === currentPage && styles.dotActive]} />
              </Pressable>
            ))}
          </View>
          <Text style={styles.pageLabel}>
            {pageCount > 0 ? `第 ${currentPage + 1} / ${pageCount} 页` : "第 0 / 0 页"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="下一页"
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
    </View>
  );
}
