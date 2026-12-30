import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  WEZTERM_SHELL_RE, WEZTERM_BIN, WEZTERM_SOCK_PREFIX, WEZTERM_CLI_TIMEOUT_MS, WEZTERM_LIST_MAX_BYTES,
  WEZTERM_PANE_LIMIT, WEZTERM_LABEL_TITLE_MAX, WEZTERM_POLL_FAST_MS, WEZTERM_POLL_SLOW_MS, WEZTERM_FAST_WINDOW_MS
} from "./weztermConstants.js";
import { WEZTERM_BRIDGE_SOURCE } from "./weztermBridgeSource.js";

// Where a running WezTerm GUI publishes its control socket. Windows uses named pipes — not supported.
function socketDirs() {
  if (process.platform === "linux") {
    const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${os.userInfo().uid}`;
    return [path.join(runtime, "wezterm")];
  }
  if (process.platform === "darwin") return [path.join(os.homedir(), ".local", "share", "wezterm")];
  return [];
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// Live GUI sockets: [{ pid, sock }]. A stale socket file of a dead GUI is skipped.
export function listGuiSockets() {
  const found = [];
  for (const dir of socketDirs()) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!name.startsWith(WEZTERM_SOCK_PREFIX)) continue;
      const pid = Number(name.slice(WEZTERM_SOCK_PREFIX.length));
      if (Number.isInteger(pid) && isAlive(pid)) found.push({ pid, sock: path.join(dir, name) });
    }
  }
  return found;
}

function cli(sock, args) {
  return new Promise((resolve, reject) => {
    execFile(WEZTERM_BIN, ["cli", "--no-auto-start", ...args], {
      env: { ...process.env, WEZTERM_UNIX_SOCKET: sock },
      timeout: WEZTERM_CLI_TIMEOUT_MS,
      maxBuffer: WEZTERM_LIST_MAX_BYTES
    }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

export function paneLabel(pane) {
  const title = String(pane.title || "").trim();
  const shown = title.length > WEZTERM_LABEL_TITLE_MAX ? `${title.slice(0, WEZTERM_LABEL_TITLE_MAX - 1)}\u2026` : title;
  return `WezTerm #${pane.pane_id}${shown ? ` \u00b7 ${shown}` : ""} (${pane.size.cols}\u00d7${pane.size.rows})`;
}

// Pure: `wezterm cli list --format json` output of one GUI -> shell options.
export function parsePanes(json, guiPid) {
  const rows = JSON.parse(json);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((p) => Number.isInteger(p?.pane_id) && p?.size?.cols > 0 && p?.size?.rows > 0)
    .map((p) => ({ id: `wezterm:${guiPid}:${p.pane_id}`, label: paneLabel(p), cwd: p.cwd || null }));
}

// Every pane of every running WezTerm GUI. Missing wezterm / no GUI is "none", not an error.
export async function listWeztermPanes() {
  const lists = await Promise.all(listGuiSockets().map(async ({ pid, sock }) => {
    try { return parsePanes(await cli(sock, ["list", "--format", "json"]), pid); } catch { return []; }
  }));
  return lists.flat().slice(0, WEZTERM_PANE_LIMIT);
}

// shellId -> the PTY command that bridges that pane; null when it is not a WezTerm id.
export function resolveWeztermShell(shellId) {
  const match = typeof shellId === "string" ? WEZTERM_SHELL_RE.exec(shellId) : null;
  if (!match) return null;
  const [, pid, paneId] = match;
  const live = listGuiSockets().find((g) => g.pid === Number(pid));
  if (!live) throw new Error("WezTerm window is no longer running");
  return {
    id: shellId,
    label: `WezTerm #${paneId}`,
    path: process.execPath,
    args: ["-e", WEZTERM_BRIDGE_SOURCE, "--", live.sock, paneId, WEZTERM_POLL_FAST_MS, WEZTERM_POLL_SLOW_MS, WEZTERM_FAST_WINDOW_MS].map(String)
  };
}
