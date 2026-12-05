import React, { useState, useRef, useEffect } from "react";
import { SessionRow } from "./features/navigation/Navigation.jsx";

export function UpdateSettings({state:s, busy, onCheck, onConfigure}) {
  const [installation,setInstallation]=useState("unknown");
  const lastControl=useRef(null);
  const checking=busy || s?.status === "checking";
  useEffect(()=>{
    // Disabling the clicked control can move browser focus to body. Restore it
    // after the request, but never pull focus away from another chosen control.
    const control=lastControl.current;
    if(control?.isConnected && (document.activeElement === document.body || document.activeElement === control.closest('[role="dialog"]'))) {
      if(checking) control.closest('[role="dialog"]')?.focus();
      else control.focus();
    }
  },[checking]);
  if(s?.channel === "desktop-local") return <section aria-label="桌面版本"><p>CoThink {s.currentVersion}</p><p>{s.message}</p><p className="field-note">当前 App 不使用 npm 自动查新或安装指引。上方可查看随包更新记录。</p></section>;
  if(!s) return <p>尚未读取远端更新状态；当前安装版本见上方。关闭设置后可重新读取。</p>;
  return <section className="update-settings" aria-label="可用更新">
    <p className="update-result" role="status">{s.message}</p>
    <dl className="update-versions"><div><dt>当前版本</dt><dd>{s.currentVersion}</dd></div>
      <div><dt>已知发布版本</dt><dd>{s.latestVersion || "未知"}{s.prerelease && "（预发布版本）"}</dd></div>
      <div><dt>最近成功检查</dt><dd>{s.checkedAt == null ? "尚无" : new Date(s.checkedAt).toLocaleString()}{s.stale && " · 旧缓存，不代表本次在线结论"}</dd></div></dl>
    {s.storageError && <p className="error-text" role="alert">{s.storageError}</p>}
    <label className="checkbox"><input type="checkbox" checked={s.preference} disabled={checking || s.offline || s.environmentDisabled || !!s.storageError}
      onChange={e=>{lastControl.current=e.currentTarget;e.currentTarget.closest('[role="dialog"]')?.focus();onConfigure({automatic:e.target.checked});}}/>自动检查更新</label>
    <p className="field-note">默认在后台访问官方 npm 发布源，每 24 小时尝试一次；不发送密钥或对话，不调用模型。关闭后仍可手动检查。仅提供指引，不执行安装。</p>
    {s.environmentDisabled && <p className="field-note">COTHINK_NO_UPDATE_CHECK=1 已禁止自动检查。</p>}
    <button type="button" className="secondary" disabled={checking || s.offline} onClick={e=>{lastControl.current=e.currentTarget;e.currentTarget.closest('[role="dialog"]')?.focus();onCheck();}}>{checking ? "正在检查…" : "检查更新"}</button>
    <p className="update-links"><a href={s.releaseUrl} target="_blank" rel="noreferrer">官方说明与下载 ↗</a><a href={s.npmUrl} target="_blank" rel="noreferrer">npm 发布页 ↗</a></p>
    <label>原安装方式<select value={installation} onChange={e=>setInstallation(e.target.value)}>
      <option value="unknown">源码、托管目录或无法判断</option><option value="npm">npm 全局安装</option><option value="zip">Windows ZIP</option></select></label>
    {installation === "npm" ? <><p className="field-note">macOS / Linux 使用 npm；Windows 使用 npm.cmd。自定义 prefix 沿用原 prefix。</p>
      {s.instructions.npm ? <pre className="update-command">{s.instructions.npm}</pre> : <p>暂无已验证的更高目标版本，不建议执行升级命令。</p>}</>
      : <p>{installation === "zip" ? s.instructions.zip : s.instructions.source}</p>}
    <p className="field-note">{s.instructions.note}</p><p className="field-note">当前程序：<code>{s.programPath}</code></p>
    <p className="field-note">npm 推荐版本已可发现，不代表所有平台下载资产均已核实。旧版需先手动安装一次含提醒功能的版本。</p>
  </section>;
}

