import React from "react";
import styles from "./Conversation.module.css";

/** Context, attention and navigation notices shown above the reading area. */
export function ConversationBanners({state, workspace, session, boot, commands, safely, stop, onWorkspaceMenu, onAttention, onNotes, onHideNotes, showNotes}) {
  const {openSession, refresh, setError} = commands;
  return <>
        {workspace?.archived && <div className="pending-banner" role="status">
          <span>此 Team 已归档。仍可查看历史；继续工作前请先恢复。</span>
          <button onClick={onWorkspaceMenu}>查看 Team</button>
        </div>}
        {workspace?.attention && workspace.attention.kind !== "running" && (workspace.attention.sessionId !== session?.id || workspace.attention.kind === "unread") &&
          <div className="pending-banner" role="status">
            <span>{workspace.attention.kind === "unread" ? "这个 Team 有新结果。" : "这个 Team 有对话需要处理。"}</span>
            <button onClick={onAttention}>{workspace.attention.kind === "unread" ? "查看新结果" : "查看待处理"}</button>
          </div>}
        {session?.projectDirectoryAvailable===false && <p className={styles.contextNote}>保存的目录不可用。可以继续聊天；本次项目资源和文件读取不可用。</p>}
        {session && workspace?.project && !session.project && <p className={styles.contextNote}>当前对话未关联目录。需要使用项目目录时，请新建对话。</p>}
        {session?.forkOf && <div className={styles.forkContext}><span>分支对话</span><button onClick={()=>safely(commands.openSession(session.forkOf.sessionId,session.forkOf.taskId))}>返回来源对话</button></div>}
        {showNotes && <div className={styles.releaseNotice} role="status"><span>CoThink {boot.version} 已安装，有新的本地更新记录。</span><button onClick={onNotes}>查看</button><button aria-label="暂时收起本地更新提示" onClick={onHideNotes}>×</button></div>}
        {boot.active && (boot.active.status === "preparing" || boot.active.sessionId !== session?.id) && (
          <div className="active-banner" role="status">
            <span className="status-dot live" />
            <span>
              {boot.active.status === "preparing" ? "正在准备任务" : "正在执行"} ·{" "}
              {boot.sessions.find((s) => s.id === boot.active.sessionId)
                ?.title || "当前任务"}
              <small>可浏览历史，草稿不会排队</small>
            </span>
            <button
              onClick={() =>
                openSession(boot.active.sessionId, boot.active.status === "preparing" ? undefined : boot.active.taskId).catch(
                  (e) => setError(e.message),
                )
              }
            >
              返回任务
            </button>
            {stop}
          </div>
        )}
        {boot.extensionUI?.command && boot.extensionUI.command.sessionId !== session?.id &&
          <div className="pending-banner" role="status"><span>另一对话正在运行插件命令</span>
            <button onClick={() => safely(openSession(boot.extensionUI.command.sessionId))}>返回插件对话</button>
          </div>}
        {state.readingPosition?.jump && session && <p className={styles.contextNote}>正在查看历史对话 · {session.title}</p>}
        {state.readingError && <p className="pending-banner" role="status">{state.readingError} <button onClick={refresh}>重新读取阅读状态</button></p>}
        {state.navigationNotice && <div className="pending-banner" role="status">
          <span>{state.navigationNotice.text}</span>
          {state.navigationNotice.undo && <button onClick={()=>safely(commands.setSessionNavigation(state.navigationNotice.undo))}>撤销归档</button>}
          <button onClick={commands.clearNavigationNotice}>关闭提示</button>
        </div>}
        {session?.navigation?.archived && <div className="pending-banner"><span>此对话已归档，当前只读。恢复后可以继续发送。</span>
          <button disabled={!!workspace?.archived} onClick={()=>safely(commands.setSessionNavigation({sessionId:session.id,expectedRevision:session.navigation.revision,change:{archived:false}}))}>恢复对话</button></div>}
  </>;
}
