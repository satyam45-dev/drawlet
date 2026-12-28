"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Diamond,
  Lock,
  LockOpen,
  Redo2,
  Square,
  Undo2,
} from "lucide-react";
import { arrowHead, sketchLine, sketchRect } from "./HeroBoard";

const d = (ms: number) => ({ animationDelay: `${ms}ms` });

function Tile({
  className = "",
  title,
  children,
  description,
}: {
  className?: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <li className={`flex flex-col overflow-hidden rounded-2xl border border-border bg-card ${className}`}>
      <div
        className="relative min-h-[200px] flex-1 border-b border-border text-foreground"
        style={{
          backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 12%, transparent) 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      >
        {children}
      </div>
      <div className="p-5">
        <h3 className="text-base tracking-normal">{title}</h3>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
    </li>
  );
}

type Shape = "rect" | "ellipse" | "diamond" | "arrow";
const SHAPES: { id: Shape; Icon: typeof Square; label: string }[] = [
  { id: "rect", Icon: Square, label: "Rectangle" },
  { id: "ellipse", Icon: Circle, label: "Ellipse" },
  { id: "diamond", Icon: Diamond, label: "Diamond" },
  { id: "arrow", Icon: ArrowUpRight, label: "Arrow" },
];

function shapePath(s: Shape) {
  switch (s) {
    case "rect":
      return sketchRect(170, 60, 180, 96, 11);
    case "ellipse":
      return "M 350 108 C 350 76, 310 58, 260 58 C 208 58, 170 78, 170 108 C 170 138, 210 158, 262 158 C 312 158, 352 138, 349 104";
    case "diamond":
      return "M 260 48 L 344 108 L 260 168 L 176 108 Z M 262 50 L 342 106";
    case "arrow":
      return `${sketchLine(170, 150, 350, 66, 5)} ${arrowHead(330, 76, 350, 66)}`;
  }
}

function DrawLive() {
  const [shape, setShape] = useState<Shape>("rect");
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      setShape((s) => SHAPES[(SHAPES.findIndex((x) => x.id === s) + 1) % SHAPES.length]!.id);
    }, 2400);
    return () => clearInterval(t);
  }, [auto]);

  return (
    <>
      <svg viewBox="0 0 520 220" className="absolute inset-0 size-full" aria-hidden="true">
        <path
          key={shape}
          d={shapePath(shape)}
          pathLength={1}
          className="sb-draw text-foreground/80"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M 392 132 C 412 112, 432 148, 462 122" fill="none" stroke="#2b8a3e" strokeWidth="2.2" strokeLinecap="round" />
        <g transform="translate(462 118)">
          <path d="M0 0 L0 15 L4 11.5 L6.6 17.5 L9.2 16.4 L6.7 10.6 L11.5 10.6 Z" fill="#2b8a3e" stroke="var(--card)" strokeWidth="1.2" />
          <rect x="12" y="12" width="44" height="18" rx="5" fill="#2b8a3e" />
          <text x="18" y="25" fontSize="11" fontWeight="500" fill="#fff">
            Ravi
          </text>
        </g>
      </svg>
      <div className="absolute left-3 top-3 flex gap-0.5 rounded-lg border border-border bg-card p-1" role="toolbar" aria-label="Shape tools">
        {SHAPES.map(({ id, Icon, label }) => (
          <button
            key={id}
            aria-label={label}
            aria-pressed={shape === id}
            onClick={() => {
              setAuto(false);
              setShape(id);
            }}
            className={`flex size-8 items-center justify-center rounded-md transition-colors ${
              shape === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="size-4" strokeWidth={1.5} />
          </button>
        ))}
      </div>
    </>
  );
}

function RoomCode() {
  const [copied, setCopied] = useState(false);
  const [locked, setLocked] = useState(true);
  const code = "hmicv7ou";
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-4">
      <div className="flex gap-1" aria-label={`Room code ${code}`}>
        {code.split("").map((c, i) => (
          <span
            key={i}
            className="sb-rise flex h-11 w-8 items-center justify-center rounded-md border border-border bg-background font-mono text-lg shadow-[0_1px_0_var(--border)]"
            style={d(i * 50)}
          >
            {c}
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          onClick={() => {
            navigator.clipboard?.writeText(code).catch(() => {});
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          className="flex h-8 items-center gap-1.5 rounded-md border border-input px-3 text-[13px] transition-colors hover:bg-accent"
        >
          {copied ? <Check className="size-3.5" strokeWidth={1.5} /> : <Copy className="size-3.5" strokeWidth={1.5} />}
          {copied ? "Copied" : "Copy code"}
        </button>
        <button
          onClick={() => setLocked((l) => !l)}
          aria-pressed={locked}
          className="flex h-8 items-center gap-1.5 rounded-md border border-input px-3 text-[13px] transition-colors hover:bg-accent"
        >
          {locked ? <Lock className="size-3.5" strokeWidth={1.5} /> : <LockOpen className="size-3.5" strokeWidth={1.5} />}
          {locked ? "Password on" : "Open to anyone"}
        </button>
      </div>
    </div>
  );
}

const HISTORY = [
  sketchRect(24, 40, 70, 44, 3),
  `${sketchLine(94, 62, 132, 62, 7)} ${arrowHead(94, 62, 132, 62)}`,
  sketchRect(132, 40, 70, 44, 9),
  `${sketchLine(167, 84, 167, 116, 13)} ${arrowHead(167, 84, 167, 116)}`,
  sketchRect(132, 116, 70, 44, 15),
];

function UndoRoom() {
  const [n, setN] = useState(HISTORY.length);
  return (
    <>
      <svg viewBox="0 0 226 180" className="absolute inset-0 size-full" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-foreground/80">
          {HISTORY.slice(0, n).map((p, i) => (
            <path key={i} d={p} className={i === n - 1 ? "sb-fade" : undefined} />
          ))}
        </g>
      </svg>
      <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-lg border border-border bg-card p-1 text-muted-foreground">
        <button
          aria-label="Undo"
          disabled={n === 0}
          onClick={() => setN((v) => v - 1)}
          className="flex size-8 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
        >
          <Undo2 className="size-4" strokeWidth={1.5} />
        </button>
        <button
          aria-label="Redo"
          disabled={n === HISTORY.length}
          onClick={() => setN((v) => v + 1)}
          className="flex size-8 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
        >
          <Redo2 className="size-4" strokeWidth={1.5} />
        </button>
        <span className="nums px-2 font-mono text-xs">
          {n}/{HISTORY.length}
        </span>
      </div>
    </>
  );
}

function DroppedImage() {
  return (
    <>
      <svg viewBox="0 0 226 180" className="absolute inset-0 size-full" aria-hidden="true">
        <path d={sketchRect(20, 64, 64, 40, 21)} fill="none" stroke="currentColor" strokeWidth="1.8" className="text-foreground/80" />
        <text x="52" y="89" textAnchor="middle" fontSize="12" className="fill-foreground">
          Login
        </text>
        <path d="M 86 84 Q 104 72 118 76" fill="none" stroke="#d9480f" strokeWidth="2" strokeLinecap="round" />
        <path d={arrowHead(108, 74, 118, 76)} fill="none" stroke="#d9480f" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div
        className="sb-rise absolute right-4 top-1/2 w-[46%] -translate-y-1/2 rotate-2 rounded-lg border border-border bg-background p-2.5 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.25)] transition-transform duration-300 hover:rotate-0"
        style={d(200)}
      >
        <div className="h-1.5 w-1/2 rounded-full bg-foreground/70" />
        <div className="mt-2.5 h-4 rounded border border-border" />
        <div className="mt-1.5 h-4 rounded border border-border" />
        <div className="mt-2 h-4 rounded bg-primary" />
        <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">login.png</p>
      </div>
    </>
  );
}

function AssistantNote() {
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-3 p-5 text-sm">
      <div className="ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-accent px-3 py-2">review the checkout flow</div>
      <div className="max-w-[90%] rounded-xl rounded-bl-sm border border-border px-3 py-2">
        <p className="text-muted-foreground">Assistant</p>
        <p className="mt-1">Two notes pinned. Payment has no retry path.</p>
      </div>
      <a href="#assistant" className="text-[13px] text-muted-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:text-foreground">
        Try the three kinds of answer
      </a>
    </div>
  );
}

export default function FeatureTiles() {
  return (
    <ul data-reveal-children className="grid gap-4 md:grid-cols-6">
      <Tile
        className="md:col-span-4"
        title="Draw live"
        description="Rectangles, ellipses, diamonds, arrows, pencil, highlighter and text. Every stroke reaches the room as you draw, and you can see who else is in it."
      >
        <DrawLive />
      </Tile>
      <Tile className="md:col-span-2" title="Rooms with a code" description="Share the code, and add a password when the room should stay private.">
        <RoomCode />
      </Tile>
      <Tile className="md:col-span-2" title="Undo the whole room shares" description="Undo or redo a change and everyone in the room sees it. The board is saved; undo history lasts until you refresh.">
        <UndoRoom />
      </Tile>
      <Tile className="md:col-span-2" title="Images and video" description="Drop screenshots or clips onto the canvas next to the sketch.">
        <DroppedImage />
      </Tile>
      <Tile
        className="md:col-span-2"
        title="Ask the assistant"
        description="It draws from a sentence, reviews the board, or proposes an edit. It runs on your own API key."
      >
        <AssistantNote />
      </Tile>
    </ul>
  );
}
