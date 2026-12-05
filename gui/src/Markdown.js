import React, {createContext,useContext,useEffect,useId,useRef,useState} from "react";
import ReactMarkdown, {defaultUrlTransform} from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {IconAction} from "./Icon.js";
import {copyText} from "./api.js";

const h=React.createElement;
const ImageResolver=createContext(null);
const ReplyPreview=createContext(null);
const trustedTypes=new Set(["image/png","image/jpeg","image/webp"]);
function localImageReference(src) {
  if(/^(?:cothink-)?material:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(src))return true;
  if(!src)return false;
  try {
    const path=decodeURIComponent(src);
    return !/^[\/\\]|[:\\?#\x00-\x1f\x7f]/.test(path) && !path.split("/").includes("..");
  } catch { return false; }
}
function httpsImage(src) {
  if(!/^https:\/\//i.test(src))return null;
  try {
    const url=new URL(src);
    return url.hostname&&!url.username&&!url.password?url:null;
  } catch {return null;}
}

function MarkdownImage({src="",alt=""}) {
  const resolveImage=useContext(ImageResolver);
  const local=localImageReference(src)&&typeof resolveImage==="function";
  const remote=httpsImage(src);
  const [state,setState]=useState({status:"idle"});
  useEffect(()=>{
    if(!local)return;
    let current=true,objectUrl;
    Promise.resolve().then(()=>resolveImage(src)).then(blob=>{
      if(!current)return;
      if(!blob||!trustedTypes.has(blob.type)){
        setState({status:"unavailable"});return;
      }
      objectUrl=URL.createObjectURL(blob);
      setState({status:"loaded",url:objectUrl});
    }).catch(()=>{if(current)setState({status:"unavailable"});});
    return()=>{current=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[local,src,resolveImage]);
  if(state.status==="loaded")return h("img",{className:"markdown-image",src:state.url,alt,
    referrerPolicy:"no-referrer",decoding:"async",onError:()=>setState({status:"unavailable"})});
  return h("span",{className:"image-placeholder"},
    alt?alt+" · ":null,
    remote?remote.hostname:local&&state.status==="idle"?"正在读取图片…":"图片不可用",
    remote&&state.status==="idle"&&h("button",{type:"button",onClick:()=>setState({status:"loaded",url:remote.href})},"加载图片"),
    remote&&state.status==="unavailable"&&h(React.Fragment,null," · 加载失败 · ",
      h("a",{href:remote.href,target:"_blank",rel:"noopener noreferrer"},"打开来源")));
}

const highlightLangs = new Set([
  "js", "javascript", "mjs", "cjs", "jsx", "ts", "typescript", "tsx",
  "py", "python", "json", "css", "sh", "bash", "zsh", "shell",
  "c", "cpp", "cc", "cxx", "h", "hpp", "java", "go", "rs", "rust",
  "sql", "yaml", "yml", "rb", "ruby",
]);

const keywordPattern = "\\b(?:async|await|break|case|catch|class|const|continue|def|default|del|elif|else|enum|export|extends|false|finally|fn|for|from|func|function|if|impl|import|in|interface|is|lambda|let|match|mut|new|None|not|null|or|package|pass|private|pub|public|raise|return|select|self|static|struct|super|switch|this|throw|true|True|False|try|type|typeof|undefined|use|var|void|while|with|yield)\\b";

function buildCodeRegex(lang) {
  const hashComment = /^(?:py|python|sh|bash|zsh|shell|yaml|yml|rb|ruby)$/.test(lang);
  const slashComment = !hashComment && lang !== "json" && lang !== "sql";
  const sqlComment = lang === "sql";
  const parts = [];
  if (slashComment) parts.push("(?<comment>\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)");
  else if (hashComment) parts.push("(?<comment>#[^\\n]*)");
  else if (sqlComment) parts.push("(?<comment>--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)");
  parts.push("(?<string>\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`)");
  if (lang !== "json" && lang !== "css") parts.push(`(?<keyword>${keywordPattern})`);
  parts.push("(?<number>\\b(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b)");
  return new RegExp(parts.join("|"), "g");
}

function highlightCode(source, language) {
  const lang = String(language ?? "").toLowerCase();
  if (!source || !highlightLangs.has(lang) || source.length > 24000) return null;
  const re = buildCodeRegex(lang);
  const out = [];
  let last = 0, idx = 0, m;
  while ((m = re.exec(source)) !== null) {
    if (m.index > last) out.push(source.slice(last, m.index));
    const g = m.groups;
    const cls = g.comment ? "tok-comment" : g.string ? "tok-string" : g.keyword ? "tok-keyword" : "tok-number";
    out.push(h("span", { key: idx++, className: cls }, m[0]));
    last = re.lastIndex;
  }
  if (!out.length) return null;
  if (last < source.length) out.push(source.slice(last));
  return out;
}

/** Converts LaTeX \(...\) and \[...\] delimiters to $...$ / $$...$$ outside code blocks. */
function normalizeMathDelimiters(text) {
  if (!text || (!text.includes("\\(") && !text.includes("\\["))) return text;
  const segments = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g);
  for (let i = 0; i < segments.length; i += 2) {
    segments[i] = segments[i]
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, body) => `\n$$\n${body.trim()}\n$$\n`)
      .replace(/\\\((.+?)\\\)/g, (_, body) => `$${body}$`);
  }
  return segments.join("");
}

function MarkdownCodeBlock({children, node, foldable = false}) {
  const onPreview=useContext(ReplyPreview);
  const block=useRef(null),[status,setStatus]=useState("");
  const copyTimer=useRef(null);
  const [expanded,setExpanded]=useState(false);
  const blockId=useId();
  useEffect(()=>()=>{if(copyTimer.current)clearTimeout(copyTimer.current);},[]);
  const language=node?.children?.[0]?.properties?.className?.find(name=>name.startsWith("language-"))?.slice(9);
  const source=node?.children?.[0]?.children?.[0]?.value??"";
  const previewable=foldable&&onPreview&&(language
    ? /^(html5?|svg)$/i.test(language)
    : /^\s*(?:<!doctype\s+html\b|<html\b|<svg\b)/i.test(source));
  const highlighted = highlightCode(source, language);
  const renderedCode = highlighted ? h("code", { className: language ? `language-${language}` : undefined }, highlighted) : children;
  async function copy() {
    try {
      await copyText(block.current?.textContent??source);
      setStatus("已复制");
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setStatus(""), 2000);
    } catch {setStatus("复制失败，请手动选中");}
  }
  return h("div",{className:"markdown-code-block"},
    h("div",{className:"code-actions"},
      foldable&&h(IconAction,{icon:"chevron",className:"code-toggle",label:(expanded?"收起代码":"展开代码")+(language?" · "+language:""),
        "aria-expanded":expanded,"aria-controls":blockId,onClick:()=>setExpanded(!expanded)},language||"代码"),
      previewable&&h(IconAction,{icon:"preview",label:"预览",onClick:event=>onPreview({source,offset:node?.position?.start?.offset??0},event)}),
      h(IconAction,{icon:"copy",label:"复制代码",onClick:copy}),status&&h("span",{role:"status"},status)),
    h("pre",{id:blockId,ref:block,hidden:foldable&&!expanded},renderedCode));
}

const components={
  img:({src,alt})=>h(MarkdownImage,{key:src,src,alt}),
  pre:MarkdownCodeBlock,
  a:({href,children})=>h("a",{href,target:"_blank",rel:"noreferrer noopener"},children),
};

const replyComponents={...components,pre:props=>h(MarkdownCodeBlock,{...props,foldable:true})};

export function Markdown({text,resolveImage,foldCode=false,onPreview}) {
  const prepared = normalizeMathDelimiters(text || "");
  return h(ReplyPreview.Provider,{value:onPreview},h(ImageResolver.Provider,{value:resolveImage},h(ReactMarkdown,{
    remarkPlugins:[remarkGfm,remarkMath],
    rehypePlugins:[[rehypeKatex,{throwOnError:false,trust:false,strict:"ignore"}]],
    skipHtml:true,
    urlTransform:(url,key,node)=>key==="src"&&node.tagName==="img"&&localImageReference(url)?url:defaultUrlTransform(url),
    components:foldCode?replyComponents:components,
  },prepared)));
}
