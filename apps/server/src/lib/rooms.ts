import { timingSafeEqual } from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { seal, open } from "@repo/ai";
import { prismaClient } from "@repo/db/client";
import { getUserId, JWT_SECRET, type HasHeaders } from "./auth.ts";

export function signRoomToken(roomId: number, userId: string): string {
  return jwt.sign({ purpose: "room", roomId, userId }, JWT_SECRET, { expiresIn: "30d" });
}

export function roomTokenOk(token: unknown, roomId: number, userId: string): boolean {
  try {
    const d = jwt.verify(String(token ?? ""), JWT_SECRET) as jwt.JwtPayload;
    return d.purpose === "room" && d.roomId === roomId && d.userId === userId;
  } catch {
    return false;
  }
}

// rooms are only ever looked up by their random id (or code), never by number
export function parseRoomId(raw: unknown): string | null {
  const s = String(raw ?? "");
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s) ? s : null;
}

export const hashRoomPassword = (pw: string) => bcrypt.hash(pw, 10);

// old rooms stored plain-text passwords, so both forms are accepted
export async function roomPasswordOk(stored: string, given: string): Promise<boolean> {
  if (stored.startsWith("$2")) return bcrypt.compare(given, stored);
  const a = Buffer.from(stored), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Room = NonNullable<Awaited<ReturnType<typeof prismaClient.room.findUnique>>>;

export type Denied = { status: number; body: { message: string; needsPassword?: boolean } };

// owner, anyone signed in for an open room, or a room pass holder
export async function roomAccess(req: HasHeaders, rawRoomId: unknown): Promise<{ userId: string; room: Room } | Denied> {
  const userId = await getUserId(req);
  if (!userId) return { status: 401, body: { message: "Unauthorized" } };
  const publicId = parseRoomId(rawRoomId);
  if (!publicId) return { status: 400, body: { message: "Invalid room ID" } };
  const room = await prismaClient.room.findUnique({ where: { publicId } });
  if (!room) return { status: 404, body: { message: "Room not found." } };
  if (room.password && room.adminId !== userId && !roomTokenOk(req.get("x-room-token"), room.id, userId)) {
    return { status: 403, body: { message: "This room is password protected.", needsPassword: true } };
  }
  return { userId, room };
}

// encrypted copy so the owner can see the password again
export function sealRoomPassword(plain: string): string | null {
  try {
    const s = seal(plain);
    return [s.iv, s.authTag, s.ciphertext].map((b) => b.toString("base64")).join(".");
  } catch {
    return null;
  }
}

export function openRoomPassword(sealed: string | null): string | null {
  if (!sealed) return null;
  try {
    const [iv, authTag, ciphertext] = sealed.split(".").map((p) => Buffer.from(p, "base64"));
    return open({ iv: iv!, authTag: authTag!, ciphertext: ciphertext!, keyVersion: 1 });
  } catch {
    return null;
  }
}
