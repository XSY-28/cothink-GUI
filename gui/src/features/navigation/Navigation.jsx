import React, {useCallback,useEffect,useId,useState,useRef} from "react";
import {Icon} from "../../Icon.js";
import {Modal} from "../../Modal.jsx";
import {SidebarTeamAvatar,teamAvatarFor} from "../avatars/TeamAvatar.jsx";
import styles from "./Navigation.module.css";
import {SessionRow,ConversationPicker,ConversationRename} from "./SessionList.jsx";
export {SessionRow,ConversationPicker,ConversationRename};

const attentionLabels = {needs_attention:"需处理",unread:"有新结果",running:"运行中"};
const teamNameDelay = 2000;

function workspaceDirectoryHint(row, rows) {
  const sameName = rows.filter(other => other.id !== row.id && other.name === row.name);
  if (!sameName.length) return null;
  if (!row.project) return "未关联目录";
  const pathParts = path => path.split(/[\\/]/).filter(Boolean);
  const own = pathParts(row.project);
  const others = sameName.filter(other => other.project).map(other => pathParts(other.project));
  for (let count = Math.min(2,own.length); count <= own.length; count++) {
    const suffix = own.slice(-count).join("/");
    if (others.every(parts => parts.slice(-count).join("/") !== suffix)) return suffix;
  }
  return row.project;
}

