import {modelName,thinkingPreferenceView} from "../../view.js";
// Compare normalized parameter values, not object key order.
export const rosterParameters = team => JSON.stringify([team.main,...team.secondary].map(r=>[r.provider,r.modelId,thinkingPreferenceView(r.thinkingLevel).level??r.thinkingLevel,r.maxOutputTokens ?? null]));
export const rosterText = team => `主：${modelName(team.main)}；副：${team.secondary.map(modelName).join("、")}`;
export function parameterText(ref) {
  const preference=thinkingPreferenceView(ref.thinkingLevel);
  return `${modelName(ref)} · 思考 ${preference.level??`无效（${String(ref.thinkingLevel)}）`} · ${ref.maxOutputTokens == null ? "未设输出额度" : ref.maxOutputTokens+" tokens"}`;
}
