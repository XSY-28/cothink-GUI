import { relative, isAbsolute } from "node:path";
import { spawn } from "node:child_process";

const maxBodyBytes = 1024 * 1024;
export const maxSseClients = 32;
export const maxConcurrentUploads = 16;

export const actions = new Set([
  "material.begin", "material.cancel", "project.materials", "project.material.import",
  "oauth.start", "oauth.query", "oauth.respond", "oauth.cancel", "oauth.open", "settings.localSkills", "settings.inspectExecution",
  "home.draft", "home.reserve", "home.transfer", "home.clearReservation",
  "session.create", "session.fork", "session.archive", "session.pin", "session.close", "session.delete", "session.name", "session.draft", "session.mode",
  "session.team", "session.thinking", "session.view", "team.save", "team.update", "team.remove",
  "workspace.create", "workspace.update", "workspace.delete", "workspace.bind", "workspace.rebind", "workspace.rebind.query",
  "provider.save", "provider.remove", "provider.inspectMetadata", "settings.work", "settings.builtinSkills", "releaseNotes.ack", "project.inspect", "project.browse", "project.mkdir", "project.prepare",
  "extension.commands", "extension.command", "extension.reload", "extension.respond",
  "context.organize", "task.submit", "task.continuePrepared", "task.confirmWork", "task.inspectContinuation", "task.continueWork", "work.exportDraft", "task.cancel", "task.reveal", "updates.check", "updates.configure",
]);

export const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
};

export const fail = (status, message) => Object.assign(new Error(message), { status });

export const inside = (root, path) => {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\"));
};

export function openBrowser(url) {
  // Argument arrays avoid a shell on every platform. cmd/start is deliberately unused.
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "rundll32.exe" : "xdg-open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  return new Promise((yes, no) => {
    const child = spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true });
    child.once("error", () => no(Error("无法打开浏览器，请使用本次启动链接手动打开。")));
    child.once("spawn", () => { child.unref(); yes(); });
  });
}

export async function jsonBody(req) {
  if (!/^application\/json\s*(?:;\s*charset=utf-8\s*)?$/i.test(req.headers["content-type"] ?? ""))
    throw fail(415, "变更接口要求 application/json。");
  const length = req.headers["content-length"];
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes))
    throw fail(413, "JSON 请求超过 1 MiB。");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw fail(413, "JSON 请求超过 1 MiB。");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw fail(400, "JSON 格式无效。"); }
}

export function query(url, names, required = names) {
  for (const key of url.searchParams.keys())
    if (!names.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw fail(400, "查询参数无效。");
  for (const key of required)
    if (!url.searchParams.get(key)) throw fail(400, "缺少查询参数。");
}

export function pageNumber(value, fallback, positive = false) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || (positive && Number(value) === 0))
    throw fail(400, "分页参数无效。");
  return Number(value);
}

const conflictCodes = ["HOST_SHUTTING_DOWN", "SHUTDOWN_UNSETTLED", "SESSION_STATE_CONFLICT", "SESSION_BUSY", "SESSION_NOT_PERSISTED", "SESSION_STATE_UNAVAILABLE", "SESSION_NOT_FOUND", "CURSOR_EXPIRED", "WORKSPACE_CONFLICT", "WORKSPACE_UNAVAILABLE", "WORKSPACE_ARCHIVED", "WORKSPACE_DELETED", "DRAFT_CONFLICT", "VIEW_CONFLICT"];
const fileCodes = ["FILE_UNSUPPORTED", "FILE_UNAVAILABLE", "FILE_PATH_INVALID", "FILE_IDENTITY_MISMATCH", "FILE_TOO_LARGE", "FILE_ENCODING_UNSUPPORTED", "FILE_TYPE_MISMATCH", "FILE_DIFF_UNSUPPORTED", "FILE_VERSION_MISMATCH", "FILE_NOT_FOUND", "FILE_DELETED", "FILE_PREVIEW_UNSUPPORTED", "FILE_PURPOSE_INVALID", "STATIC_PREVIEW_UNSUPPORTED"];
const pluginCodes = ["EXTENSION_COMMAND", "EXTENSION_UI_UNSUPPORTED", "COMMAND_UNAVAILABLE", "UNADAPTED_PLUGIN"];
const extraCodes = [
  "SUBMISSION_CONFLICT", "CONTEXT_BUSY", "CONTEXT_IDENTITY", "CONTEXT_SOURCE_CHANGED", "CONTEXT_STORAGE",
  "READ_SCOPE", "READ_VERSION", "PROJECT_SCOPE", "PROJECT_PREPARATION_CHANGED", "PROJECT_NOT_PREPARED",
  "PROJECT_EXECUTION_REQUIRED", "NETWORK_POLICY", "PROPOSAL_BLOCKED", "GUI_INPUT_UPGRADE", "TURN_CONSTRAINTS",
  "MODEL_METADATA_CHANGED", "MODEL_CATALOG_INVALID", "MODEL_ROUTE_CHANGED", "MODEL_UNAVAILABLE", "REQUIRED_OUTPUT_LIMIT",
  "PROJECT_CONTINUATION_EXISTS", "PROBE_CLEANUP", "DELIVERY_ARTIFACT", "MIGRATION_REQUIRED", "INVALID_ID",
  "CONFIG_CHANGED", "EXECUTION_UNAVAILABLE",
];
const knownCodes = new Set([...conflictCodes, ...fileCodes, ...pluginCodes, ...extraCodes]);

