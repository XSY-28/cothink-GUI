import { join } from "node:path";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createModelRuntime, readModelCatalog, providerModelMetadata } from "./pi-model-runtime.js";
import { positiveInteger } from "./config.js";
import { acquireSessionWriter, privateDirectory, writePrivateBytes, writePrivateJson } from "./storage.js";

const PROVIDER_LOCK_ID = "48b7614a-e0b7-4c05-925a-d33b7deed1d0";
const CUSTOM_APIS = ["openai-completions", "openai-responses", "anthropic-messages"];

function validateProviderId(providerId) {
  if (
    typeof providerId !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(providerId)
  )
    throw Error("服务商 ID 无效。");
}

function validateCustomBaseUrl(baseUrl) {
  let url;
  try { url = new URL(baseUrl); }
  catch { throw Error("服务地址无效。"); }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("服务地址无效。");
  return baseUrl;
}

function validateCustomModel(custom) {
  if (!CUSTOM_APIS.includes(custom.api)) throw Error("协议无效。");
  if (typeof custom.modelId !== "string" || !custom.modelId.trim())
    throw Error("模型 ID 不能为空。");
  validateCustomBaseUrl(custom.baseUrl);
  if (custom.contextWindow !== undefined)
    positiveInteger(custom.contextWindow, "contextWindow");
  if (custom.maxTokens !== undefined)
    positiveInteger(custom.maxTokens, "maxTokens");
  if (custom.reasoning !== undefined && typeof custom.reasoning !== "boolean")
    throw Error("推理能力开关无效。");
  if (
    custom.input !== undefined &&
    (!Array.isArray(custom.input) || !custom.input.length || custom.input.some(v => !["text", "image"].includes(v)))
  )
    throw Error("输入类型无效。");
}

