"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Crosshair, MessagesSquare, Sparkles } from "lucide-react";
import type { Game, Shape } from "@/draw";
import { serializeBoard } from "@/draw/ai/serialize-board";
import { compileDiagram } from "@/draw/ai/diagram-to-shapes";
import { roomHeaders } from "@/lib/room-pass";
import { classifyDiff, applyToShape, type Change } from "@/draw/ai/apply-diff";
import { API_URL } from "@/config";

type Finding = { severity: string; category: string; title: string; detail: string; suggestion: string; refs: string[] };

type Turn = {
  id: string | number;
  who: "you" | "ai" | "them";
  name: string;
  text: string;
  streaming?: boolean;
  diagram?: { title: string; nodes: number; centre: { x: number; y: number } };
  proposedShapes?: Shape[];
  // placing it replaces everything already on the board
  clearFirst?: boolean;
  findings?: Finding[];
  changes?: Change[];
  pending?: boolean;
};

const SEVERITY: Record<string, string> = {
  critical: "bg-destructive",
  warning: "bg-amber-500",
  suggestion: "bg-muted-foreground",
};

const STATUS_NOTE: Record<string, string> = {
  stale: "changed by someone else",
  orphaned: "no longer on the board",
  unsupported: "that shape has no such property",
};

const EXAMPLES = [
  "Draw a checkout flow with payment retries",
  "What are the single points of failure here?",
  "Add a cache between the API and the database",
];

const auth = (roomId: string) => ({
  ...roomHeaders(roomId),
  "content-type": "application/json",
});

// the room broadcast includes the sender, so skip our own messages
const myUserId = (): string | null => {
  try {
    const t = localStorage.getItem("token");
    return t ? JSON.parse(atob(t.split(".")[1]!)).userId ?? null : null;
  } catch {
    return null;
  }
};

// place new work below what is already drawn
function placeBelow(game: Game, spanX: number, spanY: number, replacing = false) {
  const b = game.getContentBounds();
  // replacing the board: take the old drawing's place
  if (b && replacing) return { x: b.minX, y: b.minY };
  const view = game.getViewportCenter();
  if (!b) return { x: view.x - spanX / 2, y: view.y - spanY / 2 };
  return { x: b.minX, y: b.maxY + 80 };
}