export function ReleaseNotes({notes, version, show, busy, onAcknowledge}) {
  const [opened,setOpened]=useState(!!show);
  useEffect(()=>{if(show)setOpened(true);},[show]);
  return <section className="local-release" aria-label="当前安装版本更新记录">
    <p><strong>当前安装版本：{version}</strong>{notes?.unread ? " · 更新记录尚未确认" : ""}</p>
    <details open={opened} onToggle={e=>setOpened(e.currentTarget.open)}><summary>查看本地更新记录</summary>
      <p className="field-note">来自随包 CHANGELOG，只说明当前已安装版本；下方查新显示另一个发布版本，不代表已升级。</p>
      {notes?.error && <p className="error-text" role="alert">{notes.error}</p>}
      <pre className="changelog">{notes?.full || notes?.summary || "当前安装包未提供可读取的更新记录。"}</pre>
      {notes?.unread && <button disabled={busy || !opened || !!notes.error || !(notes.full || notes.summary)} onClick={onAcknowledge}>我已看过此版本更新</button>}
    </details>
  </section>;
}

export function ArchivedSessions({commands,active,workspaces}) {
  const [query,setQuery] = useState(""), [page,setPage] = useState({items:[],nextCursor:null});
  const [error,setError] = useState(""), [loading,setLoading] = useState(false), request = useRef(0);
  const queryRef = useRef(query); queryRef.current = query;
  const [restoring,setRestoring] = useState(null), restoreLock = useRef(false);
  const workspaceRows = workspaces?.filter(row=>row.archived && (!query.trim() || page.workspaceMatches?.includes(row.id))) ?? [];
  async function restoreWorkspace(row) {
    if (restoreLock.current) return;
    restoreLock.current = true;
    setRestoring(row.id); setError("");
    try { await commands.updateWorkspace(row,{archived:false}); await load(); }
    catch (e) {setError(e.message);}
    finally {restoreLock.current=false;setRestoring(null);}
  }
  async function load(more = false) {
    const token = ++request.current; setLoading(true); setError("");
    try {
      const next = await commands.querySessions({query:queryRef.current,archived:"archived",...(more ? {cursor:page.nextCursor} : {})});
      if (request.current !== token) return;
      setPage(prior=>({...next,items:more ? [...new Map([...prior.items,...next.items].map(s=>[s.id,s])).values()] : next.items}));
    } catch(e) {
      if (e.code === "CURSOR_EXPIRED") return load();
      if (request.current === token) setError(e.message);
    } finally { if (request.current === token) setLoading(false); }
  }
  useEffect(()=>{void load(); return ()=>{++request.current;};},[query]);
  return <section aria-label="已归档 Team 和对话">
    <p className="field-note">归档保留全部历史。查看仅打开记录；恢复后仍留在此页。</p>
    <label>搜索归档<input value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} placeholder="Team、对话或文件" /></label>
    {error && <p className="error-text" role="alert">{error}</p>}
    {workspaces === null && <p role="status">Team 目录暂不可用，仍可查看已保存的对话。</p>}
    {workspaceRows.map(row=><div className="form-actions" key={row.id}>
      <strong>{row.name}</strong>
      <button onClick={()=>commands.openWorkspace?.(row)}>查看 Team</button>
      <button disabled={!!restoring} onClick={()=>restoreWorkspace(row)}>恢复 Team</button>
    </div>)}
    {page.items.map(session=><SessionRow key={session.id} session={session} commands={commands} onOpen={commands.openSession} onChanged={()=>load()} active={active} />)}
    {!loading && !workspaceRows.length && !page.items.length && <p>{query ? <>没有匹配的归档对话。<button onClick={()=>setQuery("")}>清空搜索</button></> : "暂无已归档对话。可从对话行的 ⋯ 菜单归档已完成工作。"}</p>}
    {loading && <p role="status">正在读取…</p>}
    {page.nextCursor && <button disabled={loading} onClick={()=>load(true)}>加载更多归档</button>}
  </section>;
}
