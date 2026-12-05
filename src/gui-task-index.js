import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readTask, readRequest } from "./task.js";
import { workConfirmationBlocker } from "./project-turn.js";
import { hasFileWork, taskSummaryRequests } from "./gui-process-projection.js";
import { finalGuiText, guiDeliverySummary } from "./gui-projection.js";

/** Stat-keyed task summary index; disposable, never a source of truth. */
export function createGuiTaskIndex({ home, taskCache, fileResultRevision }) {
  const signature = path => {
    try { const s = statSync(path); return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`; }
    catch (e) { return e.code === "ENOENT" ? "missing" : "unreadable"; }
  };
  const finalRequests = record => record.requestIds.filter(id=>id===record.finalCallId)
    .map(id=>readRequest(home,record.id,id));
  function taskIndex() {
    let files;
    try { files = readdirSync(join(home, "tasks")).filter(n => n.endsWith(".json")); }
    catch (e) { if (e.code === "ENOENT") return {records: [], errors: []}; throw e; }
    const records = [], errors = [];
    const fileSet = new Set(files);
    for (const name of files) {
      const id = name.slice(0, -5), path = join(home, "tasks", name);
      let cached = taskCache.get(id);
      const stamp = signature(path);
      const dependencies = (ids, taskIds = []) => [
        ...ids.map(r => [r, signature(join(home, "requests", r + ".json")),
          signature(join(home, "requests", r + ".events.jsonl"))]),
        ...taskIds.map(tid => ["t:" + tid, signature(join(home, "tasks", tid + ".json"))]),
      ];
      if (!cached || cached.stamp !== stamp || JSON.stringify(dependencies(cached.requestIds, cached.deliveryTaskIds)) !== cached.dependencies) {
        cached = {stamp, requestIds: [], deliveryTaskIds: [], dependencies: "[]"};
        try {
          const record = readTask(home, id);
          if (!Array.isArray(record.requestIds) || record.requestIds.some(r=>typeof r !== "string" || !/^[0-9a-f-]{36}$/.test(r)) || typeof record.input !== "string" || typeof record.createdAt !== "string") throw Error("task summary");
          const delivery=guiDeliverySummary(home,record);
          if (record.deliveryRef) {
            const depIds = new Set();
            for (const source of delivery.sources ?? []) if (source?.record?.id) depIds.add(source.record.id);
            if (delivery.visualSource?.id) depIds.add(delivery.visualSource.id);
            cached.deliveryTaskIds = [...depIds].sort();
          }
          cached.value = {id: record.id, sessionId: record.sessionId, submissionId: record.submissionId, editorEditId:record.editorEditId,
            createdAt: record.createdAt, cancelSettledAt: record.cancelSettledAt ?? null, input: record.input, status: delivery.status, error:delivery.error,
            origin:record.origin,sourceLeaf:record.sourceLeaf,sourceSnapshot:record.sourceSnapshot,contextResult:record.contextResult,singleModel: record.singleModel, flow:record.flow, proposal:record.proposal,proposalRef:record.proposalRef,confirmationIntent:record.confirmationIntent,fileContinuationIntent:record.fileContinuationIntent,fileContinuationError:record.fileContinuationError,confirmationBlocker:workConfirmationBlocker(record),projectPreparationBlocked:record.projectPreparationBlocked,continuationSource:record.continuationSource,materials:record.materials,inputDigest:record.inputDigest,hasWork:hasFileWork(record), finalText: ""};
          const {requestIds,failedModel}=taskSummaryRequests(home,record,cached.value);
          cached.requestIds=requestIds;
          cached.value.failedModel=failedModel;
          try {
            cached.value.finalText = finalGuiText(record, finalRequests(record),home);
            cached.value.resultRevision = fileResultRevision({...record,status:delivery.status,error:delivery.error},cached.value.finalText);
            cached.value.endedAt = record.endedAt ?? null;
          } catch { cached.value.historyError = "任务请求记录损坏、缺失或不可用；原文件保留。"; }
        } catch { cached.error = "任务记录损坏或版本不支持；原文件保留，未知提交不自动重发。"; }
        cached.dependencies = JSON.stringify(dependencies(cached.requestIds, cached.deliveryTaskIds));
        taskCache.set(id, cached);
      }
      if (cached.error) errors.push({taskId: id, error: cached.error});
      else records.push(cached.value);
    }
    for (const id of taskCache.keys()) if (!fileSet.has(id + ".json")) taskCache.delete(id);
    records.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    return {records, errors};
  }
  return { signature, finalRequests, taskIndex };
}
