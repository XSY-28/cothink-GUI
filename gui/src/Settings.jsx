import React, { useState, useRef, useEffect } from "react";
import { Modal } from "./Modal.jsx";
import { builtinSkillUse } from "./view.js";
import styles from "./Settings.module.css";
import { SessionRow } from "./features/navigation/Navigation.jsx";
import { UpdateSettings, ReleaseNotes, ArchivedSessions } from "./SettingsExtras.jsx";
import { ExecutionCheck } from "./ExecutionCheck.jsx";
import { ProviderSettings } from "./ProviderSettings.jsx";

let nextCheckKey = 1;
const checkRow = (c = { command: "", args: "[]" }) => ({ _id: nextCheckKey++, command: c.command ?? "", args: typeof c.args === "string" ? c.args : JSON.stringify(c.args || []) });

function WorkSettings({ boot, onSave, inspect }) {
  const [validationError, setValidationError] = useState("");
  const existing = boot.work || {},
    execution = existing.execution;
  const workSignature = JSON.stringify(existing);
  const [enabled, setEnabled] = useState(!!execution),
    [image, setImage] = useState(execution?.image || ""),
    [memory, setMemory] = useState(
      execution?.limits?.memoryBytes
        ? execution.limits.memoryBytes / 1048576
        : "",
    ),
    [cpus, setCpus] = useState(execution?.limits?.cpus ?? ""),
    [pids, setPids] = useState(execution?.limits?.pids ?? ""),
    [artifacts, setArtifacts] = useState(
      execution?.artifactPaths?.join("\n") || "",
    );
  const [maxConcurrentRequests, setMaxConcurrentRequests] = useState(existing.maxConcurrentRequests ?? "");
  const [policy, setPolicy] = useState(
    existing.checks === undefined
      ? "auto"
      : existing.checks.length
        ? "custom"
        : "none",
  );
  const [checks, setChecks] = useState(() =>
    existing.checks?.length
      ? existing.checks.map(checkRow)
      : [checkRow()],
  );
  const syncedRef = useRef(workSignature);
  useEffect(() => {
    if (syncedRef.current === workSignature) return;
    syncedRef.current = workSignature;
    const ex = existing.execution;
    setEnabled(!!ex);
    setImage(ex?.image || "");
    setMemory(ex?.limits?.memoryBytes ? ex.limits.memoryBytes / 1048576 : "");
    setCpus(ex?.limits?.cpus ?? "");
    setPids(ex?.limits?.pids ?? "");
    setArtifacts(ex?.artifactPaths?.join("\n") || "");
    setMaxConcurrentRequests(existing.maxConcurrentRequests ?? "");
    setPolicy(existing.checks === undefined ? "auto" : existing.checks.length ? "custom" : "none");
    setChecks(existing.checks?.length ? existing.checks.map(checkRow) : [checkRow()]);
  }, [workSignature]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setValidationError("");
        const work = {};
        if (maxConcurrentRequests !== "") work.maxConcurrentRequests = Number(maxConcurrentRequests);
        if (policy === "none") work.checks = [];
        if (policy === "custom") {
          try {
            work.checks = checks.map((c) => {
              const args = JSON.parse(c.args);
              if (
                !Array.isArray(args) ||
                args.some((value) => typeof value !== "string")
              )
                throw Error("invalid args");
              return { command: c.command, args };
            });
          } catch {
            setValidationError('检查参数需要 JSON 字符串数组，例如 ["test"]。');
            return;
          }
        }
        if (enabled)
          work.execution = {
            engine: "docker",
            image,
            network: "none",
            limits: {
              memoryBytes: Number(memory) * 1048576,
              cpus: Number(cpus),
              pids: Number(pids),
            },
            artifactPaths: artifacts
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
          };
        onSave({ work });
      }}
    >
      {validationError && (
        <p className="error-text" role="alert">
          {validationError}
        </p>
      )}
      <p>
        共享全局设置，对后续任务生效。Shell 与非空正式检查使用固定 Docker
        镜像；不会退回宿主执行。
      </p>
      <div className="inset-note"><strong>{execution ? "Docker 执行环境已配置" : "尚未配置执行环境"}</strong>
        <p>{execution ? "此处显示已保存配置，不代表 Docker 或镜像已经通过现场检查。" : "Shell 与非空正式检查将被阻止；纯问答不需要执行环境。"}</p>
        <p>普通执行并发上限：{existing.maxConcurrentRequests ?? 2}</p>
        <p>当前检查策略：{existing.checks === undefined ? "按项目 package.json 解析" : existing.checks.length ? "使用指定检查命令" : "空检查策略（未验证）"}</p>
      </div>
      {inspect && <ExecutionCheck boot={boot} inspect={inspect} />}
      <details className="settings-advanced"><summary>编辑项目执行设置</summary>
      <label>
        普通执行并发上限
        <input type="number" min="1" step="1" placeholder="2" value={maxConcurrentRequests}
          onChange={e=>setMaxConcurrentRequests(e.target.value)} />
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        配置 Docker 执行环境
      </label>
      {enabled && (
        <>
          <label>
            固定镜像 digest
            <input
              required
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="repository@sha256:…"
            />
          </label>
          <div className="form-grid three">
            <label>
              内存上限（MiB）
              <input
                required
                type="number"
                min="16"
                step="1"
                value={memory}
                onChange={(e) => setMemory(e.target.value)}
              />
            </label>
            <label>
              CPU 上限
              <input
                required
                type="number"
                min="0.01"
                step="any"
                value={cpus}
                onChange={(e) => setCpus(e.target.value)}
              />
            </label>
            <label>
              进程数上限
              <input
                required
                type="number"
                min="2"
                value={pids}
                onChange={(e) => setPids(e.target.value)}
              />
            </label>
          </div>
          <p className="field-note">
            网络固定关闭（network: none）。镜像须已在本机 Docker
            可用，不会在这里拉取镜像。
          </p>
          <label>
            辅助产物目录（相对路径，每行一个）
            <textarea
              rows="2"
              value={artifacts}
              onChange={(e) => setArtifacts(e.target.value)}
              placeholder="node_modules"
            />
          </label>
        </>
      )}
      <label>
        正式检查策略
        <select value={policy} onChange={(e) => setPolicy(e.target.value)}>
          <option value="auto">自动解析项目 package.json 的 test</option>
          <option value="none">空检查策略（未验证）</option>
          <option value="custom">指定检查命令</option>
        </select>
      </label>
      {policy === "custom" && (
        <>
          {checks.map((c, i) => (
            <div className="check-editor" key={c._id ?? i}>
              <label>
                容器内命令
                <input
                  required
                  value={c.command}
                  onChange={(e) =>
                    setChecks((rows) =>
                      rows.map((row, j) =>
                        i === j ? { ...row, command: e.target.value } : row,
                      ),
                    )
                  }
                  placeholder="npm"
                />
              </label>
              <label>
                参数（JSON 数组）
                <input
                  required
                  value={c.args}
                  onChange={(e) =>
                    setChecks((rows) =>
                      rows.map((row, j) =>
                        i === j ? { ...row, args: e.target.value } : row,
                      ),
                    )
                  }
                  placeholder={'["test"]'}
                />
              </label>
              <button
                type="button"
                disabled={checks.length === 1}
                onClick={() =>
                  setChecks((rows) => rows.filter((_, j) => j !== i))
                }
              >
                移除
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setChecks([...checks, checkRow()])}
          >
            ＋ 添加检查
          </button>
        </>
      )}
      <p className="field-note">
        空策略会明确显示“未验证”，不能代表测试通过。命令使用参数数组，不接受宿主绝对路径、秘密环境变量或自定义挂载。
      </p>
      </details>
      <div className="form-actions">
        <button className="primary">保存工作设置</button>
      </div>
    </form>
  );
}
const skillSourceLabels={builtin:"内置",package:"已启用的包",selected:"本地来源"};

