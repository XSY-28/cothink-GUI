const {dirname}=require('node:path');
const {appendFileSync,existsSync,mkdirSync,readFileSync,renameSync,rmSync,statSync,writeFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');

const MAX_HOST_LOG_BYTES=256*1024;
const validTheme=value=>value==='light'||value==='dark'||value==='system';

function writeAtomic(filePath, content) {
  mkdirSync(dirname(filePath),{recursive:true});
  const temporary=filePath+'.'+randomUUID()+'.tmp';
  writeFileSync(temporary,content,{mode:0o600,flag:'wx'});
  try { renameSync(temporary,filePath); }
  catch(error) { rmSync(temporary,{force:true});throw error; }
}

function appendHostLog(logPath, chunk) {
  try {
    mkdirSync(dirname(logPath),{recursive:true});
    if(existsSync(logPath) && statSync(logPath).size > MAX_HOST_LOG_BYTES) {
      rmSync(logPath,{force:true});
    }
    appendFileSync(logPath,chunk,{mode:0o600});
  } catch { /* Logging is best-effort diagnostics only. */ }
}

function readInitialWindowBounds(boundsPath, screen) {
  const defaults={width:1280,height:880,maximized:false};
  try {
    const raw=JSON.parse(readFileSync(boundsPath,'utf8'));
    if(!raw || typeof raw!=='object') return defaults;
    const width=Number.isFinite(raw.width)?Math.max(760,Math.min(4096,Math.round(raw.width))):defaults.width;
    const height=Number.isFinite(raw.height)?Math.max(560,Math.min(2560,Math.round(raw.height))):defaults.height;
    const bounds={width,height,maximized:raw.maximized===true};
    if(Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      const rect={x:Math.round(raw.x),y:Math.round(raw.y),width,height};
      const display=screen?.getDisplayMatching?.(rect)?.workArea;
      if(!display || (rect.x < display.x + display.width - 80 && rect.x + rect.width > display.x + 80 &&
          rect.y < display.y + display.height - 60 && rect.y + rect.height > display.y + 40)) {
        bounds.x=rect.x;
        bounds.y=rect.y;
      }
    }
    return bounds;
  } catch { return defaults; }
}

function readSavedTheme(themePath, nativeTheme) {
  let savedTheme=null;
  try {
    const rawTheme=readFileSync(themePath,'utf8').trim();
    if(validTheme(rawTheme)) savedTheme=rawTheme;
  } catch {}
  if(savedTheme && nativeTheme) {
    try { nativeTheme.themeSource=savedTheme; } catch {}
  }
  const isDark=savedTheme==='dark'||(savedTheme==='system'&&!!nativeTheme?.shouldUseDarkColors);
  return {savedTheme,isDark};
}

function buildAppMenuTemplate({build,requestQuit,focus,onReopenSavedPage,dialog}) {
  const appSubmenu=[
    {label:'关于 CoThink',click:()=>dialog.showMessageBox({title:'CoThink',message:`CoThink ${build.backendVersion}`,detail:`构建标识：${build.buildId}\n独立桌面本地候选；尚未签名、公证或发布。`})},
    ...(process.platform==='darwin'?[{type:'separator'},{role:'hide',label:'隐藏 CoThink'},{role:'hideOthers',label:'隐藏其他应用'},{role:'unhide',label:'全部显示'}]:[]),
    {type:'separator'},
    {label:'退出 CoThink',accelerator:'CmdOrCtrl+Q',click:requestQuit},
  ];
  return [
    {label:'CoThink',submenu:appSubmenu},
    {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
    {label:'视图',submenu:[{role:'resetZoom',label:'实际大小'},{role:'zoomIn',label:'放大'},{role:'zoomOut',label:'缩小'},{type:'separator'},{role:'togglefullscreen',label:'全屏'}]},
    {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'close',label:'关闭窗口'},{label:'显示 CoThink',click:focus},{type:'separator'},{label:'重新打开已保存页面',click:onReopenSavedPage}]},
  ];
}

function showContextMenu(Menu, win, params) {
  if(!params || (!params.isEditable && !params.selectionText)) return;
  const items=[];
  if(params.isEditable){
    items.push({role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'});
  } else if(params.selectionText){
    items.push({role:'copy',label:'复制'});
  }
  if(items.length && Menu.buildFromTemplate) {
    const ctx=Menu.buildFromTemplate(items);
    ctx?.popup?.({window:win});
  }
}

module.exports={validTheme,writeAtomic,appendHostLog,readInitialWindowBounds,readSavedTheme,buildAppMenuTemplate,showContextMenu};
