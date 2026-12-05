import { statSync } from "node:fs";
import { join } from "node:path";
import { createModelRuntime, projectModelFacts } from "./pi-runtime.js";
import { secretValues } from "./pi-runtime.js";
import { DEFAULT_THINKING_LEVEL } from "./thinking.js";

function fileStamp(path) {
  try {
    const s = statSync(path);
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
  } catch (error) {
    return error.code === "ENOENT" ? "missing" : "unreadable";
  }
}

/** Caches local Pi model runtime, projected model facts and redaction secrets across reads. */
export function createGuiCatalogService(home) {
  const authPath = join(home, "pi", "auth.json");
  const modelsPath = join(home, "pi", "models.json");
  const stamp = () => `${fileStamp(authPath)}|${fileStamp(modelsPath)}`;

  let cachedSecrets = null;
  let cachedSecretsStamp = null;
  let cachedRuntime = null;
  let cachedRuntimeStamp = null;
  let cachedBootstrapView = null;
  let cachedBootstrapStamp = null;
  let pendingRuntime = null;

  function secrets() {
    const current = stamp();
    if (cachedSecrets && cachedSecretsStamp === current) return cachedSecrets;
    cachedSecrets = secretValues(home);
    cachedSecretsStamp = current;
    return cachedSecrets;
  }

  function invalidate() {
    cachedSecrets = null;
    cachedSecretsStamp = null;
    cachedRuntime = null;
    cachedRuntimeStamp = null;
    cachedBootstrapView = null;
    cachedBootstrapStamp = null;
  }

  async function getRuntime() {
    const current = stamp();
    if (cachedRuntime && cachedRuntimeStamp === current) return cachedRuntime;
    if (pendingRuntime && pendingRuntime.stamp === current) return pendingRuntime.promise;
    const promise = createModelRuntime(home).then((rt) => {
      cachedRuntime = rt;
      cachedRuntimeStamp = current;
      return rt;
    });
    pendingRuntime = { stamp: current, promise };
    try {
      return await promise;
    } finally {
      if (pendingRuntime?.promise === promise) pendingRuntime = null;
    }
  }

  async function bootstrapCatalog() {
    const current = stamp();
    if (cachedBootstrapView && cachedBootstrapStamp === current) return cachedBootstrapView;
    const catalog = await getRuntime();
    const providers = catalog.getProviders().map((p) => ({
      id: p.id,
      name: p.name ?? p.id,
      configured: catalog.hasConfiguredAuth(p.id),
      authKind: !catalog.hasConfiguredAuth(p.id)
        ? null
        : catalog.isUsingOAuth(p.id)
          ? "oauth"
          : catalog.getProviderAuthStatus(p.id)?.source === "environment"
            ? "environment"
            : p.auth?.apiKey
              ? "api_key"
              : "configured",
      oauth: !!p.auth?.oauth?.login,
      apiKey: !!p.auth?.apiKey?.login,
    }));
    const models = await Promise.all(
      catalog
        .getModels()
        .filter((m) => !m.type || m.type === "chat")
        .map((model) =>
          projectModelFacts(catalog, {
            provider: model.provider,
            modelId: model.id,
            thinkingLevel: DEFAULT_THINKING_LEVEL,
          }),
        ),
    );
    cachedBootstrapView = { providers, models };
    cachedBootstrapStamp = current;
    return cachedBootstrapView;
  }

  return { secrets, getRuntime, bootstrapCatalog, invalidate };
}