export function mapControllerError(error, token) {
  const code = knownCodes.has(error.code) || /^(?:MATERIAL|PROJECT_PREPARATION)_[A-Z_]+$/.test(error.code ?? "")
    ? error.code
    : undefined;
  const status = error.status ?? (
    error instanceof ReferenceError || error instanceof RangeError ? 500
    : ["FILE_TOO_LARGE", "MATERIAL_LIMIT"].includes(code) ? 413
    : code === "MATERIAL_UNKNOWN" ? 503
    : ["MATERIAL_NOT_FOUND", "FILE_NOT_FOUND", "FILE_DELETED", "SESSION_NOT_FOUND"].includes(code) ? 404
    : conflictCodes.includes(code) || ["SUBMISSION_CONFLICT", "MATERIAL_CONFLICT", "MATERIAL_PENDING", "READ_VERSION", "GUI_INPUT_UPGRADE", "MODEL_METADATA_CHANGED", "CONFIG_CHANGED", "PROJECT_CONTINUATION_EXISTS"].includes(code) ? 409
    : 400
  );
  return Object.assign(
    fail(status, String(error.message).replaceAll(token, "[REDACTED]")),
    { code, ...(code?.startsWith("WORKSPACE_") && error.workspace && { workspace: error.workspace }) },
  );
}

export function attachSseClient({ req, res, headers, clients, controller }) {
  if (clients.size >= maxSseClients) throw fail(503, "事件连接数已达上限。");
  req.socket?.setTimeout?.(0);
  res.writeHead(200, { ...headers, "Content-Type": "text/event-stream; charset=utf-8", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  let waitingDrain = false, pendingPayload = null, ended = false;
  const writeFrame = (frame) => {
    if (ended || res.destroyed || res.writableEnded) return;
    if (!res.write(frame)) {
      waitingDrain = true;
      res.once("drain", () => {
        waitingDrain = false;
        if (pendingPayload !== null) {
          const next = pendingPayload;
          pendingPayload = null;
          writeFrame(next);
        }
      });
    }
  };
  const notify = (event) => {
    // Events are invalidations only, never controller payloads or task actions.
    const data = event && (event.scope || event.sessionId || event.taskId)
      ? JSON.stringify({
          ...(event.scope ? { scope: event.scope } : {}),
          ...(event.sessionId ? { sessionId: event.sessionId } : {}),
          ...(event.taskId ? { taskId: event.taskId } : {}),
        })
      : "{}";
    const frame = `event: invalidate\ndata: ${data}\n\n`;
    if (waitingDrain) { pendingPayload = frame; return; }
    writeFrame(frame);
  };
  const heartbeat = setInterval(() => {
    if (!ended && !waitingDrain && !res.destroyed && !res.writableEnded) res.write(": ping\n\n");
  }, 25_000);
  heartbeat.unref?.();
  const cleanup = () => {
    if (ended) return;
    ended = true;
    clearInterval(heartbeat);
    clients.delete(res);
    unsubscribe();
  };
  const unsubscribe = controller.subscribe(notify);
  clients.add(res);
  res.once("close", cleanup);
  res.once("error", cleanup);
  notify();
}
