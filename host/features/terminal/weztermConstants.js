// Shell ids of a WezTerm pane look like "wezterm:<guiPid>:<paneId>" — pane ids are only unique per GUI process.
export const WEZTERM_SHELL_RE = /^wezterm:(\d+):(\d+)$/;
export const WEZTERM_BIN = "wezterm";
export const WEZTERM_SOCK_PREFIX = "gui-sock-";
export const WEZTERM_CLI_TIMEOUT_MS = 3000;
export const WEZTERM_LIST_MAX_BYTES = 4 * 1024 * 1024;
export const WEZTERM_PANE_LIMIT = 100;
export const WEZTERM_LABEL_TITLE_MAX = 30;
// Redraw cadence of the bridge: fast right after input/change, slow when the pane is idle.
export const WEZTERM_POLL_FAST_MS = 80;
export const WEZTERM_POLL_SLOW_MS = 400;
export const WEZTERM_FAST_WINDOW_MS = 2000;
