import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./helpers/pi-fixture.js";
import { controller, fixtureConversation, fixtureWorkspace, load } from "./helpers/gui-controller-fixture.js";

const { secretValues, createModelRuntime } = await load("src/pi-runtime.js");
const { parseJsonVerdict, reviewFamily, observedIdentity } = await load("src/project-review.js");
const { workModelIdentity } = await load("src/model-roster.js");
const { saveGuiProvider, removeGuiProvider } = await load("src/gui-provider-settings.js");
const { makeProjectFolder, browseProjectFolders } = await load("src/gui-work.js");
const { isGuiFileTask, guiNetworkChoice } = await load("src/gui-turn-options.js");
const { startGuiServer } = await load("src/gui-server.js");
const { Markdown } = await import("../gui/src/Markdown.js");

test("secretValues redacts OAuth tokens and headers without redacting schema fields or crashing on corrupt JSON", (t) => {
  const home = mkdtempSync(join(tmpdir(), "cothink-secrets-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "pi"), { recursive: true });
  writeFileSync(
    join(home, "pi", "auth.json"),
    JSON.stringify({
      openai: { type: "api_key", key: "sk-live-secret-12345" },
      codex: { type: "oauth", access: "oauth-access-token-abcde", refresh: "oauth-refresh-token-fghij" },
    }),
  );
  writeFileSync(
    join(home, "pi", "models.json"),
    JSON.stringify({
      providers: {
        custom: {
          apiKey: "custom-provider-key-9999",
          headers: { Authorization: "Bearer hdr-bearer-token-7777" },
          models: [{ id: "m1", compat: { maxTokensField: "max_completion_tokens" } }],
        },
      },
    }),
  );
  const secrets = secretValues(home);
  assert.ok(secrets.includes("sk-live-secret-12345"));
  assert.ok(secrets.includes("oauth-access-token-abcde"));
  assert.ok(secrets.includes("oauth-refresh-token-fghij"));
  assert.ok(secrets.includes("custom-provider-key-9999"));
  assert.ok(secrets.includes("Bearer hdr-bearer-token-7777"));
  assert.ok(secrets.includes("hdr-bearer-token-7777"));
  assert.ok(!secrets.includes("max_completion_tokens"), "compat field name must never be treated as a secret");

  // Corrupt JSON files must not throw during error redaction.
  writeFileSync(join(home, "pi", "auth.json"), "{corrupt");
  writeFileSync(join(home, "pi", "models.json"), "{corrupt");
  assert.doesNotThrow(() => secretValues(home));
});

test("model normalization, review identity, and fenced JSON verdict parsing work cleanly", () => {
  assert.equal(workModelIdentity({ modelId: "claude-fable-5.2" }), "claude-fable-5-2");
  assert.equal(workModelIdentity({ modelId: "anthropic.claude-fable-5-2" }), "claude-fable-5-2");
  assert.equal(reviewFamily("claude-fable-5-2-20260101"), "claude-fable-5-2");

  const fenced = "```json\n{\"verdict\":\"approve\",\"summary\":\"Looks good\"}\n```";
  assert.deepEqual(parseJsonVerdict(fenced), { verdict: "approve", summary: "Looks good" });
  assert.deepEqual(parseJsonVerdict("{\"verdict\":\"reject\"}"), { verdict: "reject" });

  const codexIdentity = observedIdentity({
    actualModel: { baseUrl: "https://chatgpt.com/backend-api/codex", modelId: "gpt-6.2-sol" },
    transport: { requestOrigin: "https://chatgpt.com", responseOrigin: "https://chatgpt.com" },
    events: [{ response: { model: "gpt-6.2-sol" } }],
  });
  assert.equal(codexIdentity, "gpt-6.2-sol");
  const fableIdentity = observedIdentity({
    actualModel: { baseUrl: "https://api.anthropic.com", modelId: "claude-fable-5-2" },
    transport: { requestOrigin: "https://api.anthropic.com", responseOrigin: "https://api.anthropic.com" },
    events: [{ message: { model: "claude-fable-5-2-20260101" } }],
  });
  assert.equal(fableIdentity, "claude-fable-5-2");
});

test("custom provider supports openai-responses, reasoning, image input, and clean removal", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "cothink-custom-provider-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  await saveGuiProvider(home, {
    providerId: "my-gateway",
    apiKey: "gw-secret-key-0001",
    custom: {
      baseUrl: "https://gateway.example.test/v1",
      api: "openai-responses",
      modelId: "custom-reasoner",
      name: "Custom Reasoner",
      reasoning: true,
      input: ["text", "image"],
      contextWindow: 128000,
      maxTokens: 16384,
    },
  });
  const rt = await createModelRuntime(home);
  const model = rt.getModel("my-gateway", "custom-reasoner");
  assert.ok(model);
  assert.equal(model.api, "openai-responses");
  assert.equal(model.reasoning, true);
  assert.deepEqual(model.input, ["text", "image"]);

  const removed = await removeGuiProvider(home, { providerId: "my-gateway", deleteCustom: true });
  assert.equal(removed.authRemoved, true);
  assert.equal(removed.customDeleted, true);
  const rtAfter = await createModelRuntime(home);
  assert.equal(rtAfter.getModel("my-gateway", "custom-reasoner"), undefined);
});

