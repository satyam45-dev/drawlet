import { Router, type Response } from "express";
import { prismaClient } from "@repo/db/client";
import {
  IntentSchema, INTENT_SYSTEM,
  DiagramSchema, clamp, DIAGRAM_SYSTEM,
  EvaluationSchema, EVALUATE_SYSTEM,
  EditDiffSchema, EDIT_SYSTEM,
  AnswerSchema, ANSWER_SYSTEM,
  isAIError, seal, fingerprint, last4, validateKey,
} from "@repo/ai";
import { getUserId, bodyOf } from "../lib/auth";
import { roomAccess } from "../lib/rooms";
import { callAI } from "../lib/ai-call";
import { log } from "../lib/log";
import { toRoom } from "../realtime";

export const ai: Router = Router();

const HISTORY_TURNS = 10;
const MODEL_FIELDS = ["modelDiagram", "modelEvaluate", "modelEdit", "modelChat"] as const;

function aiFailure(res: Response, err: unknown, event: string, fallback: string) {
  const e = isAIError(err) ? err : null;
  log("error", event, { userId: res.locals.userId, kind: e?.kind ?? "unhandled", message: e?.message ?? String(err) });
  const status = e?.kind === "auth" ? 402 : e?.kind === "rate_limit" ? 429 : 502;
  res.status(status).json({ message: e?.message ?? fallback });
}

// the assistant checks room access itself, other ai routes just need a login
ai.use(async (req, res, next) => {
  if (req.path === "/assistant") return next();
  const userId = await getUserId(req);
  if (!userId) return void res.status(401).json({ message: "Unauthorized" });
  res.locals.userId = userId;
  next();
});

ai.post("/assistant", async (req, res) => {
  const { roomId, text, board, theme } = bodyOf(req);
  const access = await roomAccess(req, roomId);
  if ("status" in access) return void res.status(access.status).json(access.body);
  const { userId } = access;
  res.locals.userId = userId;
  if (typeof text !== "string" || !text.trim()) return void res.status(400).json({ message: "Say something first." });

  const { id: room, publicId } = access.room;
  const boardView = typeof board === "string" ? board : "(the board is empty)";
  const history = await recentTurns(room);

  try {
    // a cheap routing call keeps each specialised prompt small
    const { result: routed } = await callAI({
      userId, task: "chat", system: INTENT_SYSTEM,
      user: `Board:\n${boardView}\n\nRecent turns:\n${history || "(none)"}\n\nMessage: ${text.trim()}`,
      schema: IntentSchema, schemaName: "intent",
    });
    const { action, instruction, clearFirst } = routed.data;
    log("info", "assistant_routed", { userId, roomId: room, action, reason: routed.data.reason });

    const context = `Board:\n${boardView}\n\nEarlier in this room:\n${history || "(nothing yet)"}\n\nRequest: ${instruction}`;

    if (action === "generate") {
      const { result } = await callAI({
        userId, task: "diagram", system: DIAGRAM_SYSTEM, user: context, schema: DiagramSchema, schemaName: "diagram",
      });
      const diagram = clamp(result.data, theme === "dark" ? "dark" : "light");
      if (diagram.elements.length < 2) throw new Error("The model returned too little to draw.");
      await remember({ id: room, publicId }, userId, `Drew “${diagram.title}”.`, { action, title: diagram.title, nodes: diagram.elements.length });
      return void res.json({ action, diagram, clearFirst, model: result.model, usage: result.usage });
    }

    if (action === "evaluate") {
      const { result } = await callAI({
        userId, task: "evaluate", system: EVALUATE_SYSTEM, user: context, schema: EvaluationSchema, schemaName: "evaluation",
      });
      await remember({ id: room, publicId }, userId, result.data.summary, { action, findings: result.data.findings });
      return void res.json({ action, evaluation: result.data, model: result.model, usage: result.usage });
    }

    if (action === "edit") {
      const { result } = await callAI({
        userId, task: "edit", system: EDIT_SYSTEM, user: context, schema: EditDiffSchema, schemaName: "edit_diff",
      });
      await remember({ id: room, publicId }, userId, result.data.rationale, { action });
      return void res.json({ action, diff: result.data, model: result.model, usage: result.usage });
    }

    const { result } = await callAI({
      userId, task: "chat", system: ANSWER_SYSTEM, user: context, schema: AnswerSchema, schemaName: "answer",
    });
    await remember({ id: room, publicId }, userId, result.data.reply, { action });
    return void res.json({ action, text: result.data.reply, model: result.model, usage: result.usage });
  } catch (err) {
    return void aiFailure(res, err, "assistant_failed", "The assistant could not reply.");
  }
});

