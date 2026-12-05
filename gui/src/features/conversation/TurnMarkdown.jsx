import React, {memo, useCallback, useRef} from "react";
import { Markdown } from "../../Markdown.js";

export const TurnMarkdown = memo(function TurnMarkdown({text,sessionId,taskId,resolveImage,onPreview}) {
  const latestResolve=useRef(resolveImage);
  latestResolve.current=resolveImage;
  const latestPreview=useRef(onPreview);
  latestPreview.current=onPreview;
  const resolve=useCallback(src=>latestResolve.current({sessionId,taskId,src}),[sessionId,taskId]);
  const handlePreview=useCallback((preview,event)=>latestPreview.current?.(taskId,"reply-preview",event,preview),[taskId]);
  return <Markdown text={text} foldCode onPreview={onPreview?handlePreview:undefined} resolveImage={resolveImage?resolve:undefined}/>;
});