test("GUI controller & HTTP endpoints support team.update, avatarId update, session.delete, export, and health", async (t) => {
  const f = await fixture(t, () => ({ text: "导出测试回复内容" }));
  const c = await controller(t, f);
  const host = await startGuiServer({ controller: c, open: false });
  t.after(() => host.close());
  const headers = { Authorization: `Bearer ${host.token}` };
  const jsonHeaders = { ...headers, "Content-Type": "application/json", "X-CoThink-GUI-Input": "6" };

  // Health endpoint
  const healthRes = await fetch(`${host.origin}/api/health`, { headers });
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(typeof health.activeHolders, "number");
  assert.equal(typeof health.activeLiveTasks, "number");

  // Team workspace avatarId update
  const ws = await fixtureWorkspace(t, c, { name: "更新头像项目" });
  const updatedWs = await c.action("workspace.update", {
    workspaceId: ws.id,
    expectedRevision: ws.revision,
    change: { avatarId: "barbidou" },
  });
  assert.equal(updatedWs.avatarId, "barbidou");

  // Roster in-place update & global delete without sessionId
  const boot = await c.bootstrap();
  const extra = await c.action("team.save", {
    name: "临时阵容",
    main: f.models.main,
    secondary: f.models.secondary,
  });
  const renamed = await c.action("team.update", {
    id: extra.id,
    name: "已重命名阵容",
    main: f.models.main,
    secondary: f.models.secondary,
  });
  assert.equal(renamed.id, extra.id);
  assert.equal(renamed.name, "已重命名阵容");
  await c.action("team.remove", { teamId: extra.id });
  assert.ok(!(await c.bootstrap()).teams.some((team) => team.id === extra.id));
  assert.ok(boot.teams.length >= 1);

  // Create conversation, export Markdown & JSON, then delete single conversation
  const room = await fixtureConversation(t, c, { workspace: updatedWs });
  await c.action("session.name", { sessionId: room.id, title: "导出与删除测试" });
  const mdRes = await fetch(`${host.origin}/api/session-export?id=${room.id}&format=markdown`, { headers });
  assert.equal(mdRes.status, 200);
  assert.match(await mdRes.text(), /# 导出与删除测试/);

  const jsonRes = await fetch(`${host.origin}/api/session-export?id=${room.id}&format=json`, { headers });
  assert.equal(jsonRes.status, 200);
  const exportedJson = await jsonRes.json();
  assert.equal(exportedJson.id, room.id);
  assert.equal(exportedJson.title, "导出与删除测试");

  const delRes = await fetch(`${host.origin}/api/action`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ action: "session.delete", args: { sessionId: room.id } }),
  });
  assert.equal(delRes.status, 200);
  await assert.rejects(c.session(room.id), /不存在|已删除/);
});

test("folder browser and mkdir block hidden directories and COTHINK_HOME", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cothink-folder-guard-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "cothink-home");
  mkdirSync(home, { recursive: true });
  assert.throws(() => makeProjectFolder({ parent: root, name: ".hidden" }, home), /隐藏/);
  assert.throws(() => makeProjectFolder({ parent: home, name: "sub" }, home), /受保护|数据目录/);
  assert.throws(() => browseProjectFolders(home, home), /受保护|数据目录/);
});

test("turn intent avoids false positives on web-search negation and inline code examples", () => {
  assert.equal(guiNetworkChoice("不要联网搜索，直接回答什么是递归。"), null);
  assert.equal(isGuiFileTask("帮我写一段 Python 读取 config.json 的例子"), false);
  assert.equal(isGuiFileTask("请创建 config.json 文件"), true);
});

test("Markdown normalizes LaTeX delimiters and applies safe syntax highlighting", () => {
  const html = renderToStaticMarkup(
    React.createElement(Markdown, {
      text: "Inline \\(a^2 + b^2 = c^2\\) and display:\n\n\\[\\int_0^1 x\\,dx = \\frac{1}{2}\\]\n\n```js\nconst x = 42;\n// comment\nconst html = '<img onerror=alert(1)>';\n```",
    }),
  );
  assert.match(html, /katex/);
  assert.match(html, /tok-keyword/);
  assert.match(html, /tok-comment/);
  assert.match(html, /tok-number/);
  assert.match(html, /&lt;img onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img\b/);
});
