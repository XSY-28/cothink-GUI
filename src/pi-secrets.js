import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

export function secretValues(home) {
  const values = [];
  const push = (value) => {
    if (typeof value !== "string" || value.length <= 3) return;
    values.push(value);
    const bearer = value.match(/^(?:Bearer|Basic|Token)\s+(\S+)$/i);
    if (bearer && bearer[1].length > 3) values.push(bearer[1]);
  };
  const readJson = (name) => {
    try {
      return JSON.parse(readFileSync(join(home, "pi", name), "utf8"));
    } catch {
      // Never crash error formatting or recovery endpoints when a config file is missing or malformed.
      return null;
    }
  };
  const auth = readJson("auth.json");
  if (auth && typeof auth === "object") {
    const walkAuth = (node) => {
      for (const [k, v] of Object.entries(node ?? {})) {
        if (typeof v === "string") {
          if (/key|token|secret|access|refresh|password|credential|authorization|cookie/i.test(k))
            push(v);
        } else if (v && typeof v === "object") {
          walkAuth(v);
        }
      }
    };
    walkAuth(auth);
  }
  const models = readJson("models.json");
  if (models && typeof models === "object") {
    const collectHeaders = (headers) => {
      if (!headers || typeof headers !== "object") return;
      for (const [k, v] of Object.entries(headers)) {
        if (typeof v === "string" && /authorization|key|token|secret|cookie|auth/i.test(k))
          push(v);
      }
    };
    const walkModels = (node) => {
      for (const [k, v] of Object.entries(node ?? {})) {
        if (k === "apiKey") push(v);
        else if (k === "headers") collectHeaders(v);
        else if (v && typeof v === "object") walkModels(v);
      }
    };
    walkModels(models);
  }
  return [...new Set(values)];
}

// Explicitly selected native extensions are trusted code. Hashes record provenance,
// not permission or an OS sandbox. Agent-sync still controls formal file acceptance.
export function auditHostResources(paths = [], cwd = process.cwd()) {
  return paths.map((path) => {
    const absolute = realpathSync(resolve(cwd, path));
    return {
      path: absolute,
      sha256: createHash("sha256").update(readFileSync(absolute)).digest("hex"),
      kind: "extension",
    };
  });
}
