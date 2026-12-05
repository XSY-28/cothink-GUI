import { useEffect, useRef } from "react";

/** Desktop-shell integration: close handshake, window title, notifications, shortcuts. */
export function useDesktopIntegration({ commands, session, workspace, activeTaskId, modalOpen, openSearch, createConversation, openSettings }) {
  const closeBoundary = useRef(null);
  useEffect(() => {
    const bridge = window.cothinkDesktop;
    if (!bridge) return;
    return bridge.onPrepareClose(async ({ requestId, phase }) => {
      if (phase === "resume") {
        if (closeBoundary.current === requestId) { closeBoundary.current = null; document.body.inert = false; }
        return;
      }
      closeBoundary.current = requestId;
      // Freeze all input/metadata controls across the final backend-confirmed
      // save and acknowledgement. Native hide/show or failure resumes editing.
      document.body.inert = true;
      try {
        await commands.flushAllDrafts();
        if (closeBoundary.current === requestId) bridge.acknowledgeClose({ requestId, saved: true });
      } catch (error) {
        if (closeBoundary.current === requestId) { closeBoundary.current = null; document.body.inert = false; }
        commands.setError(error.message); bridge.acknowledgeClose({ requestId, saved: false });
      }
    });
  }, [commands]);
  useEffect(() => {
    const parts = [];
    if (session?.title) parts.push(session.title);
    else if (workspace?.name) parts.push(workspace.name);
    parts.push("CoThink");
    document.title = parts.join(" — ");
  }, [session?.title, workspace?.name]);
  const prevActiveTask = useRef(null);
  useEffect(() => {
    const prev = prevActiveTask.current;
    const current = activeTaskId ?? null;
    prevActiveTask.current = current;
    if (prev && !current && document.hidden) {
      window.cothinkDesktop?.notify?.({ title: "CoThink", body: "当前任务已完成，可以查看结果。" });
    }
  }, [activeTaskId]);
  useEffect(() => {
    const onShortcut = (event) => {
      if (document.body.inert || modalOpen) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        openSearch();
      } else if (key === "n" && workspace?.id && !workspace.archived) {
        event.preventDefault();
        void createConversation(workspace.id);
      } else if (key === ",") {
        event.preventDefault();
        openSettings();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [modalOpen, workspace?.id, workspace?.archived]);
}
