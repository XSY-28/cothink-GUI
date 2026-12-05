import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { GUI_MATERIAL_CAPABILITIES } from "./gui-materials.js";
import { createGuiController } from "./gui-controller.js";
import { GUI_INPUT_VERSION } from "./gui-turn-options.js";
import {
  actions, attachSseClient, fail, inside, jsonBody, mapControllerError,
  maxConcurrentUploads, mime, openBrowser, pageNumber, query,
} from "./gui-server-http.js";

/** Loopback transport only; controller owns all durable task and session facts. */
export async function startGuiServer({ home, cwd = process.cwd(), port = 0, open = true, suggestedProject = cwd, installation = "browser", controller, assetDirectory = fileURLToPath(new URL("../gui/dist", import.meta.url)) }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("GUI 端口必须是 0—65535 的整数。");
  controller ??= await createGuiController({ home, cwd, suggestedProject, installation });
  const token = randomBytes(32).toString("base64url"),
    bearer = Buffer.from(`Bearer ${token}`),
    clients = new Set();
  let authority, origin, closing, shuttingDown = false, activeUploads = 0;
  const call = async (method, ...args) => {
    try { return await controller[method](...args); }
    catch (error) {
      // The controller's public methods redact credentials, including newly entered keys.
      throw mapControllerError(error, token);
    }
  };
  const headers = {
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
    get "Content-Security-Policy"() {
      return `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob: https:; font-src 'self'; frame-src blob: ${origin}/reply-preview.html; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`;
    },
  };
  const send = (res, status, value, type = "application/json; charset=utf-8") => {
    res.writeHead(status, { ...headers, "Content-Type": type });
    res.end(type.startsWith("application/json") ? JSON.stringify(value ?? null) : value);
  };
  const server = createServer(async (req, res) => {
    try {
      if (closing || shuttingDown) throw fail(503, "GUI 宿主正在关闭。");
      if (req.headers.host !== authority || (req.headers.origin !== undefined && req.headers.origin !== origin))
        throw fail(403, "Host 或 Origin 不受信任。");
      if (!req.url?.startsWith("/") || req.url.startsWith("//")) throw fail(400, "请求路径无效。");
      const url = new URL(req.url, origin);
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        const supplied = Buffer.from(req.headers.authorization ?? "");
        if (supplied.length !== bearer.length || !timingSafeEqual(supplied, bearer))
          throw fail(403, "需要本次启动凭据。");
        if(url.pathname==="/api/materials"){
          if(req.method==="POST"){
            query(url,["ownerId","uploadId"]);
            if(activeUploads>=maxConcurrentUploads)throw fail(429,"同时上传的材料过多，请稍后再试。");
            if(req.headers["x-cothink-gui-input"]!==GUI_INPUT_VERSION)
              throw Object.assign(fail(409,"需要新版 CoThink 界面。"),{code:"GUI_INPUT_UPGRADE"});
            if(req.headers["content-type"]!=="application/octet-stream")throw fail(415,"材料上传需要二进制请求。");
            const length=req.headers["content-length"];
            if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)>GUI_MATERIAL_CAPABILITIES.imageBytes))
              throw Object.assign(fail(413,"材料超过二进制上传上限。"),{code:"MATERIAL_LIMIT"});
            const abort=new AbortController();
            const onClose=()=>{if(!res.writableEnded)abort.abort();};
            res.once("close",onClose);
            activeUploads++;
            try {
              const uploaded=await call("materialUpload",{ownerId:url.searchParams.get("ownerId"),uploadId:url.searchParams.get("uploadId"),
                body:req.iterator({destroyOnReturn:false}),signal:abort.signal,stop:()=>req.destroy()});
              if(!res.destroyed)return send(res,200,uploaded);
              return;
            } finally {activeUploads--;res.removeListener("close",onClose);}
          }
          if(req.method!=="GET")throw fail(405,"请求方法不允许。");
          query(url,["ownerId","uploadId","id","sha256","taskId"],["ownerId"]);
          const args=Object.fromEntries(url.searchParams);
          if(!args.id){
            if(args.sha256||args.taskId)throw fail(400,"缺少材料 ID。");
            return send(res,200,await call("materialQuery",args));
          }
          if(args.uploadId)throw fail(400,"请选择上传状态或材料字节。");
          const {manifest,bytes}=await call("materialRead",args);
          return send(res,200,bytes,manifest.mediaType.startsWith("text/")?"text/plain; charset=utf-8":manifest.mediaType);
        }
        const actionRoute = url.pathname === "/api/action";
        if (req.method !== (actionRoute ? "POST" : "GET")) throw fail(405, "请求方法不允许。");
        if (actionRoute) {
          query(url, []);
          const body = await jsonBody(req);
          if (!body || typeof body !== "object" || Array.isArray(body) ||
              Object.keys(body).some((k) => !["action", "args"].includes(k)) ||
              !actions.has(body.action) || !body.args || typeof body.args !== "object" || Array.isArray(body.args))
            throw fail(400, "操作或参数无效。");
          const receiptOnly=req.headers["x-cothink-gui-input"]!==GUI_INPUT_VERSION;
          if (body.action !== "project.inspect" && body.action !== "task.submit" && receiptOnly)
            throw Object.assign(fail(409,"需要新版 CoThink 界面。请重新打开应用；已保存草稿和历史保留。"),{code:"GUI_INPUT_UPGRADE"});
          return send(res, 200, await call("action", body.action, body.args,{receiptOnly}));
        }
        if (url.pathname === "/api/events") {
          query(url, []);
          attachSseClient({ req, res, headers, clients, controller });
          return;
        }
        if (url.pathname === "/api/health") {
          query(url, []);
          return send(res, 200, await call("health"));
        }
        if (url.pathname === "/api/session-export") {
          query(url, ["id", "format"], ["id"]);
          const format = url.searchParams.get("format") ?? "markdown";
          const exported = await call("exportSession", url.searchParams.get("id"), format);
          const filename = encodeURIComponent(exported.filename).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
          res.writeHead(200, {
            ...headers,
            "Content-Type": exported.mediaType,
            "Content-Length": exported.bytes.length,
            "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
          });
          return res.end(exported.bytes);
        }
        if (url.pathname === "/api/shutdown") {
          query(url, []);
          return send(res, 200, await call("shutdownState"));
        }
        if(url.pathname === '/api/context-operation') {query(url,['operationId'],['operationId']);return send(res,200,await call('readContextOperation',url.searchParams.get('operationId')));}
        if (url.pathname === "/api/bootstrap") {
          query(url, []);
          return send(res, 200, await call("bootstrap"));
        }
        if(url.pathname==='/api/capabilities') {
          query(url,['sessionId','draftId'],[]);return send(res,200,await call('getSessionCapabilities',url.searchParams.get('sessionId'),url.searchParams.get('draftId')));
        }
        if(url.pathname==="/api/project-material"){
          query(url,["ownerId","source","version","path"],["ownerId","source","path"]);
          const {mediaType,bytes,sha256,sourceToken}=await call("projectMaterialPreview",Object.fromEntries(url.searchParams));
          res.writeHead(200,{...headers,"Content-Type":mediaType.startsWith("text/")?"text/plain; charset=utf-8":mediaType,
            "X-CoThink-Content-Hash":sha256,"X-CoThink-Material-Source":sourceToken});
          return res.end(bytes);
        }
        if (url.pathname === "/api/sessions") {
          query(url, ["query", "project", "workspaceId", "archived", "cursor", "limit"], []);
          const args = Object.fromEntries(url.searchParams);
          if (url.searchParams.has("project")) args.project = args.project === "" ? null : args.project;
          if (args.workspaceId === "") args.workspaceId = null;
          if (url.searchParams.has("limit")) args.limit = pageNumber(args.limit,50,true);
          return send(res,200,await call("sessions",args));
        }
        if(url.pathname === "/api/file" || url.pathname === "/api/file-diff") {
          const content=url.pathname === "/api/file";
          query(url,content?["taskId","version","path","purpose","draft"]:["taskId","version","path","draft"],["taskId","version","path"]);
          const ref=Object.fromEntries(["taskId","version","path"].map(k=>[k,url.searchParams.get(k)]));
          if(url.searchParams.has("draft")) {
            try {
              const draft=JSON.parse(url.searchParams.get("draft"));
              if(!draft||typeof draft!=="object"||Array.isArray(draft)||Object.keys(draft).length!==2||
                typeof draft.changeId!=="string"||typeof draft.baseVersion!=="string")throw Error();
              ref.draft=draft;
            } catch {throw Object.assign(fail(400, "草稿引用无效。"),{code:"FILE_VERSION_MISMATCH"});}
          }
          if(!content)return send(res,200,await call("fileDiff",ref));
          const purpose=url.searchParams.get("purpose")??"source", result=await call("file",ref,{purpose});
          const filename=encodeURIComponent(result.filename).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
          res.writeHead(200,{...headers,"Content-Type":result.mediaType,"Content-Length":result.bytes.length,
            "Content-Disposition":`${purpose === "download" ? "attachment" : "inline"}; filename*=UTF-8''${filename}`,
            "X-CoThink-Representation":result.representation,"X-CoThink-Version":result.version,
            "X-CoThink-Content-Hash":result.contentHash,"X-CoThink-Source-Hash":result.sourceContentHash});
          return res.end(result.bytes);
        }
        if(url.pathname === "/api/artifact") {
          query(url,["id","ref","index"]);
          return send(res,200,await call("artifact",url.searchParams.get("id"),url.searchParams.get("ref"),pageNumber(url.searchParams.get("index"),0)),"image/png");
        }
        const method = { "/api/files": "files", "/api/session": "session", "/api/session-creation": "sessionCreation", "/api/task": "task", "/api/diff": "diff", "/api/patch": "patch", "/api/output": "output" }[url.pathname];
        if (!method) throw fail(404, "接口不存在。");
        const isOutput = method === "output";
        query(url, isOutput ? ["id", "ref", "offset", "limit"] : ["id"], isOutput ? ["id", "ref"] : ["id"]);
        const id = url.searchParams.get("id");
        if (isOutput) return send(res, 200, await call("output", id, url.searchParams.get("ref"), pageNumber(url.searchParams.get("offset"), 0), pageNumber(url.searchParams.get("limit"), 65536, true)));
        const result = await call(method, id);
        if (method === "patch") return send(res, 200, result, "text/plain; charset=utf-8");
        return send(res, 200, result);
      }
      if (!["GET", "HEAD"].includes(req.method)) throw fail(405, "请求方法不允许。");
      let decoded;
      try { decoded = decodeURIComponent(url.pathname); } catch { throw fail(400, "资源路径无效。"); }
      if (decoded.includes("\0") || decoded.includes("\\") || decoded.split("/").includes("..")) throw fail(403, "资源路径不允许。");
      let root;
      try { root = await realpath(assetDirectory); }
      catch (e) {
        if (e.code !== "ENOENT") throw e;
        return send(res, 503, "GUI 尚未构建。请在源码目录运行 npm run build:gui，然后重新启动 cothink gui。", "text/plain; charset=utf-8");
      }
      let path;
      try {
        path = await realpath(resolve(root, "." + (decoded === "/" ? "/index.html" : decoded)));
      } catch (e) {
        if (["ENOENT", "ENOTDIR"].includes(e.code)) throw fail(404, "资源不存在。");
        throw e;
      }
      if (!inside(root, path)) throw fail(403, "资源路径不允许。");
      if (!(await stat(path)).isFile()) throw fail(404, "资源不存在。");
      const data = await readFile(path);
      const isReplyPreview = relative(root, path).replace(/\\/g, "/").toLowerCase() === "reply-preview.html";
      const previewHeaders = isReplyPreview ? {
        "X-Frame-Options":"SAMEORIGIN", "X-DNS-Prefetch-Control":"off",
        "Content-Security-Policy":"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      } : {};
      res.writeHead(200, { ...headers, ...previewHeaders, "Content-Type": mime[extname(path)] ?? "application/octet-stream", "Content-Length": data.length });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch (error) {
      if(res.destroyed)return;
      if (res.headersSent) return res.end();
      // Controller errors are already redacted; do not echo request bodies, URLs or tokens.
      const message = error.status ? error.message : "操作未完成，请刷新状态并检查配置或已保存记录。";
      send(res, error.status ?? 500, { error: message, ...(error.code ? {code:error.code} : {}), ...(error.workspace && {workspace:error.workspace}) });
    }
  });
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 30_000;
  server.maxRequestsPerSocket = 1000;
  const beginShutdown = () => controller.beginShutdown?.() ?? Promise.resolve({settled:true});
  const shutdownState = () => controller.shutdownState?.() ?? {settled:false};
  let finalizing;
  async function close() {
    if (closing) return closing;
    if (finalizing) return finalizing;
    finalizing=(async()=>{
      const state=await beginShutdown();
      if (!state.settled) throw Object.assign(Error(state.reason || "宿主停止尚未确认。"),{code:"SHUTDOWN_UNSETTLED"});
      shuttingDown = true;
      await controller.close();
      closing = new Promise((yes, no) => {
        for (const client of clients) client.end();
        server.close(e=>e && e.code !== "ERR_SERVER_NOT_RUNNING" ? no(e) : yes());
        server.closeAllConnections();
      });
      return closing;
    })();
    try {return await finalizing;} finally {finalizing=null;}
  }
  try {
    await new Promise((yes, no) => { server.once("error", no); server.listen(port, "127.0.0.1", () => { server.off("error", no); yes(); }); });
    authority = `127.0.0.1:${server.address().port}`;
    origin = `http://${authority}`;
    const url = `${origin}/#token=${token}`;
    void controller.checkForUpdates?.();
    if (open) {
      try { await openBrowser(url); }
      catch { process.stderr.write("无法自动打开浏览器，请使用本次启动链接手动打开。\n"); }
    }
    return { url, token, origin, beginShutdown, shutdownState, close, server };
  } catch (error) {
    await close();
    throw error;
  }
}