export function Navigation({workspaces, workspaceId, ready, mobileOpen, onOpenWorkspace, onSearch, onCreate, onNewConversation,
  onSettings, onManageWorkspace, onDeleteWorkspace, connection, updateLabel, inert}) {
  const active = (workspaces?.filter(item=>!item.archived) ?? [])
    .slice()
    .sort((a,b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
  const currentTeam=active.find(row=>row.id===workspaceId);
  const newScope=currentTeam?.name||"未分组";
  const canCreateConversation = ready && !!onNewConversation;
  const canCreateTeam = ready && workspaces !== null && !!onCreate;
  const createId = useId();
  const createArea = useRef(null), createButton = useRef(null);
  const [createOpen, setCreateOpen] = useState(false);
  const contextMenu = useRef(null);
  const contextTarget = useRef(null);
  function showTeamMenu(event, row) {
    event.preventDefault();
    const trigger = event.currentTarget;
    stopHover();
    setCreateOpen(false);
    contextTarget.current = {row, trigger};
    const menu = contextMenu.current;
    const rect = trigger.getBoundingClientRect();
    menu.showPopover();
    const x = event.clientX || rect.right, y = event.clientY || rect.top;
    menu.style.left = Math.max(0, Math.min(x, window.innerWidth - menu.offsetWidth)) + "px";
    menu.style.top = Math.max(0, Math.min(y, window.innerHeight - menu.offsetHeight)) + "px";
    menu.firstElementChild.focus();
  }
  useEffect(() => {
    if (inert || !workspaces?.some(row => row.id === contextTarget.current?.row.id && !row.archived))
      contextMenu.current?.hidePopover?.();
  }, [inert, workspaces]);
  const hover = useRef(null);
  const [hovered, setHovered] = useState(null);
  const [focusedLabel, setFocusedLabel] = useState(null);
  const activeLabel = hovered?.labelTop != null ? hovered : focusedLabel;
  const labeledTeam = activeLabel?.labelTop != null && !inert
    ? active.find(row=>row.id===activeLabel.id) : null;
  const labelHint = labeledTeam && workspaceDirectoryHint(labeledTeam,active);
  const labelAttention = labeledTeam && attentionLabels[labeledTeam.attention?.kind];

  useEffect(() => {
    if (!createOpen) return;
    if (inert || (!canCreateConversation && !canCreateTeam)) {
      setCreateOpen(false);
      return;
    }
    const area = createArea.current;
    const doc = area.ownerDocument;
    area.querySelector('[role="group"] button:not(:disabled)')?.focus();
    const outside = event => {
      if (!area.contains(event.target)) setCreateOpen(false);
    };
    doc.addEventListener("pointerdown",outside,true);
    return () => doc.removeEventListener("pointerdown",outside,true);
  }, [createOpen,inert,canCreateConversation,canCreateTeam]);

  function chooseCreate(action) {
    createButton.current?.focus();
    setCreateOpen(false);
    action();
  }

  const stopHover = useCallback(() => {
    const current = hover.current;
    if (!current) return;
    hover.current = null;
    current.dispose();
    setHovered(null);
  }, []);
  useEffect(() => () => hover.current?.dispose(), []);
  useEffect(() => {
    if (inert || (hover.current && !hover.current.target.isConnected)) stopHover();
  }, [inert, workspaces, stopHover]);

  function startHover(event, id) {
    const target = event.currentTarget;
    const doc = target.ownerDocument;
    const win = doc.defaultView;
    if (event.pointerType !== "mouse" || doc.hidden || target.closest("[inert]")) return;
    stopHover();
    const listeners = new win.AbortController();
    const options = {signal:listeners.signal};
    const current = {target, x:event.clientX, y:event.clientY};
    function placeLabel() {
      const rect = target.getBoundingClientRect();
      const rail = target.closest("nav").getBoundingClientRect();
      setHovered({id,labelTop:rect.top - rail.top + rect.height / 2});
    }
    function checkHover() {
      if (hover.current !== current) return false;
      if (!target.isConnected || doc.hidden || target.closest("[inert]") ||
          !target.contains(doc.elementFromPoint(current.x,current.y))) {
        stopHover();
        return false;
      }
      if (current.labelVisible) placeLabel();
      return true;
    }
    const timer = win.setTimeout(() => {
      if (!checkHover()) return;
      current.labelVisible = true;
      placeLabel();
    }, teamNameDelay);
    const observer = new win.MutationObserver(checkHover);
    // Desktop close/save can make the body inert without changing Navigation props.
    for (let ancestor = target; ancestor; ancestor = ancestor.parentElement) {
      observer.observe(ancestor,{attributes:true,attributeFilter:["inert"]});
    }
    current.dispose = () => {
      win.clearTimeout(timer);
      listeners.abort();
      observer.disconnect();
    };
    hover.current = current;
    setHovered({id});
    doc.addEventListener("scroll",checkHover,{...options,capture:true,passive:true});
    doc.addEventListener("visibilitychange",stopHover,options);
    win.addEventListener("blur",stopHover,options);
    win.addEventListener("resize",checkHover,options);
  }

  function moveOverAvatar(event) {
    if (event.pointerType !== "mouse" || hover.current?.target !== event.currentTarget) return;
    hover.current.x = event.clientX;
    hover.current.y = event.clientY;
  }

  function leaveAvatar(event) {
    if (hover.current?.target === event.currentTarget) stopHover();
  }

  return <nav className={`sidebar ${styles.sidebar} ${mobileOpen ? "mobile-open" : ""}`}
    aria-label="工作导航" inert={inert}>
    <div className={styles.windowSpace} aria-hidden="true" />
    <div className={styles.historyScroll}>
      {workspaces === null ? <p className={styles.railStatus} role="alert">
        <span aria-hidden="true">列表不可用</span><span className="sr-only">工作列表暂不可用，已有对话仍可读取。</span>
      </p> : !ready ? <p className={styles.railStatus}>正在读取…</p>
        : !active.length && connection === "connected" ? <p className={styles.railStatus}>
          <span aria-hidden="true">暂无 Team</span><span className="sr-only">{workspaces?.length ? "暂无活动 Team。已归档 Team 可在搜索或设置中恢复。" : "创建第一个 Team，开始持续的工作。"}</span>
        </p> : null}
      {active.map(row=>{
        const hint = workspaceDirectoryHint(row,active);
        const attention = attentionLabels[row.attention?.kind];
        const animated = !inert && hovered?.id === row.id;
        return <div key={row.id} className={`${styles.workspaceEntry} ${workspaceId === row.id ? styles.selected : ""}`}>
          <button className={styles.teamRow} aria-label={row.name}
            aria-description={[attention,hint && (row.project ?? hint)].filter(Boolean).join(" · ") || undefined}
            aria-current={workspaceId === row.id ? "page" : undefined}
            aria-haspopup="menu"
            onContextMenu={event=>showTeamMenu(event,row)}
            onFocus={event=>{
              if (event.currentTarget.matches?.(":focus-visible")) {
                const rect = event.currentTarget.getBoundingClientRect();
                const rail = event.currentTarget.closest("nav")?.getBoundingClientRect();
                if (rail) setFocusedLabel({id:row.id, labelTop:rect.top - rail.top + rect.height / 2});
              }
            }}
            onBlur={()=>setFocusedLabel(current=>current?.id===row.id ? null : current)}
            onKeyDown={event=>{
              if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) showTeamMenu(event,row);
            }}
            onClick={event=>{
              if (event.ctrlKey && /Mac/.test(navigator.platform)) showTeamMenu(event,row);
              else {stopHover();onOpenWorkspace(row);}
            }}>
            <span className={styles.avatarTrigger} aria-hidden="true" data-team-avatar-trigger=""
              onPointerEnter={event=>startHover(event,row.id)} onPointerMove={moveOverAvatar}
              onPointerLeave={leaveAvatar} onPointerCancel={leaveAvatar}>
              <SidebarTeamAvatar avatar={teamAvatarFor(row)} animated={animated} />
            </span>
            {attention && <span className={styles.indicator} data-attention={row.attention.kind} aria-hidden="true" />}
          </button>
        </div>;
      })}
    </div>
    <div ref={contextMenu} popover="auto" role="menu" aria-label="Team 操作" className={styles.teamMenu}
      onKeyDown={event=>{
        if (event.key === "Escape") {
          event.preventDefault();
          contextMenu.current.hidePopover();
          contextTarget.current?.trigger.focus();
          return;
        }
        const items = [...contextMenu.current.querySelectorAll('[role="menuitem"]')];
        const idx = items.indexOf(document.activeElement);
        const next = event.key === "ArrowDown" ? (idx + 1) % items.length
          : event.key === "ArrowUp" ? (idx - 1 + items.length) % items.length
          : event.key === "Home" ? 0
          : event.key === "End" ? items.length - 1
          : null;
        if (next !== null && items.length) {
          event.preventDefault();
          items[next]?.focus();
        }
      }}>
      {onNewConversation && <button type="button" role="menuitem" onClick={()=>{
        const {row, trigger} = contextTarget.current;
        contextMenu.current.hidePopover();
        trigger.focus();
        onNewConversation(row.id);
      }}>新建对话</button>}
      {onManageWorkspace && <button type="button" role="menuitem" onClick={()=>{
        const {row, trigger} = contextTarget.current;
        contextMenu.current.hidePopover();
        trigger.focus();
        onManageWorkspace(row);
      }}>管理 Team</button>}
      <button type="button" role="menuitem" className={styles.dangerMenu} onClick={()=>{
        const {row, trigger} = contextTarget.current;
        contextMenu.current.hidePopover();
        trigger.focus();
        onDeleteWorkspace(row, trigger);
      }}>删除 Team</button>
    </div>
    {labeledTeam && <div className={styles.teamLabel} style={{top:activeLabel.labelTop}} role="tooltip" aria-hidden="true">
      <span>{labeledTeam.name}</span>
      {labelHint && <small>{labelHint}</small>}
      {labelAttention && <small>{labelAttention}</small>}
    </div>}
    <div className={styles.railActions}>
      {connection !== "connected" && <p className={styles.railStatus} role="status">
        {connection === "connecting" ? "连接中…" : "重连中…"}</p>}
      <div className={styles.createArea} ref={createArea}
        onBlur={event=>{if (!event.currentTarget.contains(event.relatedTarget)) setCreateOpen(false);}}
        onKeyDownCapture={event=>{
          if (!createOpen || event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          createButton.current?.focus();
          setCreateOpen(false);
        }}>
        <button type="button" ref={createButton} className={styles.railAction}
          aria-label="新建" title="新建" aria-expanded={createOpen} aria-controls={createOpen ? createId : undefined}
          disabled={!canCreateConversation && !canCreateTeam} onClick={()=>{stopHover();setCreateOpen(!createOpen);}}>
          <Icon name="plus" />
        </button>
        {createOpen && !inert && <div className={styles.createChoices} id={createId} role="group" aria-label="新建选项">
          {onNewConversation && <button type="button" disabled={!canCreateConversation} aria-description={newScope}
            onClick={()=>chooseCreate(()=>onNewConversation(currentTeam?.id??null))}>新对话</button>}
          <button type="button" disabled={!canCreateTeam} onClick={()=>chooseCreate(onCreate)}>新建 Team</button>
        </div>}
      </div>
      <button type="button" className={styles.railAction} onClick={onSearch} aria-label="搜索" title="搜索"><Icon name="search" /></button>
      <button type="button" className={styles.railAction} onClick={onSettings} aria-label="设置"
        aria-description={updateLabel || undefined} title={updateLabel ? `设置 · ${updateLabel}` : "设置"}>
        <Icon name="settings" />
        {updateLabel && <span className={styles.indicator} aria-hidden="true" />}
      </button>
    </div>
  </nav>;
}

/** Global and Team search share the host's filtered, paginated list. */