// Source of the process a WezTerm "shell" runs inside the daemon PTY (node -e <source> -- sock paneId fastMs slowMs fastWindowMs).
// It mirrors one WezTerm pane: redraws get-text onto the alternate screen, forwards keystrokes through send-text.
// Plain string, no template interpolation — it must stay free of backticks and dollar-braces.
export const WEZTERM_BRIDGE_SOURCE = `
const { spawn } = require("child_process");
const [sock, paneId, fastMs, slowMs, fastWindowMs] = process.argv.slice(1);
const env = { ...process.env, WEZTERM_UNIX_SOCKET: sock };
const base = ["cli", "--no-auto-start"];
const out = (s) => process.stdout.write(s);

function run(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn("wezterm", base.concat(args), { env, stdio: ["pipe", "pipe", "pipe"] });
    const chunks = [];
    let err = "";
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(Buffer.concat(chunks).toString("utf8")) : reject(new Error(err.trim() || ("exit " + code))));
    child.stdin.on("error", () => {});
    child.stdin.end(input || undefined);
  });
}

let closed = false;
function shutdown(message) {
  if (closed) return;
  closed = true;
  out("\\x1b[?25h\\x1b[?1049l");
  if (message) out(message + "\\r\\n");
  process.exit(0);
}

let sendChain = Promise.resolve();
let lastActivity = Date.now();
function forward(data) {
  lastActivity = Date.now();
  sendChain = sendChain
    .then(() => run(["send-text", "--pane-id", paneId, "--no-paste"], data))
    .catch(() => {});
}

let lastFrame = "";
async function draw() {
  const [listJson, text] = await Promise.all([
    run(["list", "--format", "json"]),
    run(["get-text", "--pane-id", paneId, "--escapes"])
  ]);
  const pane = JSON.parse(listJson).find((p) => String(p.pane_id) === paneId);
  if (!pane) throw new Error("pane closed");
  const lines = text.split("\\n").map((l) => l.replace(/\\r$/, "")).slice(0, pane.size.rows);
  let frame = "\\x1b[?25l";
  lines.forEach((line, i) => { frame += "\\x1b[" + (i + 1) + ";1H" + line + "\\x1b[0m\\x1b[K"; });
  frame += "\\x1b[" + (lines.length + 1) + ";1H\\x1b[J";
  frame += "\\x1b[" + (pane.cursor_y + 1) + ";" + (pane.cursor_x + 1) + "H";
  if (pane.cursor_visibility === "Visible") frame += "\\x1b[?25h";
  if (frame === lastFrame) return false;
  lastFrame = frame;
  out(frame);
  return true;
}

async function loop() {
  let failures = 0;
  while (!closed) {
    let changed = false;
    try {
      changed = await draw();
      failures = 0;
    } catch (e) {
      if (String(e.message).includes("pane")) return shutdown("[WezTerm pane " + paneId + " is gone]");
      if (/ENOENT/.test(String(e.message))) return shutdown("[wezterm command not found]");
      // a busy GUI recovers; a dead one does not
      if (++failures >= 25) return shutdown("[WezTerm window is no longer reachable]");
    }
    if (changed) lastActivity = Date.now();
    const fast = Date.now() - lastActivity < Number(fastWindowMs);
    await new Promise((r) => setTimeout(r, Number(fast ? fastMs : slowMs)));
  }
}

out("\\x1b[?1049h");
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on("data", forward);
process.stdin.on("end", () => shutdown());
process.on("SIGHUP", () => shutdown());
process.on("SIGTERM", () => shutdown());
loop();
`;