ai.post("/diagram", async (req, res) => {
  const { prompt } = bodyOf(req);
  if (typeof prompt !== "string" || prompt.trim().length < 3) {
    return void res.status(400).json({ message: "Describe what you want to draw." });
  }
  try {
    const { result } = await callAI({
      userId: res.locals.userId, task: "diagram", system: DIAGRAM_SYSTEM, user: prompt.trim(),
      schema: DiagramSchema, schemaName: "diagram",
    });
    const diagram = clamp(result.data);
    if (diagram.elements.length < 2) return void res.status(502).json({ message: "The model returned too little to draw." });
    return void res.json({ diagram, model: result.model, usage: result.usage });
  } catch (err) {
    return void aiFailure(res, err, "diagram_failed", "Diagram generation failed.");
  }
});

ai.post("/edit", async (req, res) => {
  const { board, instruction } = bodyOf(req);
  if (typeof board !== "string" || typeof instruction !== "string" || instruction.trim().length < 3) {
    return void res.status(400).json({ message: "Say what you want changed." });
  }
  try {
    const { result } = await callAI({
      userId: res.locals.userId, task: "edit", system: EDIT_SYSTEM,
      user: `Board:\n${board}\n\nChange requested: ${instruction.trim()}`,
      schema: EditDiffSchema, schemaName: "edit_diff",
    });
    return void res.json({ diff: result.data, model: result.model, usage: result.usage });
  } catch (err) {
    return void aiFailure(res, err, "edit_failed", "Could not work out an edit.");
  }
});

ai.post("/evaluate", async (req, res) => {
  const { board } = bodyOf(req);
  if (typeof board !== "string" || board.length < 5) {
    return void res.status(400).json({ message: "There is nothing on the board to review." });
  }
  try {
    const { result } = await callAI({
      userId: res.locals.userId, task: "evaluate", system: EVALUATE_SYSTEM, user: `Board:\n${board}`,
      schema: EvaluationSchema, schemaName: "evaluation",
    });
    return void res.json({ evaluation: result.data, model: result.model, usage: result.usage });
  } catch (err) {
    return void aiFailure(res, err, "evaluate_failed", "Evaluation failed.");
  }
});

ai.get("/keys", async (req, res) => {
  const keys = await prismaClient.aICredential.findMany({
    where: { userId: res.locals.userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, provider: true, label: true, last4: true, lastUsedAt: true, lastValidAt: true, createdAt: true },
  });
  return void res.json({ keys });
});

ai.post("/keys", async (req, res) => {
  const { provider = "openai", label, key } = bodyOf(req);
  if (typeof key !== "string" || key.length < 20) return void res.status(400).json({ message: "That does not look like an API key." });

  const check = await validateKey(key);
  if (!check.ok) {
    return check.kind === "auth"
      ? res.status(400).json({ message: "That key was rejected by the provider." })
      : res.status(502).json({ message: "Could not reach the provider to check that key. Try again." });
  }

  const sealed = seal(key);
  try {
    const created = await prismaClient.aICredential.create({
      data: {
        userId: res.locals.userId,
        provider: String(provider),
        label: (typeof label === "string" && label ? label : "My key").slice(0, 40),
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        authTag: sealed.authTag,
        keyVersion: sealed.keyVersion,
        fingerprint: fingerprint(key),
        last4: last4(key),
        lastValidAt: new Date(),
      },
      select: { id: true, provider: true, label: true, last4: true, createdAt: true },
    });
    return void res.status(201).json(created);
  } catch {
    return void res.status(409).json({ message: "You have already added that key." });
  }
});

