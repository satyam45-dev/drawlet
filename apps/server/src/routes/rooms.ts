import { Router } from "express";
import { randomInt } from "node:crypto";
import { prismaClient } from "@repo/db/client";
import { CreateRoomSchema } from "@repo/common/types";
import { getUserId, bodyOf } from "../lib/auth";
import {
  hashRoomPassword, openRoomPassword, parseRoomId, roomAccess,
  roomPasswordOk, sealRoomPassword, signRoomToken,
} from "../lib/rooms";

export const rooms: Router = Router();

const SLUG_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
const MESSAGES_PAGE = 50;

const publicRoom = (room: { publicId: string; slug: string; name: string | null; password: string | null }) =>
  ({ id: room.publicId, slug: room.slug, name: room.name, hasPassword: !!room.password });

// rehash a legacy plain-text password on first correct use
async function checkRoomPassword(room: { id: number; password: string | null }, given: unknown) {
  if (!room.password || typeof given !== "string" || !given) return false;
  if (!(await roomPasswordOk(room.password, given))) return false;
  if (!room.password.startsWith("$2")) {
    await prismaClient.room.update({ where: { id: room.id }, data: { password: await hashRoomPassword(given) } });
  }
  return true;
}

rooms.get("/rooms", async (req, res) => {
  const userId = await getUserId(req);
  if (!userId) return void res.status(403).json({ message: "Unauthorized" });

  const owned = await prismaClient.room.findMany({ where: { adminId: userId }, orderBy: { createdAt: "desc" } });
  return void res.json({
    rooms: owned.map(({ password, passwordSealed, publicId, ...room }) => ({
      ...room,
      id: publicId,
      hasPassword: !!password,
      password: password ? openRoomPassword(passwordSealed) : null,
    })),
  });
});

rooms.post("/rooms", async (req, res) => {
  const userId = await getUserId(req);
  if (!userId) return void res.status(403).json({ message: "Unauthorized" });

  const parsed = CreateRoomSchema.safeParse(bodyOf(req));
  if (!parsed.success) return void res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Incorrect Inputs" });

  let slug: string;
  do {
    slug = Array.from({ length: 8 }, () => SLUG_CHARS[randomInt(SLUG_CHARS.length)]).join("");
  } while (await prismaClient.room.findUnique({ where: { slug } }));

  const password = parsed.data.password?.trim();
  const room = await prismaClient.room.create({
    data: {
      slug,
      name: parsed.data.name,
      adminId: userId,
      password: password ? await hashRoomPassword(password) : null,
      passwordSealed: password ? sealRoomPassword(password) : null,
    },
  });
  return void res.json({ roomId: room.publicId, slug: room.slug, password: password || null });
});

rooms.get("/join/:slug", async (req, res) => {
  const room = await prismaClient.room.findUnique({ where: { slug: req.params.slug } });
  return void res.json({ room: room ? publicRoom(room) : null });
});

rooms.post("/join/:slug", async (req, res) => {
  const userId = await getUserId(req);
  if (!userId) return void res.status(401).json({ message: "Sign in to join a room." });

  const room = await prismaClient.room.findUnique({ where: { slug: req.params.slug } });
  if (!room) return void res.status(404).json({ message: "Room not found." });

  if (room.password && room.adminId !== userId) {
    const { password } = bodyOf(req);
    if (typeof password !== "string" || !password) return void res.status(401).json({ message: "This room is password protected." });
    if (!(await checkRoomPassword(room, password))) return void res.status(401).json({ message: "Incorrect room password." });
  }
  return void res.json({ roomId: room.publicId, roomToken: signRoomToken(room.id, userId) });
});

rooms.post("/rooms/:roomId/access", async (req, res) => {
  const access = await roomAccess(req, req.params.roomId);
  if (!("status" in access)) {
    return void res.json({ roomToken: signRoomToken(access.room.id, access.userId), room: publicRoom(access.room) });
  }
  if (access.status !== 403) return void res.status(access.status).json(access.body);

  const { password } = bodyOf(req);
  const room = await prismaClient.room.findUnique({ where: { publicId: parseRoomId(req.params.roomId)! } });
  const userId = await getUserId(req);
  if (!room || !userId || !(await checkRoomPassword(room, password))) {
    return void res.status(403).json({ message: "Incorrect room password.", needsPassword: true });
  }
  return void res.json({ roomToken: signRoomToken(room.id, userId), room: publicRoom(room) });
});

rooms.get("/rooms/:roomId/board", async (req, res) => {
  const access = await roomAccess(req, req.params.roomId);
  if ("status" in access) return void res.status(access.status).json(access.body);
  const roomId = access.room.id;

  const snapshot = await prismaClient.boardEvent.findFirst({
    where: { roomId, kind: "snapshot" },
    orderBy: { id: "desc" },
  });

  // upTo is the last event the snapshot covers, newer ones replay on top
  let upTo = 0;
  let shapes: unknown[] = [];
  if (snapshot) {
    try {
      const parsed = JSON.parse(snapshot.payload);
      upTo = parsed.upTo ?? 0;
      shapes = parsed.shapes ?? [];
    } catch {}
  }

  const events = await prismaClient.boardEvent.findMany({
    where: { roomId, kind: { not: "snapshot" }, id: { gt: upTo } },
    orderBy: { id: "asc" },
    select: { id: true, payload: true },
  });

  return void res.json({ shapes, events: events.map((e) => e.payload), lastEventId: events.at(-1)?.id ?? upTo });
});

rooms.get("/rooms/:roomId/messages", async (req, res) => {
  const access = await roomAccess(req, req.params.roomId);
  if ("status" in access) return void res.status(access.status).json(access.body);

  const before = Number(req.query.before ?? 0);
  const rows = await prismaClient.chat.findMany({
    where: { roomId: access.room.id, ...(before ? { id: { lt: before } } : {}) },
    orderBy: { id: "desc" },
    take: MESSAGES_PAGE,
    include: { user: { select: { name: true } } },
  });

  return void res.json({
    messages: rows.reverse().map((m) => ({
      id: m.id,
      userId: m.userId,
      name: m.user?.name ?? "AI",
      kind: m.kind,
      text: m.message,
      meta: m.meta,
      createdAt: m.createdAt,
    })),
    nextCursor: rows.length === MESSAGES_PAGE ? rows[0]?.id : null,
  });
});
