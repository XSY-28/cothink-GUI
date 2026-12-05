import React, {useCallback,useEffect,useId,useState,useRef} from "react";
import {Icon} from "../../Icon.js";
import {Modal} from "../../Modal.jsx";
import styles from "./Navigation.module.css";

export function SessionRow({session, selected, onOpen, commands, onChanged, active}) {
  const menu = useRef(null);
  const running = session.running || active?.sessionId === session.id;
  const lastActivity=session.updatedAt&&new Date(session.updatedAt);
  const dated=lastActivity&&Number.isFinite(lastActivity.getTime());
  const activityLabel=dated?new Intl.DateTimeFormat("zh-CN",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(lastActivity):null;
  const statuses=[session.hasDraft&&"有草稿",running&&"运行中",
    (session.navigation?.archived||session.workspaceArchived)?"已归档":session.readOnly&&"只读"].filter(Boolean);
  const summary=session.summary?.trim().replace(/\s+/g," ");
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event) => {
      if (menu.current && !menu.current.contains(event.target)) {
        menu.current.open = false;
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside, true);
    };
  }, [menuOpen]);
  async function change(field, value) {
    setBusy(true); setError("");
    try {
      if (field === "close") await commands.closeSession(session.id);
      else if (field === "export-md") await commands.exportSession(session.id, "markdown");
      else if (field === "export-json") await commands.exportSession(session.id, "json");
      else await commands.setSessionNavigation({sessionId:session.id,expectedRevision:session.navigation.revision,change:{[field]:value}});
      if (menu.current) {menu.current.open=false; setMenuOpen(false); menu.current.querySelector("summary")?.focus();}
      if (!field.startsWith("export-")) await onChanged?.();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const open=()=>onOpen(session.id,session.match?.taskId,session.match?.fileRef,session.match?.field);
  return <div className={styles.rowWrap}>
    <div className={styles.row}>
      <button title={session.title} aria-label={session.title} aria-description={[summary,activityLabel,...statuses].filter(Boolean).join(" · ")||undefined} className={`${styles.historyItem} ${selected ? styles.selected : ""}`}
        aria-current={selected ? "page" : undefined} onClick={open}>
        <span>{session.title}</span>
        {summary&&<small className={styles.rowSummary}>{summary}</small>}
        {(activityLabel||statuses.length>0)&&<small className={styles.rowMeta}>
          {activityLabel&&<time dateTime={session.updatedAt} title={session.updatedAt}>{activityLabel}</time>}
          {statuses.length>0&&<span>{statuses.join(" · ")}</span>}
        </small>}
      </button>
      {commands && <details ref={menu} className={styles.menu} onToggle={event => setMenuOpen(event.currentTarget.open)}
        onKeyDownCapture={event=>{if(event.key === "Escape" && menu.current?.open){event.preventDefault();event.stopPropagation();menu.current.open=false;setMenuOpen(false);menu.current.querySelector("summary")?.focus();}}}>
        <summary aria-label={`${session.title}的菜单`}>⋯</summary>
        <div>
          {commands.requestRename && <button disabled={busy || session.readOnly || !!session.navigation?.archived} onClick={()=>{menu.current.open=false;setMenuOpen(false);commands.requestRename(session);}}>重命名</button>}
          {session.readOnly && <p className={styles.menuNote}>当前只读，解除占用或修复历史后再管理。</p>}
          {running && <p className={styles.menuNote}>任务进行中，请结束后归档或删除。</p>}
          {!session.persisted ? <button disabled={busy || session.readOnly || running} onClick={()=>change("close")}>关闭空白页</button> : <>
            <button disabled={busy || !!session.navigationError || session.readOnly} onClick={()=>change("pinned",!session.navigation?.pinned)}>{session.navigation?.pinned ? "取消置顶" : "置顶"}</button>
            <button disabled={busy || !!session.navigationError || !!session.workspaceArchived || (session.readOnly && !session.navigation?.archived) || running} onClick={()=>change("archived",!session.navigation?.archived)}>{session.navigation?.archived ? "恢复对话" : "归档对话"}</button>
            {commands.exportSession && <>
              <button disabled={busy} onClick={()=>change("export-md")}>导出 Markdown</button>
              <button disabled={busy} onClick={()=>change("export-json")}>导出 JSON</button>
            </>}
            {commands.requestDeleteSession && <button className={styles.dangerMenu} disabled={busy || running || session.readOnly}
              onClick={()=>{menu.current.open=false;setMenuOpen(false);commands.requestDeleteSession(session);}}>删除对话</button>}
          </>}
        </div>
      </details>}
    </div>
    {session.match && <button className={styles.snippet} onClick={open}>{session.match.snippet}</button>}
    {(error || session.navigationError) && <p className={styles.rowError} role="alert">{error || session.navigationError}</p>}
  </div>;
}

export function ConversationPicker({state, commands, scope, workspace, busy, onOpenSession, onOpenWorkspace, onCreateSession}) {
  const global = scope === "all";
  const {navigationQuery, workspaceMatches, nextCursor, selectedSessionId} = state;
  const unknown = !global && state.workspaceId === undefined;
  const loaded = !unknown && navigationQuery.scope === scope;
  const canCreate = !busy && !(selectedSessionId && !state.session) && !workspace?.archived && (state.workspaceId === null || !!workspace);
  const rows = loaded ? state.sessions.filter(row=>global || row.workspaceId === state.workspaceId) : [];
  const names = state.bootstrap.workspaces ?? [];
  const matches = global && loaded ? names.filter(row=>workspaceMatches.includes(row.id)) : [];
  const error = loaded ? state.navigationError : null;
  return <div className={styles.picker}>
    {!global && <button className="primary" disabled={!canCreate} onClick={onCreateSession} aria-label="新建对话" aria-description={workspace?.name||"未分组"}><span aria-hidden="true">＋ </span>新建对话 <span className={styles.scopeLabel}>· {workspace?.name||"未分组"}</span></button>}
    {unknown ? <p className={styles.empty}>归属待核对。请从左侧选择工作，或搜索并打开健康的对话后再新建。</p> : <>
    <label className={styles.search}>
      <span className="sr-only">{global ? "搜索工作和对话" : "搜索当前工作中的对话"}</span>
      <input placeholder={global ? "搜索名称、对话或文件…" : "搜索此处的对话…"} maxLength={200}
        value={loaded ? navigationQuery.query : ""} onChange={event=>commands.searchSessions({query:event.target.value,scope})} />
    </label>
    <label className={styles.archiveFilter}><input type="checkbox" checked={loaded && navigationQuery.includeArchived}
      onChange={event=>commands.searchSessions({includeArchived:event.target.checked,scope})}/>包含归档</label>
    <div className={styles.pickerRows}>
      {error && !state.navigationLoading && <div>
        <p className="error-text" role="alert">读取失败：{error.message}</p>
        <button onClick={()=>commands.loadSessions({more:error.more,showProgress:true})}>重试</button>
      </div>}
      {matches.map(row=>{
        const hint = workspaceDirectoryHint(row,matches);
        return <button key={row.id} className={styles.workspaceRow} onClick={()=>onOpenWorkspace(row)}
          aria-label={row.name} aria-description={[hint && (row.project ?? hint),row.archived && "已归档"].filter(Boolean).join(" · ") || undefined}>
          <span>{row.name}</span>{row.archived && <small>已归档</small>}
          {hint && <small className={styles.searchPathHint}>{hint}</small>}
        </button>;
      })}
      {rows.map(row=><div key={row.id}>
        {global && <div className={styles.matchOwner}>{names.find(item=>item.id === row.workspaceId)?.name || (row.workspaceId === null ? "未分组" : "归属待核对")}</div>}
        <SessionRow session={row} selected={row.id === selectedSessionId} onOpen={onOpenSession} commands={commands} active={state.bootstrap.active} />
      </div>)}
      {state.navigationLoading && <p className={styles.empty} role="status">正在读取…</p>}
      {!error && !state.navigationLoading && !matches.length && !rows.length &&
        <p className={styles.empty}>{navigationQuery.query ? "没有匹配结果。" : "暂无可显示的对话。"}</p>}
      {loaded && !error && nextCursor && <button disabled={state.navigationLoading} onClick={()=>commands.loadSessions({more:true,showProgress:true})}>加载更多</button>}
    </div>
    </>}
  </div>;
}

export function ConversationRename({initialTitle, onSave, onClose}) {
  const [title, setTitle] = useState(initialTitle), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const saving = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (saving.current) return;
    const value = title.trim();
    if (!value || value.length > 200) {setError("标题需要 1—200 字符。");return;}
    saving.current = true;
    setBusy(true); setError("");
    try {
      await onSave(value);
      onClose();
    } catch (error) {setError(error.message);}
    finally {saving.current=false;setBusy(false);}
  }
  return <Modal title="重命名对话" onClose={()=>{if(!saving.current)onClose();}}>
    <form onSubmit={submit}>
      <label>对话标题<input maxLength={200} value={title} disabled={busy} onChange={event=>{setTitle(event.target.value);setError("");}}/></label>
      <div className="form-actions"><button className="primary" disabled={busy}>保存标题</button></div>
      {error && <p className="error-text" role="alert">{error}</p>}
    </form>
  </Modal>;
}
