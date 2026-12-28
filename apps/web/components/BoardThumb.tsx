"use client";

import { useEffect, useState } from "react";
import type { Shape } from "@/draw";
import { replayEvents } from "@/draw/replay";
import { roomHeaders } from "@/lib/room-pass";
import { API_URL } from "@/config";

// read-only thumbnail of a room; images and video show as outlined boxes

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function bounds(shapes: Shape[]): Box | null {
  let b: Box | null = null;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      b.minX = Math.min(b.minX, x);
      b.minY = Math.min(b.minY, y);
      b.maxX = Math.max(b.maxX, x);
      b.maxY = Math.max(b.maxY, y);
    }
  };
  for (const s of shapes) {
    switch (s.type) {
      case "rect":
      case "diamond":
      case "image":
      case "video":
        add(s.x, s.y);
        add(s.x + s.width, s.y + s.height);
        break;
      case "ellipse":
        add(s.centerX - s.rx, s.centerY - s.ry);
        add(s.centerX + s.rx, s.centerY + s.ry);
        break;
      case "circle":
        add(s.centerX - s.radius, s.centerY - s.radius);
        add(s.centerX + s.radius, s.centerY + s.radius);
        break;
      case "arrow":
      case "line":
        add(s.startX, s.startY);
        add(s.endX, s.endY);
        break;
      case "pencil":
      case "highlighter":
        for (const p of s.points) add(p.x, p.y);
        break;
      case "text": {
        const size = s.fontSize ?? 20;
        add(s.x, s.y - size);
        add(s.x + s.text.length * size * 0.55, s.y + size * 0.3);
        break;
      }
    }
  }
  return b;
}

const ink = (c?: string) => (c && c !== "auto" ? c : "currentColor");
const fill = (c?: string) => (c && c !== "transparent" && c !== "auto" ? c : "none");

function ShapeEl({ s, w }: { s: Shape; w: number }) {
  const sw = ("strokeWidth" in s && s.strokeWidth) || 2;
  const common = { stroke: ink("color" in s ? s.color : undefined), strokeWidth: sw * w, fill: "none" };
  switch (s.type) {
    case "rect":
      return <rect x={s.x} y={s.y} width={s.width} height={s.height} rx={4 * w} {...common} fill={fill(s.fillColor)} />;
    case "diamond": {
      const cx = s.x + s.width / 2, cy = s.y + s.height / 2;
      return <path d={`M ${cx} ${s.y} L ${s.x + s.width} ${cy} L ${cx} ${s.y + s.height} L ${s.x} ${cy} Z`} {...common} fill={fill(s.fillColor)} />;
    }
    case "ellipse":
      return <ellipse cx={s.centerX} cy={s.centerY} rx={s.rx} ry={s.ry} {...common} fill={fill(s.fillColor)} />;
    case "circle":
      return <circle cx={s.centerX} cy={s.centerY} r={s.radius} {...common} stroke="currentColor" />;
    case "line":
      return <line x1={s.startX} y1={s.startY} x2={s.endX} y2={s.endY} {...common} />;
    case "arrow": {
      const a = Math.atan2(s.endY - s.startY, s.endX - s.startX), l = 12 * w;
      const p = (d: number) => `${s.endX - l * Math.cos(a + d)} ${s.endY - l * Math.sin(a + d)}`;
      return <path d={`M ${s.startX} ${s.startY} L ${s.endX} ${s.endY} M ${p(0.45)} L ${s.endX} ${s.endY} L ${p(-0.45)}`} {...common} />;
    }
    case "pencil":
      return s.points.length ? <polyline points={s.points.map((p) => `${p.x},${p.y}`).join(" ")} {...common} /> : null;
    case "highlighter":
      return s.points.length ? (
        <polyline points={s.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={ink(s.color)} strokeOpacity={0.35} strokeWidth={14 * w} />
      ) : null;
    case "text":
      return (
        <text x={s.x} y={s.y} fontSize={s.fontSize ?? 20} fill={ink(s.color)}>
          {s.text}
        </text>
      );
    case "image":
    case "video":
      return <rect x={s.x} y={s.y} width={s.width} height={s.height} rx={4 * w} fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeOpacity={0.3} strokeWidth={w} />;
  }
}

export type BoardSummary = { shapes: Shape[] } | null;

export function useBoard(roomId: string) {
  const [board, setBoard] = useState<BoardSummary | "loading">("loading");
  useEffect(() => {
    let live = true;
    fetch(`${API_URL}/rooms/${roomId}/board`, { headers: roomHeaders(roomId) })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { shapes: Shape[]; events: string[] }) => live && setBoard({ shapes: replayEvents(d.events ?? [], d.shapes ?? []) }))
      .catch(() => live && setBoard(null));
    return () => {
      live = false;
    };
  }, [roomId]);
  return board;
}

export default function BoardThumb({ board }: { board: BoardSummary | "loading" }) {
  if (board === "loading") return <div className="size-full bg-muted/40" />;

  const shapes = board?.shapes ?? [];
  const b = bounds(shapes);
  if (!b) {
    return (
      <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
        {board ? "Empty board" : "Preview unavailable"}
      </div>
    );
  }
  // pad, with a minimum size so one small shape isn't blown up
  const box = b as Box;
  const pad = 24;
  const w = Math.max(box.maxX - box.minX, 240) + pad * 2;
  const h = Math.max(box.maxY - box.minY, 150) + pad * 2;
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  const scale = Math.max(w / 400, h / 250); // stroke widths stay readable at card size

  return (
    <svg
      viewBox={`${cx - w / 2} ${cy - h / 2} ${w} ${h}`}
      className="sb-fade size-full text-foreground/80"
      strokeLinecap="round"
      strokeLinejoin="round"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {shapes.map((s, i) => (
        <ShapeEl key={s.id ?? i} s={s} w={Math.max(scale, 1)} />
      ))}
    </svg>
  );
}
