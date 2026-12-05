/** Formats a GUI conversation snapshot for user download in Markdown or JSON. */
export function exportGuiSession(sessionData, format = "markdown") {
  if (!["markdown", "json"].includes(format)) {
    throw Object.assign(new Error("导出格式只支持 markdown 或 json。"), { status: 400 });
  }
  const safeBase = (sessionData.title || "conversation")
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60) || "conversation";

  if (format === "json") {
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      id: sessionData.id,
      title: sessionData.title,
      workspaceId: sessionData.workspaceId ?? null,
      team: sessionData.team ?? null,
      turns: (sessionData.turns ?? []).map((t) => ({
        taskId: t.taskId,
        createdAt: t.createdAt,
        endedAt: t.endedAt ?? null,
        status: t.status,
        input: t.input,
        finalText: t.finalText,
        error: t.error ?? null,
        materials: (t.materials ?? []).map((m) => ({ name: m.name, mediaType: m.mediaType ?? null })),
      })),
    };
    return {
      filename: `${safeBase}.json`,
      mediaType: "application/json; charset=utf-8",
      bytes: Buffer.from(JSON.stringify(payload, null, 2) + "\n", "utf8"),
    };
  }

  const lines = [
    `# ${sessionData.title || "CoThink 对话"}`,
    "",
    `- 导出时间：${new Date().toISOString()}`,
    `- 对话 ID：\`${sessionData.id}\``,
    ...(sessionData.team?.name ? [`- 阵容：${sessionData.team.name}`] : []),
    "",
  ];
  for (const [index, turn] of (sessionData.turns ?? []).entries()) {
    lines.push(`---`, "", `## 第 ${index + 1} 轮`, "");
    lines.push(`### 用户`, "", turn.input || "（空输入）", "");
    if (turn.materials?.length) {
      lines.push(`**附件**：${turn.materials.map((m) => m.name || "已保存材料").join("、")}`, "");
    }
    const meta = [turn.status, turn.createdAt].filter(Boolean).join(" · ");
    lines.push(`### CoThink（${meta}）`, "");
    if (turn.finalText) {
      lines.push(turn.finalText, "");
    } else if (turn.error) {
      lines.push(`> 错误：${turn.error}`, "");
    } else {
      lines.push(`*（此轮无最终正文）*`, "");
    }
  }
  return {
    filename: `${safeBase}.md`,
    mediaType: "text/markdown; charset=utf-8",
    bytes: Buffer.from(lines.join("\n"), "utf8"),
  };
}