function buildCustomModelEntry(custom) {
  const model = {
    id: custom.modelId.trim(),
    name: custom.name !== undefined && String(custom.name).trim() ? String(custom.name).trim() : custom.modelId.trim(),
    reasoning: custom.reasoning === true,
    input: custom.input ? [...new Set(custom.input)] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  if (custom.contextWindow !== undefined) model.contextWindow = Number(custom.contextWindow);
  if (custom.maxTokens !== undefined) model.maxTokens = Number(custom.maxTokens);
  return model;
}

export async function saveGuiProvider(home, args) {
  const {providerId,apiKey,custom,metadata,expectedModelDigest}=args;
  validateProviderId(providerId);
  if (metadata!==undefined) {
    if (Object.keys(args).some(key=>!["providerId","metadata","expectedModelDigest"].includes(key)))
      throw Error("保存能力不能同时修改认证或自定义服务商。");
    if (!metadata || typeof metadata!=="object" || Array.isArray(metadata) ||
        typeof metadata.modelId!=="string" || !metadata.modelId.trim() ||
        Object.keys(metadata).some(key=>!["modelId","contextWindow","maxTokens","input"].includes(key))) throw Error("模型能力字段无效。");
    const fields=Object.keys(metadata).filter(key=>key!=="modelId");
    if (!fields.length) throw Error("请选择要应用的能力字段。");
    for (const field of fields) {
      if (field==="input") {
        if (!Array.isArray(metadata.input) || !metadata.input.length || metadata.input.some(value=>!["text","image"].includes(value))) throw Error("输入类型无效。");
      } else positiveInteger(metadata[field],field);
      if (typeof expectedModelDigest?.[field]!=="string" || !/^[a-f0-9]{64}$/.test(expectedModelDigest[field])) throw Error("能力核对已失效，请重新核对。");
    }
    const lock=acquireSessionWriter(join(home,"provider-write"),PROVIDER_LOCK_ID);
    try {
      const runtime=await createModelRuntime(home), catalog=readModelCatalog(home);
      const row=providerModelMetadata(runtime,catalog,providerId).find(row=>row.modelId===metadata.modelId);
      if (!row || fields.some(field=>row.expectedModelDigest[field]!==expectedModelDigest[field]))
        throw Object.assign(Error("所选模型能力或路由已变化，请重新核对；原配置未覆盖。"),{code:"MODEL_METADATA_CHANGED"});
      catalog.providers ??= {};
      const provider=catalog.providers[providerId]??={};
      const model=provider.models?.find(model=>model.id===metadata.modelId);
      for (const field of fields) {
        // Preserve override ownership: never shadow an existing explicit override with a base value.
        const target=provider.modelOverrides?.[metadata.modelId]?.[field]!==undefined || !model ?
          ((provider.modelOverrides??={})[metadata.modelId]??={}) : model;
        target[field]=field==="input"?[...new Set(metadata.input)]:Number(metadata[field]);
      }
      writePrivateJson(join(home,"pi/models.json"),catalog,lock.assertOwned);
      return {providerId,modelId:metadata.modelId,saved:true,verified:false};
    } finally {lock.release();}
  }
  const appendModel = !!custom?.appendModel;
  if (!appendModel || (apiKey !== undefined && apiKey !== "")) {
    if (typeof apiKey !== "string" || !apiKey.trim() || /[\r\n]/.test(apiKey))
      throw Error("API key 不能为空或包含换行。");
  }
  if (custom) validateCustomModel(custom);
  const lock = acquireSessionWriter(join(home, "provider-write"), PROVIDER_LOCK_ID);
  try {
    const runtime = await createModelRuntime(home);
    if (custom) {
      privateDirectory(join(home, "pi"));
      const modelsPath = join(home, "pi/models.json");
      const previousExists = existsSync(modelsPath);
      const previousBytes = previousExists ? readFileSync(modelsPath) : null;
      const catalog = readModelCatalog(home);
      catalog.providers ??= {};
      const entry = buildCustomModelEntry(custom);
      if (appendModel) {
        const existing = catalog.providers[providerId];
        if (!existing || !Array.isArray(existing.models))
          throw Error("未找到对应的自定义服务商，无法追加模型。");
        if (existing.models.some(m => m.id === entry.id))
          throw Error(`自定义服务商 ${providerId} 中已存在模型 ${entry.id}。`);
        existing.models.push(entry);
      } else {
        if (catalog.providers[providerId] || runtime.getProvider(providerId) || runtime.getProviderAuthStatus(providerId).configured)
          throw Error("该服务商或认证 ID 已存在，请使用现有服务商，或为新地址选择不同的配置 ID。");
        catalog.providers[providerId] = {
          baseUrl: custom.baseUrl,
          api: custom.api,
          models: [entry],
        };
      }
      writePrivateJson(modelsPath, catalog, lock.assertOwned);
      try {
        await runtime.refresh({ allowNetwork: false });
        if (typeof apiKey === "string" && apiKey.trim()) {
          await runtime.login(providerId, "api_key", {
            prompt: async () => apiKey,
            notify() {},
          });
        }
      } catch (error) {
        // Roll back catalog changes so a failed login never leaves an orphaned custom provider.
        try {
          if (previousExists) writePrivateBytes(modelsPath, previousBytes, lock.assertOwned);
          else rmSync(modelsPath, { force: true });
        } catch {}
        throw Error("认证未完成，已恢复原模型目录；请检查服务商配置和本机存储权限。");
      }
    } else {
      const provider = runtime.getProvider(providerId);
      if (!provider) throw Error("服务商不可用。");
      if (!provider.auth?.apiKey?.login)
        throw Error(
          provider.auth?.oauth
            ? "此服务商支持浏览器 OAuth 登录，请使用下方的 OAuth 授权入口。"
            : "此服务商仅支持环境变量或终端认证，请检查环境配置。",
        );
      try {
        await runtime.login(providerId, "api_key", {
          prompt: async () => apiKey,
          notify() {},
        });
      } catch {
        throw Error("认证未完成；请检查服务商认证方式和本机存储权限。");
      }
    }
    return { providerId, saved: true, verified: false };
  } finally {
    lock.release();
  }
}

export async function removeGuiProvider(home, { providerId, deleteCustom = false } = {}) {
  validateProviderId(providerId);
  const lock = acquireSessionWriter(join(home, "provider-write"), PROVIDER_LOCK_ID);
  try {
    const authPath = join(home, "pi/auth.json");
    let authRemoved = false;
    if (existsSync(authPath)) {
      let auth;
      try { auth = JSON.parse(readFileSync(authPath, "utf8")); }
      catch { throw Error("本地认证文件损坏，无法清除认证。"); }
      if (auth && typeof auth === "object" && Object.hasOwn(auth, providerId)) {
        delete auth[providerId];
        writePrivateJson(authPath, auth, lock.assertOwned);
        authRemoved = true;
      }
    }
    let customDeleted = false;
    if (deleteCustom) {
      const modelsPath = join(home, "pi/models.json");
      const catalog = readModelCatalog(home);
      if (catalog.providers && Object.hasOwn(catalog.providers, providerId)) {
        delete catalog.providers[providerId];
        writePrivateJson(modelsPath, catalog, lock.assertOwned);
        customDeleted = true;
      }
    }
    return { providerId, authRemoved, customDeleted };
  } finally {
    lock.release();
  }
}
