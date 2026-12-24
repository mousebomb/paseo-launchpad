# Launchpad

Launchpad is a full-screen project launcher for Paseo, modeled after the macOS Launchpad. It shows every Paseo project as a large icon in a fixed grid and opens Paseo's native new-workspace flow when you pick a project.

## How it works

Projects appear in the order they were added to Paseo by default, and you can drag icons to reorder them: with a mouse or pen, moving 5px after pressing an icon enters drag mode immediately, or long-press an icon for 0.3 seconds; on touch screens, long-press an icon for 0.3 seconds to enter drag mode (the icon lifts and other icons wiggle), then drag to reorder; dragging to the left or right edge turns the page. Releasing in place only exits drag mode and does not open the project. On web and desktop, mouse drags never slide the whole page; page turning uses the wheel, trackpad, buttons, or keyboard. The order is saved in host-level plugin settings and shared by desktop, web, and mobile clients of the same host. Wide windows show seven columns and five rows per page; smaller windows and phone-sized layouts use fewer, smaller cells. Pages never scroll: use the footer arrows, page dots, `PageUp` / `PageDown`, the mouse wheel, a two-finger trackpad swipe, or a touch swipe to change pages. On touch screens, a horizontal drag moves the page strip with your finger and commits or snaps back on release; a vertical swipe flips pages on release. Arrow keys move the selection across the grid and `Enter` opens the selected project. Typing while focus is outside the search field moves focus to search. Search matches project names and root paths using Paseo's fuzzy ranking and selects the first match; dragging is disabled while searching.

Right-clicking a project icon opens a small menu with a new-workspace action (equivalent to left-clicking the project), two ordering actions (move to front, move to end), and — only in the desktop app for projects on the local Paseo daemon — an open-in-file-manager action. The action that would not change the order is hidden when the project is already first or last; both ordering actions are hidden while searching. Choosing one moves the project to the first or last position in the saved order and turns to the page containing its new position. The menu closes when you click elsewhere, press `Escape`, turn pages, or swipe. Projects on remote hosts and the web still get the menu with the file-manager action hidden; native mobile has no right-click event.

Launchpad is available from the sidebar, the `Cmd+Shift+L` (`Mod+Shift+L`) shortcut, and the `⌘K` command center.

## Requirements and setup

Requires Paseo 0.22.1 or later. No extra setup, accounts, API keys, or external tools are needed.

## Data access and permissions

Launchpad reads the local project list that Paseo has already loaded: each project's display name, root path, configured icon, and host label when multiple hosts are connected. It does not read workspace files, credentials, or settings. When you drag to reorder, the plugin stores a list of project identifiers (no paths or file contents) in a host-level plugin settings document on your Paseo daemon, readable and live-synced by clients authorized to connect to that host. Choosing a project calls Paseo's native action to open the new-workspace flow for that project. The right-click menu appears for all project icons. It asks the desktop app for the local daemon ID only to decide whether to offer the file-manager action, which hands the folder path to the system file manager; that action is available only in the desktop app for projects on the local Paseo daemon. The new-workspace action reuses the same native project-open flow as left-clicking. The plugin makes no network requests and does not download or install software.

## Limitations

Launchpad is a launcher view; the workspace itself is created by Paseo. Grid density changes only at responsive tier thresholds, and project icons are shown at up to 80 px, so low-resolution images may look soft. Drag reordering is unavailable while searching, and the right-click ordering actions are hidden there as well; search results always stay in match-score order. The file-manager action in the right-click menu relies on the desktop app's existing file-manager bridge and is available only in the desktop app for local-host projects; the other menu actions work for all projects.