ai.delete("/keys/:id", async (req, res) => {
  const userId = res.locals.userId;
  const id = req.params.id;
  const { count } = await prismaClient.aICredential.deleteMany({ where: { id, userId } });
  if (count === 0) return void res.status(404).json({ message: "Not found" });
  await prismaClient.aIPreference.updateMany({ where: { userId, credentialId: id }, data: { credentialId: null } });
  return void res.json({ ok: true });
});

ai.get("/preferences", async (req, res) => {
  const preference = await prismaClient.aIPreference.findUnique({ where: { userId: res.locals.userId } });
  return void res.json({ preference });
});

ai.put("/preferences", async (req, res) => {
  const userId = res.locals.userId;
  const body = bodyOf(req);
  const data: Record<string, string | null> = {};
  if ("credentialId" in body) data.credentialId = (body.credentialId as string) ?? null;
  for (const f of MODEL_FIELDS) if (f in body) data[f] = (body[f] as string) ?? null;

  if (data.credentialId) {
    const owned = await prismaClient.aICredential.count({ where: { id: data.credentialId, userId } });
    if (owned === 0) return void res.status(400).json({ message: "Unknown credential" });
  }

  const preference = await prismaClient.aIPreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return void res.json({ preference });
});

ai.get("/usage", async (req, res) => {
  const userId = res.locals.userId;
  const since = new Date();
  since.setDate(since.getDate() - 30);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [rows, freeUsedToday] = await Promise.all([
    prismaClient.aIUsage.groupBy({
      by: ["task"],
      where: { userId, createdAt: { gte: since } },
      _count: true,
      _sum: { costUsd: true, inputTokens: true, outputTokens: true },
    }),
    prismaClient.aIUsage.count({ where: { userId, credentialId: null, createdAt: { gte: today } } }),
  ]);

  return void res.json({
    freeUsedToday,
    byTask: rows.map((r) => ({
      task: r.task,
      calls: r._count,
      costUsd: r._sum.costUsd ?? 0,
      tokens: (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0),
    })),
  });
});

// saves the reply and shows it to the rest of the room
async function remember(room: { id: number; publicId: string }, askedBy: string, message: string, meta: Record<string, unknown>) {
  const row = await prismaClient.chat.create({ data: { roomId: room.id, userId: null, message, kind: "ai", meta: meta as never } });
  toRoom(room.publicId, JSON.stringify({
    // userId is the asker: their client skips it, they already have the http response
    type: "chat_message", roomId: room.publicId, id: row.id, userId: askedBy, name: "AI", kind: "ai", text: message, meta, createdAt: row.createdAt,
  }));
}

async function recentTurns(roomId: number) {
  const rows = await prismaClient.chat.findMany({
    where: { roomId },
    orderBy: { id: "desc" },
    take: HISTORY_TURNS,
    include: { user: { select: { name: true } } },
  });
  return rows
    .reverse()
    .map((m) => {
      const meta = m.meta as { action?: string; title?: string; nodes?: number } | null;
      if (meta?.action === "generate") return `assistant: drew "${meta.title}" (${meta.nodes} nodes)`;
      if (meta?.action === "edit") return `assistant: proposed an edit: ${m.message.slice(0, 160)}`;
      const who = m.kind === "ai" ? "assistant" : (m.user?.name ?? "someone");
      return `${who}: ${m.message.slice(0, 300)}`;
    })
    .join("\n");
}
