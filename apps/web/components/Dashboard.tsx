"use client";

import { useEffect, useState } from "react";
import Words from "./Words";
import HeroBackdrop from "./HeroBackdrop";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import axios from "axios";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Search,
  ArrowRight,
  createLucideIcon,
} from "lucide-react";
import BoardThumb, { useBoard } from "./BoardThumb";
import { API_URL } from "@/config";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { roomPassKey } from "@/lib/room-pass";
import ThemeToggle from "./ThemeToggle";

// lucide 1.x dropped brand icons; same paths as the old lucide Github icon
const Github = createLucideIcon("github", [
  ["path", { d: "M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" }],
  ["path", { d: "M9 18c-4.51 2-5-2-7-2" }],
]);

interface Room {
  id: string;
  slug: string;
  name: string | null;
  adminId: string;
  hasPassword: boolean;
  // owner's list only; null for rooms made before passwords were stored encrypted
  password?: string | null;
  createdAt: string;
}

const LogoIcon = () => <Image src="/logo.png" alt="" width={32} height={32} className="rounded-lg" />;

export default function Dashboard() {
  const router = useRouter();
  const [userName, setUserName] = useState("");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);

  const [newRoomName, setNewRoomName] = useState("");
  const [newRoomPassword, setNewRoomPassword] = useState("");
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<{ id: string; slug: string; name: string; password: string | null } | null>(null);
  const [showCreatedPassword, setShowCreatedPassword] = useState(false);

  const [joinSlug, setJoinSlug] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [showJoinPassword, setShowJoinPassword] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? rooms.filter((r) => (r.name ?? "").toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)) : rooms;

  const fetchRooms = async (token: string) => {
    try {
      const res = await axios.get(`${API_URL}/rooms`, {
        headers: { authorization: token },
      });
      setRooms(res.data.rooms ?? []);
    } catch {
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      router.push("/sign-in");
      return;
    }
    // localStorage is client-only, so it is read after hydration
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUserName(localStorage.getItem("userName") ?? "");
    fetchRooms(token);
  }, [router]);

  const createRoom = async () => {
    const trimmed = newRoomName.trim();
    if (!trimmed) { setCreateError("Room name is required."); return; }
    if (trimmed.length > 50) { setCreateError("Room name cannot exceed 50 characters."); return; }
    const token = localStorage.getItem("token")!;
    setCreateError("");
    setCreating(true);
    try {
      const body: { name: string; password?: string } = { name: trimmed };
      if (newRoomPassword.trim()) body.password = newRoomPassword.trim();
      const res = await axios.post(
        `${API_URL}/rooms`,
        body,
        { headers: { authorization: token } }
      );
      const { roomId, slug, password } = res.data;
      setCreatedRoom({ id: roomId, slug, name: trimmed, password: password ?? null });
      // show it right away, the refetch below only confirms it
      setRooms((prev) => [
        { id: roomId, slug, name: trimmed, adminId: "", hasPassword: !!password, password: password ?? null, createdAt: new Date().toISOString() },
        ...prev.filter((r) => r.id !== roomId),
      ]);
      setNewRoomName("");
      setNewRoomPassword("");
      fetchRooms(token);
    } catch (err: unknown) {
      setCreateError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? err.response.data.message
          : "Could not create room. Please try again."
      );
    } finally {
      setCreating(false);
    }
  };

  const joinRoom = async () => {
    const trimmed = joinSlug.trim();
    if (!trimmed) { setJoinError("Please enter a room code."); return; }
    setJoinError("");
    setJoining(true);
    try {
      const body: { password?: string } = {};
      if (joinPassword.trim()) body.password = joinPassword.trim();
      const res = await axios.post(`${API_URL}/join/${trimmed}`, body, {
        headers: { authorization: localStorage.getItem("token") ?? "" },
      });
      localStorage.setItem(roomPassKey(res.data.roomId), res.data.roomToken);
      router.push(`/canvas/${res.data.roomId}`);
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.message) {
        setJoinError(err.response.data.message);
      } else {
        setJoinError("Room not found. Check the code and try again.");
      }
      setJoining(false);
    }
  };

  const copyCode = async (slug: string) => {
    await navigator.clipboard.writeText(slug);
    setCopiedId(slug);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const copyRoomId = async (room: Room) => {
    await navigator.clipboard.writeText(room.slug);
    setCopiedId(room.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const signOut = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userName");
    localStorage.removeItem("userId");
    router.push("/");
  };

  const fieldLabel = "mb-1.5 block text-sm text-muted-foreground";
  const toggleBtn =
    "absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

  return (
    <div className="paper relative isolate min-h-screen bg-background">
      <HeroBackdrop app />
      <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/home" className="flex items-center gap-2.5 text-[17px] font-medium" title="Drawlet home">
            <LogoIcon />
            Drawlet
          </Link>

          <div className="flex items-center gap-1">
            <Link
              href="/home"
              className="hidden whitespace-nowrap px-3 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline"
            >
              Home
            </Link>
            <a
              href="https://github.com/satyam45-dev/drawlet"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:flex"
              aria-label="Source on GitHub"
            >
              <Github className="size-[18px]" strokeWidth={1.5} />
            </a>
            <Link
              href="/settings/ai"
              className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label="AI settings"
              title="AI settings: your own provider key"
            >
              <KeyRound className="size-[18px]" strokeWidth={1.5} />
            </Link>
            <ThemeToggle />
            {userName && (
              <Link
                href="/change-password"
                className="mx-1 flex size-8 items-center justify-center rounded-full bg-muted text-sm font-medium transition-colors hover:bg-accent"
                title={`${userName}: change password`}
                aria-label="Change password"
              >
                {userName[0]?.toUpperCase()}
              </Link>
            )}
            <Button variant="ghost" size="sm" onClick={signOut} className="gap-1.5 text-muted-foreground">
              <LogOut className="size-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-8 flex items-baseline justify-between gap-4">
          <h1 className="text-[28px] leading-tight">
            <Words text="Your rooms" onLoad />
          </h1>
          {!loadingRooms && (
            <span className="sb-fade nums text-sm text-muted-foreground">
              {rooms.length} {rooms.length === 1 ? "room" : "rooms"}
            </span>
          )}
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="order-2 space-y-6">
            <section className="sb-rise rounded-2xl border border-border bg-card p-5" style={{ animationDelay: "200ms" }} aria-labelledby="new-room-h">
              <h2 id="new-room-h" className="text-base tracking-normal">New room</h2>

              {createdRoom ? (
                <div className="mt-4 space-y-4">
                  <p className="text-sm text-muted-foreground">
                    <span className="text-foreground">{createdRoom.name}</span> is ready. Share the code to bring people in.
                  </p>
                  <div>
                    <span className={fieldLabel}>Room code</span>
                    <div className="flex h-10 items-center gap-2 rounded-lg bg-muted pl-3 pr-1.5 font-mono text-sm">
                      <span className="flex-1">{createdRoom.slug}</span>
                      <button
                        onClick={() => copyCode(createdRoom.slug)}
                        className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        aria-label="Copy room code"
                      >
                        {copiedId === createdRoom.slug ? <Check className="size-4" /> : <Copy className="size-4" />}
                      </button>
                    </div>
                  </div>
                  {createdRoom.password && (
                    <div>
                      <span className={fieldLabel}>Password</span>
                      <div className="flex h-10 items-center gap-2 rounded-lg bg-muted pl-3 pr-1.5 font-mono text-sm">
                        <span className="flex-1">{showCreatedPassword ? createdRoom.password : "••••••••"}</span>
                        <button
                          onClick={() => setShowCreatedPassword((v) => !v)}
                          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          aria-label={showCreatedPassword ? "Hide password" : "Show password"}
                        >
                          {showCreatedPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button className="flex-1" onClick={() => router.push(`/canvas/${createdRoom.id}`)}>
                      Open room
                    </Button>
                    <Button variant="outline" onClick={() => setCreatedRoom(null)}>
                      Another
                    </Button>
                  </div>
                </div>
              ) : (
                <form
                  className="mt-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    createRoom();
                  }}
                >
                  <label className="block">
                    <span className={fieldLabel}>Name</span>
                    <Input
                      placeholder="Design review"
                      value={newRoomName}
                      maxLength={50}
                      onChange={(e) => {
                        setNewRoomName(e.target.value);
                        setCreateError("");
                      }}
                    />
                  </label>
                  <label className="block">
                    <span className={fieldLabel}>Password, optional</span>
                    <span className="relative block">
                      <Input
                        type={showCreatePassword ? "text" : "password"}
                        value={newRoomPassword}
                        onChange={(e) => setNewRoomPassword(e.target.value)}
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCreatePassword((v) => !v)}
                        className={toggleBtn}
                        aria-label={showCreatePassword ? "Hide password" : "Show password"}
                      >
                        {showCreatePassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </span>
                  </label>
                  {createError && (
                    <p className="text-sm text-destructive" role="alert">
                      {createError}
                    </p>
                  )}
                  <Button type="submit" className="w-full" disabled={creating}>
                    {creating ? "Creating…" : "Create room"}
                  </Button>
                </form>
              )}
            </section>

            <section className="sb-rise rounded-2xl border border-border bg-card p-5" style={{ animationDelay: "300ms" }} aria-labelledby="join-h">
              <h2 id="join-h" className="text-base tracking-normal">Join a room</h2>
              <form
                className="mt-4 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  joinRoom();
                }}
              >
                <label className="block">
                  <span className={fieldLabel}>Room code</span>
                  <Input
                    placeholder="abc12345"
                    value={joinSlug}
                    onChange={(e) => {
                      setJoinSlug(e.target.value);
                      setJoinError("");
                    }}
                    className="font-mono"
                  />
                </label>
                <label className="block">
                  <span className={fieldLabel}>Password, if it has one</span>
                  <span className="relative block">
                    <Input
                      type={showJoinPassword ? "text" : "password"}
                      value={joinPassword}
                      onChange={(e) => {
                        setJoinPassword(e.target.value);
                        setJoinError("");
                      }}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowJoinPassword((v) => !v)}
                      className={toggleBtn}
                      aria-label={showJoinPassword ? "Hide password" : "Show password"}
                    >
                      {showJoinPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </span>
                </label>
                {joinError && (
                  <p className="text-sm text-destructive" role="alert">
                    {joinError}
                  </p>
                )}
                <Button type="submit" variant="outline" className="w-full" disabled={joining}>
                  {joining ? "Joining…" : "Join"}
                </Button>
              </form>
            </section>
          </div>

          <section className="order-1" aria-label="Rooms">
            {loadingRooms ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-[236px] rounded-2xl border border-border bg-card" />
                ))}
              </div>
            ) : rooms.length === 0 ? (
              <div className="sb-rise rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
                <p className="font-medium">No rooms yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Create one, or join with a code someone shared with you.
                </p>
              </div>
            ) : (
              <>
                {rooms.length > 3 && (
                  <div className="relative mb-4">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.5} />
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search rooms"
                      aria-label="Search rooms by name or code"
                      className="pl-9"
                    />
                  </div>
                )}
                {shown.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
                    No room matches &ldquo;{query}&rdquo;
                  </p>
                ) : (
                  <ul className="grid gap-4 sm:grid-cols-2">
                    {shown.map((room, i) => (
                      <RoomCard
                        key={room.id}
                        room={room}
                        index={i}
                        copied={copiedId === room.id}
                        onCopy={() => copyRoomId(room)}
                        onOpen={() => router.push(`/canvas/${room.id}`)}
                        onPrefetch={() => router.prefetch(`/canvas/${room.id}`)}
                      />
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function ago(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function RoomCard({
  room,
  index,
  copied,
  onCopy,
  onOpen,
  onPrefetch,
}: {
  room: Room;
  index: number;
  copied: boolean;
  onCopy: () => void;
  onOpen: () => void;
  onPrefetch: () => void;
}) {
  const board = useBoard(room.id);
  const [opening, setOpening] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const count = board !== "loading" && board ? board.shapes.length : null;

  return (
    <li
      className={`sb-rise group relative flex flex-col overflow-hidden rounded-2xl border bg-card transition-[border-color,box-shadow,opacity] duration-200 hover:border-foreground/20 ${opening ? "border-foreground/30 opacity-70" : "border-border"} hover:shadow-[0_12px_32px_-16px_rgba(0,0,0,0.25)] focus-within:border-foreground/20`}
      style={{ animationDelay: `${Math.min(index, 8) * 60 + 100}ms` }}
    >
      {/* the whole card links to the room; the small buttons sit above it */}
      <button
        onClick={() => {
          setOpening(true);
          onOpen();
        }}
        onPointerEnter={onPrefetch}
        onFocus={onPrefetch}
        className="absolute inset-0 z-0 rounded-2xl"
        aria-label={`Open ${room.name ?? room.slug}`}
      />
      <div
        className="pointer-events-none h-[140px] border-b border-border p-3 text-foreground"
        style={{
          backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 10%, transparent) 1px, transparent 1px)",
          backgroundSize: "14px 14px",
        }}
      >
        <BoardThumb board={board} />
      </div>
      <div className="pointer-events-none flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <p className="truncate font-medium">{room.name ?? room.slug}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            <span className="font-mono">{room.slug}</span>
            <span className="nums">{ago(room.createdAt)}</span>
            {count !== null && count > 0 && (
              <span className="nums">
                {count} {count === 1 ? "shape" : "shapes"}
              </span>
            )}
          </p>
        </div>
        <div className="relative z-10 mt-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" className="pointer-events-auto -ml-2 gap-1.5 text-muted-foreground" onClick={onCopy}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy code"}
          </Button>
          {/* only the owner's rooms are listed, so the password can be shown */}
          {room.hasPassword && (
            room.password ? (
              <Button
                size="sm"
                variant="ghost"
                className="pointer-events-auto gap-1.5 text-muted-foreground"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide room password" : "Show room password"}
              >
                <Lock className="size-3.5" strokeWidth={1.5} />
                <span className={showPassword ? "font-mono text-foreground" : ""}>{showPassword ? room.password : "Password"}</span>
                {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </Button>
            ) : (
              <span
                className="pointer-events-auto inline-flex items-center gap-1.5 px-2 text-sm text-muted-foreground"
                title="Set before passwords were kept for the owner, so it can't be shown"
              >
                <Lock className="size-3.5" strokeWidth={1.5} />
                Password
              </span>
            )
          )}
          <span className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors group-hover:text-foreground">
            {opening ? "Opening" : "Open"}
            <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </li>
  );
}
