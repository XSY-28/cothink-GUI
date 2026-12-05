import React, { useState } from "react";
import { Modal } from "./Modal.jsx";

export function PluginDialog({ overlay, onClose, onReload, onRun }) {
  return <Modal title="插件命令" onClose={onClose}>
    <div className="plugin-actions">
      {overlay.error&&<p role="alert" className="error-text">{overlay.error}</p>}
      {!overlay.items ? <p role="status">正在读取插件命令…</p> : <>
        {!overlay.items.length && <p>没有已注册的插件命令。</p>}
        {overlay.items.map(item => <button key={item.name} aria-label={"/" + item.name} onClick={() => onRun(item.name)}><strong>/{item.name}</strong> {item.description}</button>)}
      </>}
      <button disabled={!overlay.items} onClick={onReload}>重载插件</button>
    </div>
  </Modal>;
}

export function HelpDialog({ onClose, onSettings, onTeam }) {
  return <Modal title="CoThink 帮助" onClose={onClose}>
    <div className="dialog-body">
      <p>Enter 发送，Shift+Enter 换行；可从“+”添加材料或选择技能。在“对话操作”中可设置下一条消息的限制。</p>
      <p>快捷键：<code>Cmd/Ctrl+K</code> 搜索对话，<code>Cmd/Ctrl+N</code> 新建对话，<code>Cmd/Ctrl+,</code> 打开设置。</p>
      <p><code>/settings</code> 打开设置，<code>/team</code> 或 <code>/models</code> 打开阵容，<code>/help</code> 打开本页。</p>
      <div className="form-actions"><button onClick={onSettings}>打开设置</button><button onClick={onTeam}>打开阵容</button></div>
    </div>
  </Modal>;
}

export function DeleteSessionDialog({ overlay, onClose, onConfirm }) {
  return <Modal title="删除对话" onClose={onClose}>
    <p>确定永久删除对话「{overlay.row.title}」及其本地记录？此操作无法撤销，项目目录中的文件会保留。</p>
    {overlay.error && <p className="error-text" role="alert">{overlay.error}</p>}
    <div className="form-actions">
      <button disabled={overlay.busy} onClick={onClose}>取消</button>
      <button className="danger" disabled={overlay.busy} onClick={onConfirm}>确认删除</button>
    </div>
  </Modal>;
}

export function WorkspaceRename({initialName, busy, error, onSave, onClose}) {
  const [title, setTitle] = useState(initialName);
  return <Modal title="重命名" onClose={onClose}>
    <form onSubmit={event=>{event.preventDefault();void onSave(title.trim());}}>
      <label>名称<input required maxLength={80} value={title} disabled={busy} onChange={event=>setTitle(event.target.value)}/></label>
      <div className="form-actions"><button className="primary" disabled={busy || !title.trim()}>保存名称</button></div>
      {error && <p className="error-text" role="alert">{error}</p>}
    </form>
  </Modal>;
}
