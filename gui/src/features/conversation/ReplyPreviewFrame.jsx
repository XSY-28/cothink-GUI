import React, {useRef} from "react";

import {IconAction} from "../../Icon.js";

export function DetailHeader({preview, onClose, onReload}) {
  return <div className="detail-back">{preview
    ? <><strong>网页预览</strong><span className="inline-actions">{onReload && <button type="button" onClick={onReload}>重新加载</button>}<IconAction icon="close" label="关闭预览" onClick={onClose}/></span></>
    : <button onClick={onClose}>← 返回对话</button>}</div>;
}

export function ReplyPreviewFrame({source}) {
  const sent=useRef(false);
  function load(event) {
    if(sent.current)return;
    sent.current=true;
    // The sandbox has an opaque origin. Only send the selected block, once.
    event.currentTarget.contentWindow.postMessage(source,"*");
  }
  return <iframe className="reply-preview-frame" title="网页预览" sandbox="allow-scripts"
    referrerPolicy="no-referrer" src="/reply-preview.html" onLoad={load}/>;
}