function LocalSkillSettings({paths:savedPaths,configured,commands,onSaved}) {
  const [paths,setPaths]=useState(savedPaths),[path,setPath]=useState("");
  const [resolved,setResolved]=useState(null),[busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const savedKey=JSON.stringify(savedPaths);
  const pick=commands.chooseSkillPath ?? window.cothinkDesktop?.chooseProjectDirectory;

  useEffect(()=>{
    setPaths(savedPaths);
  },[savedKey]);

  async function save(event) {
    event.preventDefault();
    if(busy) return;
    setError("");
    setResolved(null);
    setBusy(true);
    try {
      const proposed=[...new Set([...paths,...(path.trim() ? [path.trim()] : [])])];
      const result=await commands.saveLocalSkills({paths:proposed});
      setPaths(result.paths);
      setPath("");
      setResolved(result.skills);
      onSaved();
    } catch(error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className={styles.settingSection} aria-label="本地技能来源">
    <h4>本地技能来源</h4>
    <p className="field-note">选择 SKILL.md 或包含技能的本机目录。保存会核对技能说明和同名来源，下一条任务才会使用新设置。</p>
    <form onSubmit={save}>
      {paths.length ? <ul className={styles.skillPaths}>
        {paths.map(source=><li key={source}>
          <code>{source}</code>
          <button type="button" disabled={busy} aria-label={"移除技能来源 "+source}
            onClick={()=>setPaths(paths.filter(value=>value!==source))}>移除</button>
        </li>)}
      </ul> : <p>还没有保存本地来源。</p>}
      <label>SKILL.md 或目录的绝对路径
        <input autoComplete="off" value={path} onChange={event=>setPath(event.target.value)}
          placeholder="/Users/you/skills/example/SKILL.md" disabled={busy}/>
      </label>
      <div className="form-actions">
        {pick && <button type="button" disabled={busy} onClick={async()=>{
          try {
            const value=await pick();
            if(value) setPath(value);
          } catch(error) {
            setError(error.message);
          }
        }}>{commands.chooseSkillPath ? "选择本地技能…" : "选择技能目录…"}</button>}
        <button className="primary" disabled={!configured || busy || !path.trim() && JSON.stringify(paths)===savedKey}>
          {busy ? "正在核对…" : "保存本地技能来源"}
        </button>
      </div>
    </form>
    {error && <p className="error-text" role="alert">{error}</p>}
    {resolved && <p role="status" className="success-text">本地技能来源已保存。</p>}
    {resolved?.length>0 && <ul className={styles.skillResults}>
      {resolved.map(skill=><li key={skill.name}>
        <strong>{skill.name}</strong> · {skillSourceLabels[skill.sourceKind] ?? "已启用来源"}
        {skill.explicitOnly && " · 仅手动使用"}<p>{skill.description}</p>
      </li>)}
    </ul>}
  </section>;
}

function SkillSettings({boot,session,commands,onSave}) {
  const saved=boot.builtinSkills?.disabled??[],[disabled,setDisabled]=useState(saved),[capabilities,setCapabilities]=useState(null),[failure,setFailure]=useState('');
  const savedKey=JSON.stringify(saved),[skillRevision,setSkillRevision]=useState(0);
  useEffect(()=>{setDisabled(saved);},[savedKey]);
  useEffect(()=>{setCapabilities(null);},[session?.id,boot.active?.taskId]);
  useEffect(()=>{let current=true;setFailure('');
    if(session?.id && commands.getCapabilities)commands.getCapabilities(session.id).then(value=>{if(current)setCapabilities(value);}).catch(error=>{if(current){setFailure(error.message);setCapabilities(null);}});
    return ()=>{current=false;};
  },[session?.id,savedKey,boot.active,skillRevision]);
  return <section aria-label="技能与实际能力">
    <p>内置技能按需读取。修改只影响新任务，已有任务继续使用冻结版本。技能指导不增加文件或脚本权限。</p>
    <form onSubmit={e=>{e.preventDefault();onSave({builtinSkills:{disabled}});}}>
      {(boot.builtinSkills?.names??[]).map(name=><label className="checkbox" key={name}><input type="checkbox" checked={!disabled.includes(name)} onChange={e=>setDisabled(old=>e.target.checked?old.filter(n=>n!==name):[...old,name])}/>{name}{builtinSkillUse[name] && <span className={styles.skillUse}>{builtinSkillUse[name]}</span>}</label>)}
      <p className="field-note">使用外部同名技能前，先禁用内置项，再配置外部来源；两个启用来源同名时会拒绝新任务。</p>
      <button className="primary" disabled={!boot.configured}>保存技能选择</button>
    </form>
    {commands.saveLocalSkills && <LocalSkillSettings paths={boot.localSkillPaths ?? []} configured={boot.configured}
      commands={commands} onSaved={()=>setSkillRevision(revision=>revision+1)} />}
    <h4>{capabilities?.scope==='coordinator'?'协调器与所属执行者的能力':capabilities?.phase==='next-turn'?'下一条对话的能力':'当前角色的能力'}</h4>
    {!session?.id&&<p>打开一条对话后查看其实际能力。</p>}
    {failure&&<p role="alert" className="error-text">{failure}</p>}
    {capabilities&&<>
      <ul>{capabilities.skills.map(skill=><li key={skill.name}><strong>{skill.name}</strong> {skill.version??'版本未声明'}{skill.explicitOnly?' · 仅用户显式选择':''}<p>{skill.description}</p></li>)}</ul>
      {!capabilities.skills.length&&<p>当前没有可用技能。</p>}
      {[{label:capabilities.scope==='coordinator'?'协调器':'当前角色',value:capabilities},...(capabilities.executors??[]).map(value=>({label:'所属执行者 '+value.source.role,value}))].map(({label,value},index)=><section key={value.source?.stageId??index} aria-label={'能力来源 '+label}>
        {capabilities.scope==='coordinator'&&<h4>{label}{value.source?.taskId?' · '+value.source.taskId.slice(0,8):''}</h4>}
        <p>工具：{value.tools.join('、')||'无'}</p>
        <p className="field-note">{value.permissions.fileReadAuthorized?'当前可读取授权范围内的项目文件。':'当前未获项目文件读取权限。'}{value.permissions.fileWrite?'当前允许受管文件写入。':'当前未获文件写入权限。'}{value.permissions.scriptExecution?'当前允许受管脚本执行。':'当前未获脚本执行权限。'}{value.environment.managedExecutionConfigured?'已配置受管执行环境；实际可用性在执行时检查。':'未配置受管执行环境。'}</p>
      </section>)}
      {capabilities.scope==='coordinator'&&!capabilities.executors?.length&&<p className="field-note">尚无已绑定的活动执行者。协调器的权限不代表历史或其他任务的权限。</p>}
      <p className="field-note">上下文检索与派生记要：{capabilities.environment.contextToolsAvailable?'当前分支可用':'当前角色不可用'}。手动整理：{capabilities.environment.contextOrganizationAvailable?'由用户单次触发，会调用模型':'当前角色不可用'}。自动压缩关闭。{capabilities.context?.summary?' 当前有派生摘要，原文仍保留。':''}</p>
      {capabilities.diagnostics.map((d,i)=><p role="alert" key={i} className="error-text">{d.message}</p>)}
    </>}
  </section>;
}
export function Settings({
  boot,
  session,
  theme = "light",
  onTheme,
  showNotes = false,
  onClose,
  onOpenTeam,
  initialTab,
  commands,
}) {
  const [tab, setTab] = useState(["updates","notes"].includes(initialTab) ? "preferences" : initialTab || "providers"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function act(operation, args, message) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation(args);
      setNotice(message || "设置已保存。");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="设置" onClose={onClose} wide>
      <div className={`settings-layout ${styles.layout}`}>
        <nav className={`settings-nav ${styles.navigation}`} aria-label="设置分类">
          {[
            ["archives", "已归档"],
            ["providers", "模型与认证"],
            ["work", "项目执行"],
            ["skills", "技能与能力"],
            ["preferences", "偏好与更新"],
          ].map(([id, label]) => (
            <button
              type="button"
              aria-current={tab === id ? "page" : undefined}
              key={id}
              onClick={() => {
                setTab(id);
                setError("");
                setNotice("");
              }}
            >
              {label}
            </button>
          ))}
          <small>
            CoThink {boot.version}
            <br />
            {boot.updates?.channel === "desktop-local" ? "桌面仅显示本地版本与随包更新记录" : "页面连接本机宿主；查新由宿主访问 npm"}
          </small>
        </nav>
        <div className={`settings-body ${styles.body}`}>
          <h3>
            {
              {
                archives: "已归档",
                providers: "模型与认证",
                work: "项目执行",
                skills: "技能与能力",
                preferences: "偏好与更新",
              }[tab]
            }
          </h3>
          {!boot.configured && tab==="providers" && (
            <div className="inset-note onboarding">
              保存凭据后，回到阵容选择主模型和副模型。配置期间不会发送模型请求。
            </div>
          )}
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="success-text" role="status">
              {notice}
            </p>
          )}
          <fieldset
            disabled={busy || !!boot.active}
            className={`settings-fields ${styles.fields}`}
          >
            {boot.active && (
              <p className="field-note">
                任务进行中，等待结束或停止后再修改认证和执行设置。
              </p>
            )}
            {tab === "providers" && <ProviderSettings boot={boot} commands={commands}
              onSave={args=>act(commands.saveProvider,args,args.metadata ? "模型能力已保存；仅影响后续任务。" : "认证已保存；远端权限尚未验证。")}
              onRemove={commands.removeProvider ? args=>act(commands.removeProvider,args,"已移除本地保存的服务商认证。") : undefined} />}{" "}
            {tab === "work" && (
              <WorkSettings
                boot={boot}
                inspect={commands.inspectExecution}
                onSave={args=>act(commands.saveWorkSettings,args)}
              />
            )}
            {tab === 'skills'&&<SkillSettings boot={boot} session={session} commands={commands} onSave={args=>act(commands.saveBuiltinSkills,args,'技能选择已保存；仅影响新任务。')}/>}
          </fieldset>
          {tab === "providers" && <>
            <p className="field-note">模型阵容由对话顶部统一管理。</p>
            <button type="button" onClick={onOpenTeam}>打开阵容</button>
          </>}
          {tab === "archives" && commands && <ArchivedSessions commands={commands} active={boot.active} workspaces={boot.workspaces} />}
          {boot.active && <button type="button" onClick={()=>commands.openSession(boot.active.sessionId,boot.active.status === "preparing" ? undefined : boot.active.taskId)}>返回运行任务</button>}
          {tab === "preferences" && <>
            <label>界面主题<select value={theme} onChange={e=>onTheme?.(e.target.value)}><option value="light">浅色</option><option value="dark">深色</option><option value="system">跟随系统</option></select></label>
            <p className="field-note">主题保存在{boot.installation==="desktop"?"桌面":"网页"}偏好中。</p>
            <ReleaseNotes notes={boot.releaseNotes} version={boot.version} show={showNotes || initialTab === "notes"} busy={busy} onAcknowledge={()=>act(commands.acknowledgeNotes,undefined,"当前安装版本的更新记录已标为看过。")}/>
            <UpdateSettings state={boot.updates} busy={busy} onCheck={()=>act(commands.checkUpdates,undefined,"检查结束，结果见下方。")} onConfigure={args=>act(commands.configureUpdates,args)}/>
          </>}

        </div>
      </div>
    </Modal>
  );
}
