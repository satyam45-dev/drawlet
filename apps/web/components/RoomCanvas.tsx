"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { Lock, RefreshCw, Wifi } from "lucide-react";
import { API_URL, WS_URL } from "@/config";
import { roomHeaders, roomPassKey } from "@/lib/room-pass";
import Canvas, { RoomInfo } from "./Canvas";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface OnlineUser {
  userId: string;
  name: string;
}

// closing faster than this after opening counts as a real failure, not a blip
const QUICK_FAILURE_MS = 2000;
const HEARTBEAT_MS = 4 * 60 * 1000;
const MAX_QUICK_FAILURES = 6;

export function RoomCanvas({ roomId }: { roomId: string }) {
  const router = useRouter();
  const [socket, setSocket]           = useState<WebSocket | null>(null);
  const [roomInfo, setRoomInfo]       = useState<RoomInfo | null>(null);
  // only show the waiting card when a join is slow, so fast joins never flash it
  const [slowJoin, setSlowJoin]       = useState(false);
  useEffect(() => {
    if (socket) return;
    const t = setTimeout(() => setSlowJoin(true), 600);
    return () => { clearTimeout(t); setSlowJoin(false); };
  }, [socket]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [gate, setGate] = useState<"checking" | "ok" | "password" | "missing">("checking");
  const [roomPassword, setRoomPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [unlocking, setUnlocking] = useState(false);

  const requestAccess = async (password?: string) => {
    try {
      const res = await axios.post(`${API_URL}/rooms/${roomId}/access`, password ? { password } : {}, {
        headers: roomHeaders(roomId),
      });
      localStorage.setItem(roomPassKey(roomId), res.data.roomToken);
      setRoomInfo(res.data.room);
      setGate("ok");
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : 0;
      if (status === 401) { router.push("/sign-in"); return; }
      if (status === 403) {
        localStorage.removeItem(roomPassKey(roomId));
        setPasswordError(password ? "Incorrect room password." : "");
        setGate("password");
        return;
      }
      setGate("missing");
    }
  };

  useEffect(() => {
    if (!localStorage.getItem("token")) { router.push("/sign-in"); return; }
    // a new roomId must re-gate before the canvas shows
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGate("checking");
    // a room code in the url would open a canvas that saves nowhere, so swap in the id
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(roomId)) {
      axios.get(`${API_URL}/join/${encodeURIComponent(roomId)}`)
        .then((res) => (res.data.room ? router.replace(`/canvas/${res.data.room.id}`) : setGate("missing")))
        .catch(() => setGate("missing"));
      return;
    }
    requestAccess();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // connect straight to the socket with backoff; a /health poll gets blocked by some ad blockers
  const [connectGen, setConnectGen] = useState(0);
  const [hasFailedOnce, setHasFailedOnce] = useState(false);
  const [gaveUp, setGaveUp]         = useState(false);
  const failureStreakRef = useRef(0);
  const backoffTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (gaveUp || gate !== "ok") return;

    const token    = localStorage.getItem("token");
    const userName = localStorage.getItem("userName") ?? "Anonymous";
    if (!token) { router.push("/sign-in"); return; }

    const ws = new WebSocket(`${WS_URL}?token=${token}`);
    let intentionalClose = false;
    let openedAt = 0;

    const presenceHandler = (event: MessageEvent) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "presence") setOnlineUsers(msg.users ?? []);
      // pass refused (expired, or the password changed), ask again
      if (msg.type === "join_denied") {
        intentionalClose = true;
        ws.close();
        localStorage.removeItem(roomPassKey(roomId));
        setGate("password");
      }
    };
    ws.addEventListener("message", presenceHandler);

    ws.onopen = () => {
      openedAt = Date.now();
      failureStreakRef.current = 0;
      setHasFailedOnce(false);
      setSocket(ws);
      ws.send(JSON.stringify({ type: "join_room", roomId, name: userName, roomToken: localStorage.getItem(roomPassKey(roomId)) }));
    };

    // keep-alive so free-tier hosting doesn't sleep and proxies don't drop idle sockets
    const heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
    }, HEARTBEAT_MS);

    ws.onclose = () => {
      setSocket(null);
      if (intentionalClose) return;

      const closedQuickly = openedAt === 0 || Date.now() - openedAt < QUICK_FAILURE_MS;
      if (!closedQuickly) {
        // was connected for a while, so reconnect right away
        failureStreakRef.current = 0;
        setConnectGen((g) => g + 1);
        return;
      }

      setHasFailedOnce(true);
      failureStreakRef.current += 1;
      if (failureStreakRef.current >= MAX_QUICK_FAILURES) {
        setGaveUp(true);
        return;
      }
      const delay = Math.min(1000 * 2 ** failureStreakRef.current, 8000);
      backoffTimerRef.current = setTimeout(() => setConnectGen((g) => g + 1), delay);
    };

    return () => {
      clearInterval(heartbeat);
      intentionalClose = true;
      ws.close();
      if (backoffTimerRef.current) { clearTimeout(backoffTimerRef.current); backoffTimerRef.current = null; }
    };
  }, [connectGen, gaveUp, gate, roomId, router]);

  const retryNow = () => {
    if (backoffTimerRef.current) { clearTimeout(backoffTimerRef.current); backoffTimerRef.current = null; }
    failureStreakRef.current = 0;
    setHasFailedOnce(false);
    setGaveUp(false);
    setConnectGen((g) => g + 1);
  };

  if (gate === "password" || gate === "missing") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="sb-rise w-full max-w-sm rounded-2xl border border-border bg-card p-6">
          <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-muted">
            <Lock className="size-4.5 text-muted-foreground" strokeWidth={1.75} />
          </div>
          {gate === "missing" ? (
            <>
              <h1 className="text-base font-semibold">Room not found</h1>
              <p className="mt-2 text-sm text-muted-foreground">Check the link or the room code, and try again from your dashboard.</p>
              <Button className="mt-5 w-full" onClick={() => router.push("/dashboard")}>Back to dashboard</Button>
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!roomPassword) { setPasswordError("Enter the room password."); return; }
                setUnlocking(true);
                await requestAccess(roomPassword);
                setUnlocking(false);
              }}
            >
              <h1 className="text-base font-semibold">This room has a password</h1>
              <p className="mt-2 text-sm text-muted-foreground">Ask whoever shared it for the password.</p>
              <label htmlFor="room-password" className="sr-only">Room password</label>
              <Input
                id="room-password"
                type="password"
                autoFocus
                className="mt-4"
                placeholder="Room password"
                value={roomPassword}
                onChange={(e) => { setRoomPassword(e.target.value); setPasswordError(""); }}
                aria-invalid={!!passwordError}
                aria-describedby={passwordError ? "room-password-error" : undefined}
              />
              {passwordError && <p id="room-password-error" role="alert" className="mt-2 text-sm text-destructive">{passwordError}</p>}
              <div className="mt-5 flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => router.push("/dashboard")}>Back</Button>
                <Button type="submit" className="flex-1" disabled={unlocking}>{unlocking ? "Checking" : "Enter room"}</Button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (gaveUp) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm rounded-2xl border border-border/60 bg-background/95 p-6 text-center shadow-xl backdrop-blur-md">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <Wifi className="size-6 text-destructive" />
          </div>
          <h2 className="text-base font-semibold">Couldn&apos;t join this room</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            The realtime connection kept dropping right after connecting. This usually means
            your session needs a refresh — try signing in again, or try once more.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              onClick={retryNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
              Try again
            </button>
            <button
              onClick={() => router.push("/sign-in")}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-all hover:brightness-110 active:scale-95"
            >
              Sign in again
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!socket) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center bg-background px-4 text-foreground"
        style={{
          backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 10%, transparent) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        {(slowJoin || hasFailedOnce) && (
          <div className="sb-rise w-full max-w-sm rounded-2xl border border-border bg-card p-6" role="status">
            <div className="flex items-center gap-3">
              <span className="relative flex size-2.5">
                <span className="absolute inset-0 animate-ping rounded-full bg-primary/40" />
                <span className="relative size-2.5 rounded-full bg-primary" />
              </span>
              <h2 className="text-[15px] font-medium">{hasFailedOnce ? "Waking the server" : "Joining the room"}</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {hasFailedOnce
                ? "The realtime server sleeps when nobody is drawing. It can take up to a minute to start, and you will be dropped in as soon as it does."
                : "Connecting to the other people in this room."}
            </p>
            {hasFailedOnce && (
              <button
                onClick={retryNow}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] transition-colors hover:bg-accent"
              >
                <RefreshCw className="size-3.5" strokeWidth={1.75} />
                Try again
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <Canvas
      roomId={roomId}
      socket={socket}
      onlineUsers={onlineUsers}
      roomInfo={roomInfo}
    />
  );
}
