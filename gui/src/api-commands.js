/** Thin command wrappers that only need the API client and the management helpers. */
export function createApiCommands({ api, manageTeam, manageWorkspace, readBootstrap, acceptBootstrap, mounted }) {
  return {
    saveBuiltinSkills: async args => {
      try{return await manageTeam('settings.builtinSkills',args);}
      catch(error){if(!error.unknown)throw error;
        const saved=await readBootstrap().catch(()=>null);
        if(saved&&JSON.stringify([...(saved.builtinSkills?.disabled??[])].sort())===JSON.stringify([...args.builtinSkills.disabled].sort())){if(mounted.current)acceptBootstrap(saved);return saved.builtinSkills;}
        throw error;
      }
    },
    exportSession: async (sessionId, format = "markdown") => {
      if (!api.exportSession) throw Error("当前环境不支持导出对话。");
      const { blob, filename } = await api.exportSession(sessionId, format);
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      return { filename };
    },
    createWorkspace: args => manageWorkspace("workspace.create",{workspaceId:crypto.randomUUID(),...args},true),
    deleteWorkspace: workspace => manageWorkspace("workspace.delete",{workspaceId:workspace.id,expectedRevision:workspace.revision}),
    updateWorkspace: (workspace,change) => manageWorkspace("workspace.update",{workspaceId:workspace.id,expectedRevision:workspace.revision,change}),
    bindWorkspace: (workspace,path) => manageWorkspace("workspace.rebind",{workspaceId:workspace.id,expectedRevision:workspace.revision,path,operationId:crypto.randomUUID()}),
    queryWorkspaceRebind: args => api.action("workspace.rebind.query",args),
    saveTeam: args => manageTeam("team.save", args),
    updateTeam: args => manageTeam("team.update", args),
    removeTeam: args => manageTeam("team.remove", args),
    saveProvider: args => manageTeam("provider.save", args),
    removeProvider: args => manageTeam("provider.remove", args),
    inspectProviderMetadata: args => api.action("provider.inspectMetadata",args),
    saveWorkSettings: args => manageTeam("settings.work", args),
    startOAuth:providerId=>api.action("oauth.start",{providerId}),
    getOAuth:operationId=>api.action("oauth.query",{operationId}),
    respondOAuth:(operationId,promptId,value)=>api.action("oauth.respond",{operationId,promptId,value}),
    cancelOAuth:operationId=>api.action("oauth.cancel",{operationId}),
    openOAuth:async operationId=>{const {url}=await api.action("oauth.open",{operationId});window.open(url,"_blank","noopener,noreferrer");},
    inspectExecution:args=>api.action("settings.inspectExecution",args),
    saveLocalSkills:args=>manageTeam("settings.localSkills",args),
    checkUpdates: () => manageTeam("updates.check", {}),
    configureUpdates: args => manageTeam("updates.configure", args),
    listPluginCommands: sessionId => api.action("extension.commands", {sessionId}),
    runPluginCommand: (sessionId, name) => api.action("extension.command", {sessionId, input: "/" + name}),
    reloadPlugins: sessionId => api.action("extension.reload", {sessionId}),
    answerPlugin: (prompt, value, cancelled) => api.action("extension.respond", {sessionId: prompt.sessionId, promptId: prompt.id, value, cancelled}),
    inspectProject: (path,purpose) => api.action("project.inspect", {path,purpose}),
    browseProject: path => api.action("project.browse",{path}),
    mkdirProject: args => api.action("project.mkdir",args),
    readOutput: args => api.read("output", args),
    readImage: args => api.image(args),
    readSession: id => api.read("session",{id}),
    loadFiles: taskId => api.read("files",{id:taskId}),
    readFile: (ref,options) => api.file(ref,options),
    readFileDiff: ref => api.read("file-diff",ref),
    downloadPatch: taskId => api.read("patch",{id:taskId}),
    revealTask: taskId => api.action("task.reveal",{taskId}),
  };
}

const MAX_CACHED_TASKS = 40;
/** Add one task to the cache, evicting others but never the new or selected one. */
export function capTasks(current, value, selectedId) {
  const next = { ...current, [value.id]: value };
  let count = Object.keys(next).length;
  for (const k of Object.keys(next)) {
    if (count <= MAX_CACHED_TASKS) break;
    if (k === value.id || k === selectedId) continue;
    delete next[k];
    count--;
  }
  return next;
}
