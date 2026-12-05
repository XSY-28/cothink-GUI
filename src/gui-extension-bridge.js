import { randomUUID } from "node:crypto";

const uiError = (method) =>
  Object.assign(
    new Error(
      `EXTENSION_UI_UNSUPPORTED: ${method} requires the cothink terminal entry; native terminal components have no GUI mapping.`,
    ),
    { code: "EXTENSION_UI_UNSUPPORTED" },
  );

const unsupportedMethods = [
  "onTerminalInput",
  "setWorkingVisible",
  "setWorkingIndicator",
  "setHiddenThinkingLabel",
  "setWidget",
  "setFooter",
  "setHeader",
  "setTitle",
  "custom",
  "pasteToEditor",
  "setEditorText",
  "getEditorText",
  "editor",
  "addAutocompleteProvider",
  "setEditorComponent",
  "getEditorComponent",
  "getAllThemes",
  "getTheme",
  "setTheme",
  "getToolsExpanded",
  "setToolsExpanded",
];

/** Manages Pi extension UI prompts, notifications and status lines for GUI sessions. */
export function createGuiExtensionBridge({ emit, isClosed, getActive, getCommand }) {
  const prompts = new Map();
  const notifications = [];
  const statuses = new Map();

  function cancelPrompts(sessionId) {
    for (const prompt of prompts.values()) {
      if (!sessionId || prompt.sessionId === sessionId) prompt.finish(undefined, true);
    }
  }

  function clearStatuses(sessionId) {
    if (!sessionId) return;
    for (const [id, entry] of statuses) {
      if (entry.sessionId === sessionId) statuses.delete(id);
    }
  }

  function promptSessionIds() {
    return new Set([...prompts.values()].map((prompt) => prompt.sessionId));
  }

  function clearSession(sessionId) {
    if (!sessionId) return;
    cancelPrompts(sessionId);
    clearStatuses(sessionId);
    for (let i = notifications.length - 1; i >= 0; i--) {
      if (notifications[i].sessionId === sessionId) notifications.splice(i, 1);
    }
  }

  function respond({ promptId, sessionId, cancelled, value }) {
    const prompt = prompts.get(promptId);
    if (!prompt || prompt.sessionId !== sessionId)
      throw Error("插件提示已结束或不属于此会话。");
    if (
      !cancelled &&
      ((prompt.kind === "select" && !prompt.options.includes(value)) ||
        (prompt.kind === "input" && typeof value !== "string") ||
        (prompt.kind === "confirm" && typeof value !== "boolean"))
    )
      throw Error("插件提示回复无效。");
    prompt.finish(value, cancelled === true);
    return { answered: true };
  }

  function uiForSession(sessionId) {
    const request = (kind, title, detail, opts = {}) =>
      new Promise((resolve, reject) => {
        if (isClosed()) return reject(Error("宿主已关闭。"));
        if (
          typeof title !== "string" ||
          (kind === "select" && (!Array.isArray(detail) || detail.some((v) => typeof v !== "string")))
        )
          return reject(Error("插件提示参数无效。"));
        const active = getActive();
        const command = getCommand();
        const id = randomUUID();
        const signal =
          opts.signal ??
          (active?.sessionId === sessionId
            ? active.abort.signal
            : command?.sessionId === sessionId
              ? command.abort.signal
              : undefined);
        let timer;
        const prompt = {
          id,
          sessionId,
          kind,
          title,
          ...(kind === "select"
            ? { options: detail }
            : kind === "confirm"
              ? { message: detail }
              : { placeholder: detail ?? "" }),
          ...(opts.timeout ? { expiresAt: Date.now() + opts.timeout } : {}),
          finish(value, cancelled = false) {
            clearTimeout(timer);
            signal?.removeEventListener("abort", abort);
            prompts.delete(id);
            resolve(cancelled ? (kind === "confirm" ? false : undefined) : value);
            emit({ scope: "bootstrap", sessionId });
          },
        };
        const abort = () => prompt.finish(undefined, true);
        if (signal?.aborted) return abort();
        prompts.set(id, prompt);
        signal?.addEventListener("abort", abort, { once: true });
        if (opts.timeout) timer = setTimeout(abort, opts.timeout);
        emit({ scope: "bootstrap", sessionId });
      });

    const ui = {
      select: (title, options, opts) => request("select", title, options, opts),
      input: (title, placeholder, opts) => request("input", title, placeholder, opts),
      confirm: (title, message, opts) => request("confirm", title, message, opts),
      notify(message, type = "info") {
        notifications.push({ id: randomUUID(), sessionId, message: String(message), type });
        if (notifications.length > 32) notifications.shift();
        emit({ scope: "bootstrap", sessionId });
      },
      setStatus(key, text) {
        const id = sessionId + ":" + key;
        if (text === undefined) statuses.delete(id);
        else statuses.set(id, { sessionId, key, text: String(text) });
        emit({ scope: "bootstrap", sessionId });
      },
      setWorkingMessage(text) {
        this.setStatus("working", text);
      },
    };
    for (const method of unsupportedMethods) {
      ui[method] = () => {
        throw uiError(method);
      };
    }
    ui.setWidget = (key, content) => {
      if (content === undefined) return ui.setStatus("widget:" + key, undefined);
      if (Array.isArray(content) && content.every((line) => typeof line === "string"))
        return ui.setStatus("widget:" + key, content.join("\n"));
      ui.notify(
        `EXTENSION_UI_UNSUPPORTED: setWidget(${key}) uses a native terminal component; it was not rendered. Use cothink in the terminal for this decoration.`,
        "warning",
      );
    };
    for (const method of ["setFooter", "setHeader"]) {
      ui[method] = (factory) => {
        if (factory)
          ui.notify(
            `EXTENSION_UI_UNSUPPORTED: ${method} is a terminal decoration and was not rendered.`,
            "warning",
          );
      };
    }
    ui.theme = {
      fg: () => {
        throw uiError("theme.fg");
      },
      bg: () => {
        throw uiError("theme.bg");
      },
    };
    return ui;
  }

  function snapshot() {
    const command = getCommand();
    return {
      prompts: [...prompts.values()].map(({ finish, ...p }) => p),
      notifications,
      statuses: [...statuses.values()],
      command: command ? { sessionId: command.sessionId } : null,
    };
  }

  return { uiForSession, snapshot, cancelPrompts, clearStatuses, promptSessionIds, clearSession, respond };
}