export default function Thread({ game, roomId }: { game: Game | null; roomId: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`${API_URL}/rooms/${roomId}/messages`, { headers: auth(roomId) })
      .then((r) => r.json())
      // history goes before anything said while it loaded; saved local turns are deduped
      .then((b) => {
        const history: Turn[] = (b.messages ?? []).map(fromRow);
        const ids = new Set(history.map((t) => t.id));
        const saidByMe = new Set(history.filter((t) => t.who === "you").map((t) => t.text));
        setTurns((now) => [...history, ...now.filter((t) => !ids.has(t.id) && !(t.who === "you" && saidByMe.has(t.text)))]);
      })
      .catch(() => {});
  }, [roomId]);

  const onEvent = useCallback((msg: Record<string, unknown>) => {
    if (msg.type !== "chat_message") return;
    if (msg.userId && msg.userId === myUserId()) return;
    setTurns((t) => [...t, fromRow(msg as never)]);
  }, []);
  // eslint-disable-next-line react-hooks/immutability -- game is the imperative canvas engine
  useEffect(() => { if (game) game.onChat = onEvent; }, [game, onEvent]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  const say = (t: Turn) => setTurns((prev) => [...prev, t]);

  // send is an event handler, never run during render; the compiler flags Date.now here anyway
  /* eslint-disable react-hooks/purity */
  const send = async (raw?: string) => {
    const text = (raw ?? draft).trim();
    if (!game || !text || busy) return;
    setDraft("");
    setBusy(true);

    const board = serializeBoard(game.existingShapes);
    game.sendChat(text, board.text);
    say({ id: `me-${Date.now()}`, who: "you", name: "You", text });

    try {
      const res = await fetch(`${API_URL}/ai/assistant`, {
        method: "POST",
        headers: auth(roomId),
        body: JSON.stringify({ roomId, text, board: board.text, theme: game.theme }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? "The assistant could not reply.");

      if (body.action === "generate") {
        const spanX = Math.max(...body.diagram.elements.map((e: { x: number; width: number }) => e.x + e.width), 0);
        const spanY = Math.max(...body.diagram.elements.map((e: { y: number; height: number }) => e.y + e.height), 0);
        const origin = placeBelow(game, spanX, spanY, body.clearFirst === true);
        const shapes = compileDiagram(body.diagram, origin);

        // preview first, nothing is committed until accepted
        game.setPreview(shapes, {
          label: body.clearFirst === true ? `Replace the board with “${body.diagram.title}”.` : `Add “${body.diagram.title}”.`,
          remove: body.clearFirst === true ? game.existingShapes.map((s) => s.id).filter((id): id is string => !!id) : [],
        });
        game.centreOn({ x: origin.x + spanX / 2, y: origin.y + spanY / 2 });
        say({
          id: `ai-${Date.now()}`, who: "ai", name: "Assistant",
          text: body.clearFirst === true
            ? `Ready to replace the board with “${body.diagram.title}”.`
            : `Ready to place “${body.diagram.title}”.`,
          diagram: { title: body.diagram.title, nodes: body.diagram.elements.length, centre: { x: origin.x + spanX / 2, y: origin.y + spanY / 2 } },
          proposedShapes: shapes,
          clearFirst: body.clearFirst === true,
          pending: true,
        });
      } else if (body.action === "evaluate") {
        say({ id: `ai-${Date.now()}`, who: "ai", name: "Assistant", text: body.evaluation.summary, findings: body.evaluation.findings });
      } else if (body.action === "edit") {
        const classified = classifyDiff(body.diff, board.byAlias, game.existingShapes, board.labelOf);
        const live = classified.filter((c) => c.status === "applicable");
        const changedIds = [...new Set(live.filter((c) => c.kind === "modify").map((c) => (c as { id: string }).id))];
        const changed = changedIds.flatMap((id) => {
          const base = game.existingShapes.find((s) => s.id === id);
          if (!base) return [];
          return [live.filter((c) => c.kind === "modify" && (c as { id: string }).id === id)
            .reduce((sh, c) => applyToShape(sh, (c as { field: string }).field, (c as { value: string }).value), base)];
        });
        game.setPreview(
          [...live.filter((c) => c.kind === "add").map((c) => (c as { shape: Shape }).shape), ...changed],
          {
            label: body.diff.rationale,
            hide: changedIds,
            remove: live.filter((c) => c.kind === "remove").map((c) => (c as { id: string }).id),
          },
        );
        say({ id: `ai-${Date.now()}`, who: "ai", name: "Assistant", text: body.diff.rationale, changes: classified, pending: true });
      } else {
        say({ id: `ai-${Date.now()}`, who: "ai", name: "Assistant", text: body.text });
      }
    } catch (e) {
      say({ id: `err-${Date.now()}`, who: "ai", name: "Assistant", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  };
  /* eslint-enable react-hooks/purity */

  // canvas changes stay outside the state updater, react may run it during render or twice
  const resolve = (id: string | number, accept: boolean) => {
    const t = turns.find((x) => x.id === id);
    if (!t) return;
    if (accept && game && t.proposedShapes) {
      // one diff, so a single undo restores the old board
      if (t.clearFirst) {
        game.applyDiff({ add: t.proposedShapes, modify: [], removeIds: game.existingShapes.map((s) => s.id).filter((id): id is string => !!id) });
      } else game.addShapes(t.proposedShapes);
    }
    if (accept && game && !t.proposedShapes && t.changes) {
      const live = t.changes.filter((c) => c.status === "applicable");
      game.applyDiff({
        add: live.filter((c) => c.kind === "add").map((c) => (c as { shape: Shape }).shape),
        modify: live.filter((c) => c.kind === "modify").map((c) => {
          const m = c as { id: string; field: string; value: string };
          return { id: m.id, apply: (s: Shape) => applyToShape(s, m.field, m.value) };
        }),
        removeIds: live.filter((c) => c.kind === "remove").map((c) => (c as { id: string }).id),
      });
    }
    setTurns((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      if (x.proposedShapes) {
        return {
          ...x,
          pending: false,
          proposedShapes: undefined,
          text: accept ? `Placed “${x.diagram?.title}”.` : `Discarded “${x.diagram?.title}”.`,
        };
      }
      if (!x.changes) return x;
      return { ...x, pending: false, text: accept ? `${x.text}\n\nApplied.` : `${x.text}\n\nDiscarded.` };
    }));
    game?.clearPreview();
  };

  // game is the imperative canvas engine; wiring callbacks onto it is what these effects are for
  /* eslint-disable react-hooks/immutability */
  // the canvas banner resolves the same pending turn as the panel
  useEffect(() => {
    if (!game) return;
    const pendingId = () => turns.find((t) => t.pending && (t.proposedShapes || t.changes))?.id;
    game.requestPlacePreview = () => { const id = pendingId(); if (id !== undefined) resolve(id, true); };
    game.requestDiscardPreview = () => { const id = pendingId(); if (id !== undefined) resolve(id, false); };
    return () => { game.requestPlacePreview = undefined; game.requestDiscardPreview = undefined; };
  });
  /* eslint-enable react-hooks/immutability */

  return (
    <div className="flex h-full flex-col">
      <div ref={listRef} className="flex-1 space-y-6 overflow-y-auto px-4 pb-6 pt-4">
        {turns.length === 0 && !busy && (
          <div className="mt-6">
            <div>
              <MessagesSquare className="size-5 text-muted-foreground" strokeWidth={1.5} />
              <p className="mt-3 text-[15px] font-medium">Ask about the board</p>
              <p className="mt-1 max-w-[36ch] text-[13px] leading-relaxed text-muted-foreground">
                Draw something new, get a critique, or change what is already there. Everyone in the room sees it.
              </p>
            </div>
            <ul className="mt-5 space-y-2">
              {EXAMPLES.map((e) => (
                <li key={e}>
                  <button
                    onClick={() => send(e)}
                    className="group flex w-full items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-left text-[13px] leading-snug text-muted-foreground transition-colors hover:border-foreground/20 hover:bg-accent/50 hover:text-foreground"
                  >
                    {e}
                    <ArrowUp className="size-3.5 shrink-0 rotate-45 opacity-0 transition-opacity group-hover:opacity-100" strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {turns.map((t) => (
          <article key={t.id} className={`sb-rise ${t.who === "you" ? "flex flex-col items-end" : ""}`}>
            {t.who !== "you" && (
              <div className="mb-1.5 flex items-center gap-2">
                {t.who === "ai" ? (
                  <span className="flex size-5 items-center justify-center rounded-md bg-foreground text-background">
                    <Sparkles className="size-3" strokeWidth={2} />
                  </span>
                ) : (
                  <span className="flex size-5 items-center justify-center rounded-full bg-accent text-[10px] font-medium">
                    {t.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="text-[12px] font-medium">{t.name}</span>
                {t.streaming && <span className="text-[11px] text-muted-foreground">writing</span>}
              </div>
            )}

            <div
              className={`text-pretty text-[14px] leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ${
                t.who === "ai"
                  ? "text-foreground"
                  : t.who === "you"
                    ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5"
                    : "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-md border border-border px-3.5 py-2.5"
              }`}
            >
              {t.who === "ai" ? <RichText value={t.text} /> : t.text}
            </div>

            {t.diagram && !t.pending && (
              <button
                onClick={() => game?.centreOn(t.diagram!.centre)}
                className="nums -ml-2 mt-2 flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Crosshair className="size-3.5" strokeWidth={1.75} /> Show on board
                <span className="text-muted-foreground/70">{t.diagram.nodes} nodes</span>
              </button>
            )}

            {t.proposedShapes && t.pending && (
              <div className="mt-3 rounded-xl border border-border bg-card p-3">
                <p className="text-[13px] font-medium">Proposed diagram</p>
                <p className="nums mt-0.5 text-[12px] text-muted-foreground">
                  {t.diagram?.nodes} nodes, outlined on the canvas below your work
                </p>
                <Actions primary="Accept" onPrimary={() => resolve(t.id, true)} onDiscard={() => resolve(t.id, false)} />
              </div>
            )}

            {t.findings && (
              <ul className="mt-3 space-y-2">
                {t.findings.map((f, i) => (
                  <li key={i} className="rounded-xl border border-border bg-card p-3">
                    <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className={`size-1.5 rounded-full ${SEVERITY[f.severity]}`} />
                      <span className="capitalize">{f.severity}</span>
                      <span className="text-border">/</span>
                      <span>{f.category}</span>
                    </p>
                    <p className="mt-1.5 text-[13px] font-medium leading-snug">{f.title}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{f.detail}</p>
                    <button
                      onClick={() => send(f.suggestion)}
                      disabled={busy}
                      className="mt-2.5 h-7 rounded-lg border border-border px-2.5 text-[12px] transition-colors hover:bg-accent disabled:opacity-40"
                    >
                      Fix it
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {t.changes && (
              <div className="mt-3 rounded-xl border border-border bg-card p-3">
                <p className="text-[13px] font-medium">
                  {t.changes.length} {t.changes.length === 1 ? "change" : "changes"}
                </p>
                {t.changes.some((c) => c.status !== "applicable") && (
                  <p className="mt-0.5 text-[12px] text-amber-600 dark:text-amber-500">
                    {t.changes.filter((c) => c.status !== "applicable").length} skipped, the board moved while the assistant was thinking
                  </p>
                )}
                <ul className="mt-2 space-y-1">
                  {t.changes.map((c, i) => (
                    <li
                      key={i}
                      className={`flex gap-2 text-[12px] leading-snug ${c.status === "applicable" ? "text-muted-foreground" : "text-muted-foreground/50 line-through"}`}
                    >
                      <span className="mt-[7px] size-1 shrink-0 rounded-full bg-current" />
                      <span>
                        {c.describe}
                        {c.status !== "applicable" && <span className="ml-1">({STATUS_NOTE[c.status]})</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                {t.pending && <Actions primary="Accept" onPrimary={() => resolve(t.id, true)} onDiscard={() => resolve(t.id, false)} />}
              </div>
            )}
          </article>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground" role="status">
            <span className="flex size-5 items-center justify-center rounded-md bg-foreground text-background">
              <Sparkles className="size-3" strokeWidth={2} />
            </span>
            Thinking
            <span className="flex gap-0.5" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1 animate-[sb-fade_900ms_ease-in-out_infinite_alternate] rounded-full bg-current" style={{ animationDelay: `${i * 150}ms` }} />
              ))}
            </span>
          </div>
        )}
      </div>

      <div className="px-4 pb-4">
        <div className="rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] duration-150 focus-within:border-foreground/25 focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--ring)_14%,transparent)]">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); }
            }}
            placeholder="Ask the assistant"
            rows={2}
            aria-label="Message the assistant"
            className="block max-h-40 min-h-[64px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-[14px] leading-relaxed outline-none [field-sizing:content] placeholder:text-muted-foreground"
          />
          <div className="flex items-center justify-between gap-2 px-2 pb-2 pl-3.5">
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <kbd className="rounded border border-border bg-background px-1 font-sans text-[10px] leading-4">Enter</kbd>
              to send
              <span className="mx-1 text-border">/</span>
              <kbd className="rounded border border-border bg-background px-1 font-sans text-[10px] leading-4">Shift Enter</kbd>
              new line
            </span>
            <button
              onClick={() => send()}
              disabled={busy || draft.trim().length === 0}
              title="Send"
              aria-label="Send"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground text-background transition-[background-color,color,transform] duration-150 hover:bg-foreground/85 active:scale-95 disabled:bg-muted disabled:text-muted-foreground disabled:active:scale-100"
            >
              <ArrowUp className="size-4" strokeWidth={2} />
            </button>
          </div>
        </div>
        <p className="mt-2 px-1 text-[11px] leading-relaxed text-muted-foreground">
          Runs on your key. Changes are proposed, never applied without you.
        </p>
      </div>
    </div>
  );
}

function fromRow(m: {
  id: number; name: string; kind: string; text: string; userId?: string | null;
  meta?: { action?: string; title?: string; nodes?: number; findings?: Finding[] };
}): Turn {
  const mine = m.userId && m.userId === myUserId();
  return {
    id: m.id,
    who: m.kind === "ai" ? "ai" : mine ? "you" : "them",
    name: m.kind === "ai" ? "Assistant" : mine ? "You" : m.name,
    text: m.text,
    // findings are stored with the turn so a reload keeps them
    findings: m.meta?.findings,
  };
}

// the model writes "- item" lists and **bold**; just those two, not a markdown parser
function RichText({ value }: { value: string }) {
  const bold = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**")
        ? <strong key={i} className="font-medium text-foreground">{part.slice(2, -2)}</strong>
        : <span key={i}>{part}</span>,
    );

  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    blocks.push(
      <ul key={`l${blocks.length}`} className="my-1.5 space-y-1">
        {bullets.map((b, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-foreground/60" />
            <span>{bold(b)}</span>
          </li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  for (const line of value.split("\n")) {
    const item = line.match(/^\s*[-*\u2022]\s+(.*)$/);
    if (item) { bullets.push(item[1]!); continue; }
    flush();
    if (line.trim()) blocks.push(<p key={`p${blocks.length}`} className="my-1.5">{bold(line)}</p>);
  }
  flush();
  return <>{blocks}</>;
}

function Actions({ primary, onPrimary, onDiscard }: { primary: string; onPrimary: () => void; onDiscard: () => void }) {
  return (
    <div className="mt-3 flex gap-2">
      <button
        onClick={onPrimary}
        className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-primary-foreground transition-[background-color,transform] hover:bg-primary/90 active:scale-[0.97]"
      >
        {primary}
      </button>
      <button onClick={onDiscard} className="h-8 rounded-lg border border-border px-3 text-[12px] transition-colors hover:bg-accent">
        Dismiss
      </button>
    </div>
  );
}
