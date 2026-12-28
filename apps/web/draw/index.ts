import { getExistingShape } from "./route";
import { reorder, type Where } from "./reorder";

export type Tool =
  | "select"
  | "hand"
  | "rect"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "pencil"
  | "highlighter"
  | "text"
  | "eraser";

// ids let erases replay from the db; locked shapes can't be moved or resized
type BaseShape = { id?: string; locked?: boolean; version?: number };

export type Shape =
  | (BaseShape & { type: "rect";        x: number; y: number; width: number; height: number; color?: string; fillColor?: string; strokeWidth?: number })
  | (BaseShape & { type: "ellipse";     centerX: number; centerY: number; rx: number; ry: number; color?: string; fillColor?: string; strokeWidth?: number })
  | (BaseShape & { type: "circle";      centerX: number; centerY: number; radius: number }) // legacy
  | (BaseShape & { type: "diamond";     x: number; y: number; width: number; height: number; color?: string; fillColor?: string; strokeWidth?: number })
  | (BaseShape & { type: "arrow";       startX: number; startY: number; endX: number; endY: number; color?: string; strokeWidth?: number })
  | (BaseShape & { type: "line";        startX: number; startY: number; endX: number; endY: number; color?: string; strokeWidth?: number })
  | (BaseShape & { type: "pencil";      points: { x: number; y: number }[]; color?: string; strokeWidth?: number })
  | (BaseShape & { type: "highlighter"; points: { x: number; y: number }[]; color?: string })
  | (BaseShape & { type: "text";        x: number; y: number; text: string; fontSize?: number; color?: string })
  | (BaseShape & { type: "image";       x: number; y: number; width: number; height: number; url: string })
  | (BaseShape & { type: "video";       x: number; y: number; width: number; height: number; url: string; poster?: string });

export type VideoShape = Extract<Shape, { type: "video" }>;
export type PreviewInfo = { label: string; box: { x: number; y: number; width: number; height: number } } | null;

export interface SelectionInfo {
  count: number;
  hasFillable: boolean;
  hasStrokable: boolean;
  hasText: boolean;
  allLocked: boolean;
}

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };
type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const OPPOSITE_HANDLE: Record<HandleId, HandleId> = {
  nw: "se", n: "s", ne: "sw", e: "w", se: "nw", s: "n", sw: "ne", w: "e",
};
// which raw edge moves per handle and axis, undefined means that axis doesn't scale
const MOVING_X: Partial<Record<HandleId, "min" | "max">> = { nw: "min", w: "min", sw: "min", ne: "max", e: "max", se: "max" };
const MOVING_Y: Partial<Record<HandleId, "min" | "max">> = { nw: "min", n: "min", ne: "min", sw: "max", s: "max", se: "max" };
const CURSOR_FOR_HANDLE: Record<HandleId, string> = {
  nw: "nwse-resize", se: "nwse-resize",
  ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize",
  e: "ew-resize", w: "ew-resize",
};

const COLORABLE_TYPES = new Set<Shape["type"]>(["rect", "ellipse", "diamond", "arrow", "line", "pencil", "highlighter", "text"]);
const FILLABLE_TYPES = new Set<Shape["type"]>(["rect", "ellipse", "diamond"]);
const STROKE_WIDTH_TYPES = new Set<Shape["type"]>(["rect", "ellipse", "diamond", "arrow", "line", "pencil"]);

const SNAPSHOT_EVERY = 500;

function shiftShape(s: Shape, dx: number, dy: number) {
  if ("x" in s) { s.x += dx; s.y += dy; }
  if ("centerX" in s) { s.centerX += dx; s.centerY += dy; }
  if ("startX" in s) { s.startX += dx; s.startY += dy; s.endX += dx; s.endY += dy; }
  if ("points" in s) s.points = s.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

const genId = () => Math.random().toString(36).slice(2, 10);

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  existingShapes: Shape[];
  private roomId: string;
  private socket: WebSocket;

  private clicked = false;
  private startX = 0;
  private startY = 0;
  private currentPencilPoints: { x: number; y: number }[] = [];

  // erased ids pile up during a drag and flush on mouseup
  private pendingErasedIds: Set<string> = new Set();
  private pendingErasedShapes: Shape[] = [];

  private selectedIds: Set<string> = new Set();
  private dragKind: "none" | "marquee" | "move" | "resize" = "none";
  private marqueeStart: { x: number; y: number } | null = null;
  private marqueeCurrent: { x: number; y: number } | null = null;
  private dragLastPoint: { x: number; y: number } | null = null;
  private moveSnapshots: Shape[] = [];
  private resizeHandle: HandleId | null = null;
  private resizeShapeId: string | null = null;
  private resizeOriginalShape: Shape | null = null;
  private resizeOriginalBounds: Bounds | null = null;

  private history: Array<
    | { type: "add"; shapeId: string }
    | { type: "batch"; shapeIds: string[] }
    | { type: "diff"; addedIds: string[]; before: Shape[]; removed: Shape[] }
    | { type: "erase"; shapes: Shape[] }
    | { type: "update"; before: Shape[] }
  > = [];

  // filled lazily in undo/redo since history is strict lifo; any new action clears it
  private redoStack: Array<
    | { type: "add"; shape: Shape }
    | { type: "batch"; shapes: Shape[] }
    | { type: "diff"; added: Shape[]; after: Shape[]; removedIds: string[] }
    | { type: "erase"; shapes: Shape[] }
    | { type: "update"; after: Shape[] }
  > = [];

  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;

  private dpr = 1;
  private logicalWidth = 0;
  private logicalHeight = 0;

  selectedTool: Tool = "rect";

  private currentColor: string | null = null; // null = follow theme default
  private currentFillColor: string | null = null; // null = transparent
  private currentStrokeWidth = 2;
  private currentFontSize = 20;
  private canvasColor: string | null = null; // null = follow theme default background
  private imageCache: Map<string, HTMLImageElement> = new Map();
  // drawn translucent on top, never broadcast or persisted
  private previewShapes: Shape[] = [];
  // shapes a proposal would change (drawn faint) or remove (drawn dashed red)
  private previewHide = new Set<string>();
  private previewRemove = new Set<string>();
  private previewLabel = "";

  private onTextRequest?: (sx: number, sy: number, cx: number, cy: number) => void;
  private onZoomChange?: (zoom: number) => void;
  private onVideoOpen?: (shape: VideoShape) => void;
  private onSelectionChange?: (info: SelectionInfo) => void;
  onAIActivity?: (who: string | null) => void;
  onChat?: (msg: Record<string, unknown>) => void;
  onInsert?: () => void;
  requestDiscardPreview?: () => void;
  requestPlacePreview?: () => void;
  // screen box of the pending proposal, null when nothing is pending
  onPreviewChange?: (info: PreviewInfo) => void;

  constructor(
    canvas: HTMLCanvasElement,
    roomId: string,
    socket: WebSocket,
    onTextRequest?: (sx: number, sy: number, cx: number, cy: number) => void,
    onZoomChange?: (zoom: number) => void,
    onVideoOpen?: (shape: VideoShape) => void,
    onSelectionChange?: (info: SelectionInfo) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.existingShapes = [];
    this.socket = socket;
    this.roomId = roomId;
    this.onTextRequest = onTextRequest;
    this.onZoomChange = onZoomChange;
    this.onVideoOpen = onVideoOpen;
    this.onSelectionChange = onSelectionChange;
    this.resize(window.innerWidth, window.innerHeight);
    this.init();
    this.initSocketHandler();
    this.initMouseHandlers();
    this.canvas.addEventListener("wheel", this.wheelHandler, { passive: false });
  }

  private get isDark() { return document.documentElement.classList.contains("dark"); }
  private get bgColor() { return this.canvasColor ?? (this.isDark ? "#161618" : "#f8f9fa"); }
  // default ink follows the active background, not the site theme
  private get bgIsLight() {
    const [r, g, b] = hexToRgb(this.bgColor);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance > 0.5;
  }
  private get strokeColor() { return this.bgIsLight ? "rgba(20,20,20,0.88)" : "rgba(255,255,255,0.88)"; }

  private toCanvas(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left - this.panX) / this.zoom,
      y: (clientY - r.top  - this.panY) / this.zoom,
    };
  }

  setTool(tool: Tool) {
    if (tool !== "select") this.clearSelection();
    this.selectedTool = tool;
    this.canvas.style.cursor =
      tool === "hand"   ? "grab"       :
      tool === "select" ? "default"    :
      tool === "eraser" ? "cell"       :
      tool === "text"   ? "text"       :
      "crosshair";
  }

  // backing store matches devicePixelRatio so strokes stay crisp
  resize(cssWidth?: number, cssHeight?: number) {
    // measure the element itself, anything else can drift and offset pointer coords
    const r = this.canvas.getBoundingClientRect();
    const w = cssWidth ?? r.width;
    const h = cssHeight ?? r.height;
    const dpr = window.devicePixelRatio || 1;
    const nextW = Math.max(1, Math.round(w * dpr));
    const nextH = Math.max(1, Math.round(h * dpr));

    // compare our own size, the canvas element may already be sized by a previous instance
    if (this.logicalWidth === w && this.logicalHeight === h && this.dpr === dpr) return;

    this.dpr = dpr;
    this.logicalWidth = w;
    this.logicalHeight = h;
    this.canvas.width = nextW;
    this.canvas.height = nextH;
    this.clearCanvas();
  }

  addShape(shape: Shape) {
    if (!shape.id) (shape as Shape & { id: string }).id = genId();
    this.existingShapes.push(shape);
    this.history.push({ type: "add", shapeId: shape.id! });
    this.redoStack = [];
    // auto-select the new shape so style tweaks apply to it right away
    this.selectedIds = new Set([shape.id!]);
    this.emitSelectionChange();
    this.clearCanvas();
    this.broadcastShapeUpdate(shape);
  }

  // one history entry and one frame, so a generated diagram is a single undo
  sendChat(text: string, board: string) {
    this.socket.send(JSON.stringify({ type: "chat_message", roomId: this.roomId, text, board }));
  }

  broadcastAIActivity(state: "generating" | "idle") {
    this.socket.send(JSON.stringify({ type: "ai_activity", roomId: this.roomId, state }));
  }

  // adds, edits and removals undo as one change
  applyDiff(opts: { add: Shape[]; modify: Array<{ id: string; apply: (s: Shape) => Shape }>; removeIds: string[] }) {
    const before: Shape[] = [];
    opts.modify.forEach(({ id, apply }) => {
      const idx = this.existingShapes.findIndex((s) => s.id === id);
      if (idx < 0) return;
      before.push(structuredClone(this.existingShapes[idx]!));
      this.existingShapes[idx] = { ...apply(this.existingShapes[idx]!), id } as Shape;
    });

    const removed = this.existingShapes.filter((s) => s.id && opts.removeIds.includes(s.id));
    if (removed.length) {
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && opts.removeIds.includes(s.id)));
    }

    opts.add.forEach((s) => { if (!s.id) (s as Shape & { id: string }).id = genId(); });
    this.existingShapes.push(...opts.add);

    this.history.push({ type: "diff", addedIds: opts.add.map((s) => s.id!), before, removed });
    this.redoStack = [];
    this.selectedIds = new Set(opts.add.map((s) => s.id!));
    this.emitSelectionChange();
    this.clearCanvas();

    const changed = [...opts.add, ...this.existingShapes.filter((s) => before.some((b) => b.id === s.id))];
    if (changed.length) this.broadcastShapes(changed);
    if (removed.length) this.sendErase(removed.map((s) => s.id!));
  }

  // rendered offscreen at 2x, ignoring pan and zoom
  async exportPNG(opts: { selectionOnly?: boolean; transparent?: boolean; scale?: number } = {}) {
    const scale = opts.scale ?? 2;
    const source = opts.selectionOnly
      ? this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id))
      : this.existingShapes;
    if (source.length === 0) return null;

    const b = this.getPaddedBounds(source, 24);
    const width = Math.max(1, Math.round((b.maxX - b.minX) * scale));
    const height = Math.max(1, Math.round((b.maxY - b.minY) * scale));
    // canvases have a hard size ceiling, fall back to 1x
    const safe = width > 16000 || height > 16000 ? 1 : scale;

    const off = document.createElement("canvas");
    off.width = Math.round((b.maxX - b.minX) * safe);
    off.height = Math.round((b.maxY - b.minY) * safe);
    const ctx = off.getContext("2d")!;

    if (!opts.transparent) {
      ctx.fillStyle = this.bgColor;
      ctx.fillRect(0, 0, off.width, off.height);
    }

    const realCtx = this.ctx;
    this.ctx = ctx;
    ctx.setTransform(safe, 0, 0, safe, -b.minX * safe, -b.minY * safe);
    ctx.strokeStyle = this.strokeColor;
    ctx.fillStyle = this.strokeColor;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    source.forEach((shape) => this.drawShape(shape));
    this.ctx = realCtx;

    return new Promise<Blob | null>((resolve) => off.toBlob(resolve, "image/png"));
  }

  duplicateSelected() {
    const picked = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
    if (picked.length === 0) return;
    // fresh ids, or replay treats the clones as edits to the originals
    const clones = picked.map((s) => {
      const copy = structuredClone(s) as Shape & { id: string };
      copy.id = genId();
      copy.version = 0;
      shiftShape(copy, 20, 20);
      return copy as Shape;
    });
    this.addShapes(clones);
  }

  // array order is paint order; replay is by id, so reorder needs its own event
  reorderSelected(where: Where) {
    const next = reorder(this.existingShapes, this.selectedIds, where);
    if (next === this.existingShapes) return;
    this.existingShapes = next;
    this.clearCanvas();
    this.socket.send(JSON.stringify({
      type: "board",
      roomId: this.roomId,
      message: JSON.stringify({ reorder: this.existingShapes.map((s) => s.id).filter(Boolean) }),
    }));
  }

  setPreview(shapes: Shape[], opts: { hide?: string[]; remove?: string[]; label?: string } = {}) {
    this.previewShapes = shapes;
    this.previewHide = new Set(opts.hide ?? []);
    this.previewRemove = new Set(opts.remove ?? []);
    this.previewLabel = opts.label ?? "";
    // a selection box around unrelated shapes would read as part of the proposal
    if (this.hasPreview() && this.selectedIds.size) { this.selectedIds = new Set(); this.emitSelectionChange(); }
    this.clearCanvas();
    if (!this.hasPreview()) this.onPreviewChange?.(null);
  }

  clearPreview() {
    if (!this.hasPreview()) return;
    this.previewShapes = [];
    this.previewHide = new Set();
    this.previewRemove = new Set();
    this.clearCanvas();
    this.onPreviewChange?.(null);
  }

  hasPreview() { return this.previewShapes.length > 0 || this.previewRemove.size > 0; }

  private previewInfo(): PreviewInfo {
    const touched = this.existingShapes.filter((s) => s.id && (this.previewHide.has(s.id) || this.previewRemove.has(s.id)));
    const all = [...this.previewShapes, ...touched];
    if (all.length === 0) return null;
    const b = this.getPaddedBounds(all, 10);
    return {
      label: this.previewLabel,
      box: {
        x: b.minX * this.zoom + this.panX,
        y: b.minY * this.zoom + this.panY,
        width: (b.maxX - b.minX) * this.zoom,
        height: (b.maxY - b.minY) * this.zoom,
      },
    };
  }

  addShapes(shapes: Shape[]) {
    if (shapes.length === 0) return;
    shapes.forEach((s) => { if (!s.id) (s as Shape & { id: string }).id = genId(); });
    this.existingShapes.push(...shapes);
    this.history.push({ type: "batch", shapeIds: shapes.map((s) => s.id!) });
    this.redoStack = [];
    this.selectedIds = new Set(shapes.map((s) => s.id!));
    this.emitSelectionChange();
    this.clearCanvas();
    this.broadcastShapes(shapes);
    this.onInsert?.();
  }

  undo() {
    if (this.history.length === 0) return;
    const last = this.history.pop()!;

    if (last.type === "add") {
      const removed = this.existingShapes.find((s) => s.id === last.shapeId);
      this.existingShapes = this.existingShapes.filter((s) => s.id !== last.shapeId);
      this.sendErase([last.shapeId]);
      // snapshot what was actually removed, it may have been edited since it was drawn
      if (removed) this.redoStack.push({ type: "add", shape: structuredClone(removed) });

    } else if (last.type === "batch") {
      const removed = this.existingShapes.filter((s) => s.id && last.shapeIds.includes(s.id));
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && last.shapeIds.includes(s.id)));
      this.sendErase(last.shapeIds);
      this.redoStack.push({ type: "batch", shapes: removed.map((s) => structuredClone(s)) });

    } else if (last.type === "diff") {
      const after = last.before.map((b) => structuredClone(this.existingShapes.find((s) => s.id === b.id) ?? b));
      const added = this.existingShapes.filter((s) => s.id && last.addedIds.includes(s.id)).map((s) => structuredClone(s));
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && last.addedIds.includes(s.id)));
      last.before.forEach((b) => {
        const idx = this.existingShapes.findIndex((s) => s.id === b.id);
        if (idx >= 0) this.existingShapes[idx] = b;
      });
      last.removed.forEach((s) => this.existingShapes.push(s));
      if (last.addedIds.length) this.sendErase(last.addedIds);
      const restored = [...last.before, ...last.removed];
      if (restored.length) this.broadcastShapes(restored);
      this.redoStack.push({ type: "diff", added, after, removedIds: last.removed.map((s) => s.id!) });

    } else if (last.type === "erase") {
      last.shapes.forEach((s) => this.existingShapes.push(s));
      last.shapes.forEach((s) => this.broadcastShapeUpdate(s));
      this.redoStack.push({ type: "erase", shapes: last.shapes });

    } else if (last.type === "update") {
      // capture post-mutation state before overwriting it, redo needs it
      const after: Shape[] = last.before.map((snap) => {
        const cur = this.existingShapes.find((s) => s.id === snap.id);
        return cur ? structuredClone(cur) : snap;
      });
      last.before.forEach((prevShape) => {
        const idx = this.existingShapes.findIndex((s) => s.id === prevShape.id);
        if (idx >= 0) this.existingShapes[idx] = prevShape;
        else this.existingShapes.push(prevShape);
        this.broadcastShapeUpdate(prevShape);
      });
      this.redoStack.push({ type: "update", after });
    }

    this.pruneSelection();
    this.clearCanvas();
  }

  redo() {
    if (this.redoStack.length === 0) return;
    const next = this.redoStack.pop()!;

    if (next.type === "add") {
      this.existingShapes.push(next.shape);
      this.broadcastShapeUpdate(next.shape);
      this.history.push({ type: "add", shapeId: next.shape.id! });

    } else if (next.type === "batch") {
      this.existingShapes.push(...next.shapes);
      this.broadcastShapes(next.shapes);
      this.history.push({ type: "batch", shapeIds: next.shapes.map((s) => s.id!) });

    } else if (next.type === "diff") {
      const before = next.after.map((a) => structuredClone(this.existingShapes.find((s) => s.id === a.id) ?? a));
      const removed = this.existingShapes.filter((s) => s.id && next.removedIds.includes(s.id)).map((s) => structuredClone(s));
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && next.removedIds.includes(s.id)));
      next.after.forEach((a) => {
        const idx = this.existingShapes.findIndex((s) => s.id === a.id);
        if (idx >= 0) this.existingShapes[idx] = a;
      });
      this.existingShapes.push(...next.added);
      if (next.removedIds.length) this.sendErase(next.removedIds);
      this.broadcastShapes([...next.added, ...next.after]);
      this.history.push({ type: "diff", addedIds: next.added.map((s) => s.id!), before, removed });

    } else if (next.type === "erase") {
      const ids = next.shapes.map((s) => s.id!).filter(Boolean);
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && ids.includes(s.id)));
      this.sendErase(ids);
      this.history.push({ type: "erase", shapes: next.shapes });

    } else if (next.type === "update") {
      const before: Shape[] = next.after.map((snap) => {
        const cur = this.existingShapes.find((s) => s.id === snap.id);
        return cur ? structuredClone(cur) : snap;
      });
      next.after.forEach((afterShape) => {
        const idx = this.existingShapes.findIndex((s) => s.id === afterShape.id);
        if (idx >= 0) this.existingShapes[idx] = afterShape;
        else this.existingShapes.push(afterShape);
        this.broadcastShapeUpdate(afterShape);
      });
      this.history.push({ type: "update", before });
    }

    this.pruneSelection();
    this.clearCanvas();
  }

  getZoom() { return this.zoom; }
  zoomIn()  { const a = this.viewportAnchor(); this.glideZoom(this.zoom * 1.25, a.x, a.y); }
  zoomOut() { const a = this.viewportAnchor(); this.glideZoom(this.zoom / 1.25, a.x, a.y); }

  // back to 1:1 keeping the screen centre fixed
  zoomToActual() {
    const a = this.viewportAnchor();
    this.glideZoom(1, a.x, a.y);
  }
  resetView() {
    if (this.zoomAnim !== null) { cancelAnimationFrame(this.zoomAnim); this.zoomAnim = null; }
    const b = this.getContentBounds();
    const r = this.canvas.getBoundingClientRect();

    if (!b || r.width === 0) {
      this.zoom = 1; this.panX = 0; this.panY = 0;
      this.clearCanvas();
      this.onZoomChange?.(1);
      return;
    }

    const pad = 80;
    const fit = Math.min(
      (r.width - pad) / Math.max(1, b.maxX - b.minX),
      (r.height - pad) / Math.max(1, b.maxY - b.minY),
    );
    this.zoom = Math.min(Math.max(0.05, fit), 2);
    this.panX = r.width / 2 - ((b.minX + b.maxX) / 2) * this.zoom;
    this.panY = r.height / 2 - ((b.minY + b.maxY) / 2) * this.zoom;
    this.clearCanvas();
    this.onZoomChange?.(this.zoom);
  }

  private applyStyleToSelection(allowedTypes: Set<Shape["type"]>, mutate: (s: Shape) => void) {
    if (this.selectedIds.size === 0) return;
    const before: Shape[] = [];
    this.existingShapes.forEach((s) => {
      if (s.id && this.selectedIds.has(s.id) && allowedTypes.has(s.type)) {
        before.push(structuredClone(s));
        mutate(s);
      }
    });
    if (before.length === 0) return;
    this.history.push({ type: "update", before });
    this.redoStack = [];
    before.forEach((snap) => {
      const cur = this.existingShapes.find((s) => s.id === snap.id);
      if (cur) this.broadcastShapeUpdate(cur);
    });
    this.clearCanvas();
  }

  setColor(color: string | null) {
    this.currentColor = color;
    this.applyStyleToSelection(COLORABLE_TYPES, (s) => { (s as Shape & { color?: string }).color = color ?? undefined; });
  }
  getColor() { return this.currentColor; }

  setFillColor(color: string | null) {
    this.currentFillColor = color;
    this.applyStyleToSelection(FILLABLE_TYPES, (s) => { (s as Shape & { fillColor?: string }).fillColor = color ?? undefined; });
  }
  getFillColor() { return this.currentFillColor; }

  setStrokeWidth(width: number) {
    this.currentStrokeWidth = Math.min(20, Math.max(1, width));
    const w = this.currentStrokeWidth;
    this.applyStyleToSelection(STROKE_WIDTH_TYPES, (s) => { (s as Shape & { strokeWidth?: number }).strokeWidth = w; });
  }
  getStrokeWidth() { return this.currentStrokeWidth; }

  setFontSize(size: number) {
    this.currentFontSize = Math.min(96, Math.max(10, size));
    const fs = this.currentFontSize;
    this.applyStyleToSelection(new Set<Shape["type"]>(["text"]), (s) => { (s as Extract<Shape, { type: "text" }>).fontSize = fs; });
  }
  increaseFontSize() { this.setFontSize(this.currentFontSize + 4); }
  decreaseFontSize() { this.setFontSize(this.currentFontSize - 4); }
  getFontSize() { return this.currentFontSize; }

  setCanvasColor(color: string | null) { this.canvasColor = color; this.clearCanvas(); }
  getCanvasColor() { return this.canvasColor; }

  getSelectedCount() { return this.selectedIds.size; }

  private emitSelectionChange() {
    if (!this.onSelectionChange) return;
    const shapes = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
    this.onSelectionChange({
      count: this.selectedIds.size,
      hasFillable: shapes.some((s) => FILLABLE_TYPES.has(s.type)),
      hasStrokable: shapes.some((s) => STROKE_WIDTH_TYPES.has(s.type)),
      hasText: shapes.some((s) => s.type === "text"),
      allLocked: shapes.length > 0 && shapes.every((s) => s.locked),
    });
  }

  clearSelection() {
    if (this.selectedIds.size === 0 && this.dragKind === "none") return;
    this.selectedIds.clear();
    this.dragKind = "none";
    this.emitSelectionChange();
    this.clearCanvas();
  }

  deleteSelected() {
    if (this.selectedIds.size === 0) return;
    const removed = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
    if (removed.length === 0) return;
    const ids = removed.map((s) => s.id!);
    this.existingShapes = this.existingShapes.filter((s) => !(s.id && this.selectedIds.has(s.id)));
    this.history.push({ type: "erase", shapes: removed });
    this.redoStack = [];
    this.selectedIds.clear();
    this.emitSelectionChange();
    this.clearCanvas();
    this.sendErase(ids);
  }

  // locked shapes can still be selected and recoloured; a mixed selection locks all
  toggleLockSelected() {
    if (this.selectedIds.size === 0) return;
    const shapes = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
    if (shapes.length === 0) return;
    const shouldLock = !shapes.every((s) => s.locked);
    const before: Shape[] = [];
    shapes.forEach((s) => { before.push(structuredClone(s)); s.locked = shouldLock; });
    this.history.push({ type: "update", before });
    this.redoStack = [];
    before.forEach((snap) => {
      const cur = this.existingShapes.find((s) => s.id === snap.id);
      if (cur) this.broadcastShapeUpdate(cur);
    });
    this.emitSelectionChange();
    this.clearCanvas();
  }

  private pruneSelection() {
    const existingIds = new Set(this.existingShapes.map((s) => s.id).filter(Boolean));
    let changed = false;
    this.selectedIds.forEach((id) => {
      if (!existingIds.has(id)) { this.selectedIds.delete(id); changed = true; }
    });
    if (changed) this.emitSelectionChange();
  }

  centreOn(point: { x: number; y: number }) {
    const rect = this.canvas.getBoundingClientRect();
    this.panX = rect.width / 2 - point.x * this.zoom;
    this.panY = rect.height / 2 - point.y * this.zoom;
    this.clearCanvas();
  }

  get theme(): "light" | "dark" { return this.isDark ? "dark" : "light"; }

  getContentBounds(): Bounds | null {
    if (this.existingShapes.length === 0) return null;
    return this.getPaddedBounds(this.existingShapes, 0);
  }

  getViewportCenter() {
    const rect = this.canvas.getBoundingClientRect();
    return this.toCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  private applyZoom(z: number) {
    this.zoom = Math.min(Math.max(0.05, z), 20);
    this.clearCanvas();
    this.onZoomChange?.(this.zoom);
  }

  // eases toward the target, keeping the anchor point under the cursor
  private zoomAnim: number | null = null;

  private glideZoom(target: number, anchorX: number, anchorY: number) {
    const to = Math.min(Math.max(0.05, target), 20);
    if (this.zoomAnim !== null) cancelAnimationFrame(this.zoomAnim);

    const step = () => {
      const diff = to - this.zoom;
      if (Math.abs(diff) < to * 0.001) {
        this.zoomAnim = null;
        this.zoomAbout(to, anchorX, anchorY);
        return;
      }
      this.zoomAbout(this.zoom + diff * 0.22, anchorX, anchorY);
      this.zoomAnim = requestAnimationFrame(step);
    };
    this.zoomAnim = requestAnimationFrame(step);
  }

  private zoomAbout(next: number, anchorX: number, anchorY: number) {
    const z = Math.min(Math.max(0.05, next), 20);
    this.panX = anchorX - (anchorX - this.panX) * (z / this.zoom);
    this.panY = anchorY - (anchorY - this.panY) * (z / this.zoom);
    this.zoom = z;
    this.clearCanvas();
    this.onZoomChange?.(this.zoom);
  }

  private viewportAnchor() {
    const r = this.canvas.getBoundingClientRect();
    return { x: r.width / 2, y: r.height / 2 };
  }

  private broadcastShapeUpdate(shape: Shape) {
    // every shape write goes through here; ai edits use the version to spot conflicts
    shape.version = (shape.version ?? 0) + 1;
    this.socket.send(JSON.stringify({
      type: "board",
      roomId: this.roomId,
      message: JSON.stringify({ shape }),
    }));
  }

  private broadcastShapes(shapes: Shape[]) {
    shapes.forEach((s) => { s.version = (s.version ?? 0) + 1; });
    this.socket.send(JSON.stringify({
      type: "board",
      roomId: this.roomId,
      message: JSON.stringify({ shapes }),
    }));
  }

  private sendErase(ids: string[]) {
    this.socket.send(JSON.stringify({
      type: "board",
      roomId: this.roomId,
      message: JSON.stringify({ erase: ids }),
    }));
  }

  destory() {
    this.canvas.removeEventListener("pointerdown",   this.pointerDownHandler);
    this.canvas.removeEventListener("pointerup",     this.mouseUpHandler);
    this.canvas.removeEventListener("pointercancel", this.mouseUpHandler);
    this.canvas.removeEventListener("pointermove",   this.mouseMoveHandler);
    if (this.moveRaf) cancelAnimationFrame(this.moveRaf);
    this.canvas.removeEventListener("dblclick",   this.dblClickHandler);
    this.canvas.removeEventListener("wheel",      this.wheelHandler);
    this.socket.removeEventListener("message",    this.socketMsgHandler);
  }

  // rendering
  clearCanvas() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.bgColor;
    ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
    this.drawGrid();
    ctx.setTransform(this.zoom * this.dpr, 0, 0, this.zoom * this.dpr, this.panX * this.dpr, this.panY * this.dpr);
    ctx.strokeStyle = this.strokeColor;
    ctx.fillStyle   = this.strokeColor;
    ctx.lineWidth   = 2;
    ctx.lineCap     = "round";
    ctx.lineJoin    = "round";
    // pending proposal: dashed accent, removals dashed red, changed shapes faint beneath
    const accent = this.bgIsLight ? "#3b63d6" : "#7aa7f0";
    const dashed = (shape: Shape, color: string) => {
      ctx.save();
      ctx.setLineDash([6 / this.zoom, 5 / this.zoom]);
      this.drawShape({ ...shape, color } as Shape);
      ctx.restore();
    };
    this.existingShapes.forEach((s) => {
      if (s.id && this.previewRemove.has(s.id)) return dashed(s, "#e5484d");
      if (s.id && this.previewHide.has(s.id)) {
        ctx.globalAlpha = 0.2;
        this.drawShape(s);
        ctx.globalAlpha = 1;
        return;
      }
      this.drawShape(s);
    });
    this.previewShapes.forEach((s) => dashed(s, accent));
    this.drawSelectionOverlay();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.hasPreview()) this.onPreviewChange?.(this.previewInfo());
  }

  private drawGrid() {
    const ctx = this.ctx;
    const dotColor = this.bgIsLight ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.07)";
    const spacing  = 25 * this.zoom;
    const ox = ((this.panX % spacing) + spacing) % spacing;
    const oy = ((this.panY % spacing) + spacing) % spacing;
    const r  = Math.max(0.8, 0.8 * this.zoom);
    ctx.fillStyle = dotColor;
    for (let x = ox; x < this.logicalWidth;  x += spacing) {
      for (let y = oy; y < this.logicalHeight; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawShape(shape: Shape) {
    const ctx = this.ctx;
    switch (shape.type) {
      case "rect":
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        if (shape.fillColor) { ctx.fillStyle = shape.fillColor; ctx.fillRect(shape.x, shape.y, shape.width, shape.height); }
        if (shape.color) ctx.strokeStyle = shape.color;
        ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
        ctx.restore();
        break;
      case "ellipse":
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        ctx.beginPath();
        ctx.ellipse(shape.centerX, shape.centerY, Math.abs(shape.rx), Math.abs(shape.ry), 0, 0, Math.PI * 2);
        if (shape.fillColor) { ctx.fillStyle = shape.fillColor; ctx.fill(); }
        if (shape.color) ctx.strokeStyle = shape.color;
        ctx.stroke();
        ctx.restore();
        break;
      case "circle": // legacy
        ctx.beginPath();
        ctx.arc(shape.centerX, shape.centerY, Math.abs(shape.radius), 0, Math.PI * 2);
        ctx.stroke();
        break;
      case "diamond": {
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        const cx = shape.x + shape.width  / 2;
        const cy = shape.y + shape.height / 2;
        ctx.beginPath();
        ctx.moveTo(cx,              shape.y);
        ctx.lineTo(shape.x + shape.width, cy);
        ctx.lineTo(cx,              shape.y + shape.height);
        ctx.lineTo(shape.x,        cy);
        ctx.closePath();
        if (shape.fillColor) { ctx.fillStyle = shape.fillColor; ctx.fill(); }
        if (shape.color) ctx.strokeStyle = shape.color;
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "arrow": {
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        if (shape.color) ctx.strokeStyle = shape.color;
        const { startX, startY, endX, endY } = shape;
        const angle = Math.atan2(endY - startY, endX - startX);
        const hl = 14;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - hl * Math.cos(angle - Math.PI / 6), endY - hl * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(endX, endY);
        ctx.lineTo(endX - hl * Math.cos(angle + Math.PI / 6), endY - hl * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "line":
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        if (shape.color) ctx.strokeStyle = shape.color;
        ctx.beginPath();
        ctx.moveTo(shape.startX, shape.startY);
        ctx.lineTo(shape.endX,   shape.endY);
        ctx.stroke();
        ctx.restore();
        break;
      case "pencil": {
        const pts = shape.points;
        if (pts.length < 2) break;
        ctx.save();
        ctx.lineWidth = shape.strokeWidth ?? 2;
        if (shape.color) ctx.strokeStyle = shape.color;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2;
          const my = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "highlighter": {
        const pts = shape.points;
        if (pts.length < 2) break;
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.lineWidth   = 14;
        ctx.strokeStyle = shape.color ?? "#fbbf24";
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) / 2;
          const my = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "text":
        ctx.save();
        ctx.font      = `${shape.fontSize ?? 18}px Inter, ui-sans-serif, sans-serif`;
        ctx.fillStyle = shape.color ?? this.strokeColor;
        ctx.fillText(shape.text, shape.x, shape.y);
        ctx.restore();
        break;
      case "image": {
        const img = this.getImage(shape.url);
        ctx.save();
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, shape.x, shape.y, shape.width, shape.height);
        } else {
          ctx.fillStyle = this.bgIsLight ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.06)";
          ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
          ctx.strokeStyle = this.strokeColor;
          ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
          ctx.fillStyle = this.strokeColor;
          ctx.font = "13px Inter, ui-sans-serif, sans-serif";
          ctx.fillText("Loading image…", shape.x + 10, shape.y + shape.height / 2);
        }
        ctx.restore();
        break;
      }
      case "video": {
        const poster = shape.poster ? this.getImage(shape.poster) : null;
        ctx.save();
        if (poster && poster.complete && poster.naturalWidth > 0) {
          ctx.drawImage(poster, shape.x, shape.y, shape.width, shape.height);
          ctx.fillStyle = "rgba(0,0,0,0.35)";
          ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
        } else {
          ctx.fillStyle = "#111827";
          ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
        }
        ctx.strokeStyle = this.strokeColor;
        ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);

        const cx = shape.x + shape.width / 2;
        const cy = shape.y + shape.height / 2;
        const r  = Math.min(shape.width, shape.height) * 0.15;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.35, cy - r * 0.5);
        ctx.lineTo(cx - r * 0.35, cy + r * 0.5);
        ctx.lineTo(cx + r * 0.55, cy);
        ctx.closePath();
        ctx.fillStyle = "#111827";
        ctx.fill();
        ctx.restore();
        break;
      }
    }
  }

  private drawSelectionOverlay() {
    const ctx = this.ctx;

    if (this.selectedTool === "select" && this.dragKind === "marquee" && this.marqueeStart && this.marqueeCurrent) {
      const x = Math.min(this.marqueeStart.x, this.marqueeCurrent.x);
      const y = Math.min(this.marqueeStart.y, this.marqueeCurrent.y);
      const w = Math.abs(this.marqueeCurrent.x - this.marqueeStart.x);
      const h = Math.abs(this.marqueeCurrent.y - this.marqueeStart.y);
      ctx.save();
      ctx.fillStyle = "rgba(124,58,237,0.08)";
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 1 / this.zoom;
      ctx.setLineDash([4 / this.zoom, 4 / this.zoom]);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }

    // the outline renders regardless of tool so a fresh shape stays visibly selected
    if (this.selectedIds.size === 0) return;
    const selectedShapes = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
    if (selectedShapes.length === 0) return;
    const isLocked = selectedShapes.every((s) => s.locked);

    const bounds = this.getPaddedBounds(selectedShapes);
    ctx.save();
    ctx.strokeStyle = isLocked ? "#9ca3af" : "#7c3aed";
    ctx.lineWidth = 1.5 / this.zoom;
    ctx.setLineDash([5 / this.zoom, 4 / this.zoom]);
    ctx.strokeRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    ctx.restore();

    if (selectedShapes.length === 1 && !isLocked) {
      const handles = this.getHandlePositions(bounds);
      const hs = 8 / this.zoom;
      ctx.save();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 1.5 / this.zoom;
      (Object.keys(handles) as HandleId[]).forEach((id) => {
        const { x, y } = handles[id];
        ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs);
        ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs);
      });
      ctx.restore();
    }
  }

  // geometry helpers
  private getBounds(shape: Shape): Bounds {
    switch (shape.type) {
      case "rect":
      case "diamond":
      case "image":
      case "video":
        return { minX: shape.x, minY: shape.y, maxX: shape.x + shape.width, maxY: shape.y + shape.height };
      case "ellipse":
        return { minX: shape.centerX - shape.rx, minY: shape.centerY - shape.ry, maxX: shape.centerX + shape.rx, maxY: shape.centerY + shape.ry };
      case "circle":
        return { minX: shape.centerX - shape.radius, minY: shape.centerY - shape.radius, maxX: shape.centerX + shape.radius, maxY: shape.centerY + shape.radius };
      case "arrow":
      case "line":
        return { minX: Math.min(shape.startX, shape.endX), minY: Math.min(shape.startY, shape.endY), maxX: Math.max(shape.startX, shape.endX), maxY: Math.max(shape.startY, shape.endY) };
      case "pencil":
      case "highlighter": {
        const xs = shape.points.map((p) => p.x);
        const ys = shape.points.map((p) => p.y);
        return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
      }
      case "text": {
        const fontSize = shape.fontSize ?? 18;
        this.ctx.save();
        this.ctx.font = `${fontSize}px Inter, ui-sans-serif, sans-serif`;
        const width = this.ctx.measureText(shape.text).width;
        this.ctx.restore();
        return { minX: shape.x, minY: shape.y - fontSize, maxX: shape.x + width, maxY: shape.y + fontSize * 0.3 };
      }
    }
  }

  private getPaddedBounds(shapes: Shape[], padPx = 6): Bounds {
    let combined: Bounds | null = null;
    shapes.forEach((s) => {
      const b = this.getBounds(s);
      combined = combined
        ? { minX: Math.min(combined.minX, b.minX), minY: Math.min(combined.minY, b.minY), maxX: Math.max(combined.maxX, b.maxX), maxY: Math.max(combined.maxY, b.maxY) }
        : b;
    });
    if (!combined) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const pad = padPx / this.zoom;
    const c = combined as Bounds;
    return { minX: c.minX - pad, minY: c.minY - pad, maxX: c.maxX + pad, maxY: c.maxY + pad };
  }

  private getHandlePositions(bounds: Bounds): Record<HandleId, { x: number; y: number }> {
    const { minX, minY, maxX, maxY } = bounds;
    const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
    return {
      nw: { x: minX, y: minY }, n: { x: midX, y: minY }, ne: { x: maxX, y: minY },
      e:  { x: maxX, y: midY }, se: { x: maxX, y: maxY }, s: { x: midX, y: maxY },
      sw: { x: minX, y: maxY }, w: { x: minX, y: midY },
    };
  }

  private hitTestHandle(bounds: Bounds, point: { x: number; y: number }): HandleId | null {
    const handles = this.getHandlePositions(bounds);
    const hs = 10 / this.zoom;
    for (const id of Object.keys(handles) as HandleId[]) {
      const h = handles[id];
      if (Math.abs(point.x - h.x) <= hs && Math.abs(point.y - h.y) <= hs) return id;
    }
    return null;
  }

  private getResizeAnchor(bounds: Bounds, handle: HandleId) {
    return this.getHandlePositions(bounds)[OPPOSITE_HANDLE[handle]];
  }

  private translateShape(shape: Shape, dx: number, dy: number) {
    if (shape.locked) return;
    switch (shape.type) {
      case "rect":
      case "diamond":
      case "image":
      case "video":
      case "text":
        shape.x += dx; shape.y += dy;
        break;
      case "ellipse":
      case "circle":
        shape.centerX += dx; shape.centerY += dy;
        break;
      case "arrow":
      case "line":
        shape.startX += dx; shape.startY += dy;
        shape.endX += dx; shape.endY += dy;
        break;
      case "pencil":
      case "highlighter":
        shape.points = shape.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        break;
    }
  }

  private scaleShapeFromAnchor(shape: Shape, anchorX: number, anchorY: number, scaleX: number, scaleY: number) {
    if (shape.locked) return;
    const sx = (x: number) => anchorX + (x - anchorX) * scaleX;
    const sy = (y: number) => anchorY + (y - anchorY) * scaleY;
    switch (shape.type) {
      case "rect":
      case "diamond":
      case "image":
      case "video": {
        const x1 = sx(shape.x), y1 = sy(shape.y);
        const x2 = sx(shape.x + shape.width), y2 = sy(shape.y + shape.height);
        shape.x = Math.min(x1, x2); shape.y = Math.min(y1, y2);
        shape.width  = Math.max(4, Math.abs(x2 - x1));
        shape.height = Math.max(4, Math.abs(y2 - y1));
        break;
      }
      case "ellipse": {
        const x1 = sx(shape.centerX - shape.rx), x2 = sx(shape.centerX + shape.rx);
        const y1 = sy(shape.centerY - shape.ry), y2 = sy(shape.centerY + shape.ry);
        shape.centerX = (x1 + x2) / 2; shape.centerY = (y1 + y2) / 2;
        shape.rx = Math.max(2, Math.abs(x2 - x1) / 2);
        shape.ry = Math.max(2, Math.abs(y2 - y1) / 2);
        break;
      }
      case "circle": {
        const scale = (Math.abs(scaleX) + Math.abs(scaleY)) / 2;
        shape.centerX = sx(shape.centerX); shape.centerY = sy(shape.centerY);
        shape.radius = Math.max(2, Math.abs(shape.radius * scale));
        break;
      }
      case "arrow":
      case "line":
        shape.startX = sx(shape.startX); shape.startY = sy(shape.startY);
        shape.endX = sx(shape.endX); shape.endY = sy(shape.endY);
        break;
      case "pencil":
      case "highlighter":
        shape.points = shape.points.map((p) => ({ x: sx(p.x), y: sy(p.y) }));
        break;
      case "text": {
        const avgScale = (Math.abs(scaleX) + Math.abs(scaleY)) / 2;
        shape.x = sx(shape.x); shape.y = sy(shape.y);
        shape.fontSize = Math.max(8, Math.round((shape.fontSize ?? 18) * avgScale));
        break;
      }
    }
  }

  private updateSelectCursor(c: { x: number; y: number }) {
    if (this.selectedIds.size === 1) {
      const selected = this.existingShapes.find((s) => s.id && this.selectedIds.has(s.id));
      if (selected) {
        const bounds = this.getPaddedBounds([selected]);
        const handle = this.hitTestHandle(bounds, c);
        if (handle) { this.canvas.style.cursor = CURSOR_FOR_HANDLE[handle]; return; }
        if (c.x >= bounds.minX && c.x <= bounds.maxX && c.y >= bounds.minY && c.y <= bounds.maxY) {
          this.canvas.style.cursor = "move"; return;
        }
      }
    } else if (this.selectedIds.size > 1) {
      const shapes = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
      const bounds = this.getPaddedBounds(shapes);
      if (c.x >= bounds.minX && c.x <= bounds.maxX && c.y >= bounds.minY && c.y <= bounds.maxY) {
        this.canvas.style.cursor = "move"; return;
      }
    }
    this.canvas.style.cursor = "default";
  }

  private getImage(url: string): HTMLImageElement {
    let img = this.imageCache.get(url);
    if (!img) {
      img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => this.clearCanvas();
      img.src = url;
      this.imageCache.set(url, img);
    }
    return img;
  }

  private withZoom(fn: () => void) {
    const ctx = this.ctx;
    ctx.setTransform(this.zoom * this.dpr, 0, 0, this.zoom * this.dpr, this.panX * this.dpr, this.panY * this.dpr);
    ctx.strokeStyle = this.currentColor ?? this.strokeColor;
    ctx.fillStyle   = this.currentColor ?? this.strokeColor;
    ctx.lineWidth   = this.currentStrokeWidth;
    ctx.lineCap     = "round";
    ctx.lineJoin    = "round";
    fn();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  async init() {
    const { shapes, tailLength, lastEventId } = await getExistingShape(this.roomId);
    this.existingShapes = shapes;
    this.clearCanvas();
    // compacted client-side since it already holds the materialised board
    if (tailLength >= SNAPSHOT_EVERY) this.sendSnapshot(lastEventId);
  }

  private sendSnapshot(upTo: number) {
    this.socket.send(JSON.stringify({
      type: "board",
      roomId: this.roomId,
      message: JSON.stringify({ snapshot: true, upTo, shapes: this.existingShapes }),
    }));
  }

  private socketMsgHandler = (event: MessageEvent) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "board_failed") {
      // already drawn locally but not saved or broadcast
      console.error(`[draw] a change to room ${msg.roomId} failed to save — it will not persist or sync to other clients.`);
      return;
    }
    if (msg.type?.startsWith("chat_") || msg.type?.startsWith("ai_stream")) {
      this.onChat?.(msg);
      return;
    }
    if (msg.type === "ai_activity") {
      this.onAIActivity?.(msg.state === "generating" ? msg.name : null);
      return;
    }
    if (msg.type !== "board") return;

    let data: { shape?: Shape; shapes?: Shape[]; erase?: string[]; reorder?: string[] };
    try { data = JSON.parse(msg.message); } catch { return; }

    if (data.reorder) {
      const order = new Map(data.reorder.map((id, i) => [id, i]));
      this.existingShapes.sort((a, b) => (order.get(a.id!) ?? 0) - (order.get(b.id!) ?? 0));
      this.clearCanvas();
      return;
    }

    if (data.shape || data.shapes) {
      const incoming = data.shapes ?? [data.shape!];
      for (const shape of incoming) {
        const idx = this.existingShapes.findIndex((s) => s.id === shape.id);
        if (idx >= 0) this.existingShapes[idx] = shape;
        else this.existingShapes.push(shape);
      }
      this.clearCanvas();
    } else if (data.erase && Array.isArray(data.erase)) {
      const ids = new Set(data.erase as string[]);
      this.existingShapes = this.existingShapes.filter((s) => !(s.id && ids.has(s.id)));
      this.pruneSelection();
      this.clearCanvas();
    }
  };

  initSocketHandler() {
    this.socket.addEventListener("message", this.socketMsgHandler);
  }

  // mouse
  pointerDownHandler = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.mouseDownHandler(e);
  };

  mouseDownHandler = (e: MouseEvent) => {
    if (e.button !== 0) return;

    // using the canvas while a suggestion is pending discards it
    if (this.hasPreview() && this.selectedTool !== "hand") {
      this.requestDiscardPreview?.();
    }

    if (this.selectedTool === "hand") {
      this.isPanning  = true;
      this.panStartX  = e.clientX - this.panX;
      this.panStartY  = e.clientY - this.panY;
      this.canvas.style.cursor = "grabbing";
      return;
    }

    if (this.selectedTool === "text") {
      const c = this.toCanvas(e.clientX, e.clientY);
      this.onTextRequest?.(e.clientX, e.clientY, c.x, c.y);
      return;
    }

    if (this.selectedTool === "select") {
      const c = this.toCanvas(e.clientX, e.clientY);

      // 1) resize handle, only when exactly one unlocked shape is selected
      if (this.selectedIds.size === 1) {
        const selected = this.existingShapes.find((s) => s.id && this.selectedIds.has(s.id));
        if (selected && !selected.locked) {
          const bounds = this.getPaddedBounds([selected]);
          const handle = this.hitTestHandle(bounds, c);
          if (handle) {
            this.dragKind = "resize";
            this.resizeHandle = handle;
            this.resizeShapeId = selected.id!;
            this.resizeOriginalShape = structuredClone(selected);
            this.resizeOriginalBounds = bounds;
            return;
          }
        }
      }

      // 2) a shape under the pointer beats the selection box
      const thr = 10 / this.zoom;
      const hit = [...this.existingShapes].reverse().find((s) => isPreciseHit(s, c.x, c.y, thr));
      const hitSelected = !!hit?.id && this.selectedIds.has(hit.id);

      // inside the selection bounds drags the group, unless every shape is locked
      if (this.selectedIds.size > 0 && (!hit || hitSelected) && !(hitSelected && e.shiftKey)) {
        const selectedShapes = this.existingShapes.filter((s) => s.id && this.selectedIds.has(s.id));
        const bounds = this.getPaddedBounds(selectedShapes);
        const anyMovable = selectedShapes.some((s) => !s.locked);
        if (anyMovable && c.x >= bounds.minX && c.x <= bounds.maxX && c.y >= bounds.minY && c.y <= bounds.maxY) {
          this.dragKind = "move";
          this.dragLastPoint = c;
          this.moveSnapshots = selectedShapes.map((s) => structuredClone(s));
          return;
        }
      }

      // 3) click a shape to select it, shift toggles

      if (hit) {
        if (e.shiftKey) {
          const next = new Set(this.selectedIds);
          if (hit.id) { if (next.has(hit.id)) next.delete(hit.id); else next.add(hit.id); }
          this.selectedIds = next;
        } else {
          this.selectedIds = new Set(hit.id ? [hit.id] : []);
          this.dragKind = "move";
          this.dragLastPoint = c;
          this.moveSnapshots = [structuredClone(hit)];
        }
        this.emitSelectionChange();
        this.clearCanvas();
        return;
      }

      // 4) empty space clears (unless shift) and starts a marquee
      if (!e.shiftKey) this.selectedIds.clear();
      this.dragKind = "marquee";
      this.marqueeStart = c;
      this.marqueeCurrent = c;
      this.emitSelectionChange();
      this.clearCanvas();
      return;
    }

    const c = this.toCanvas(e.clientX, e.clientY);
    this.startX  = c.x;
    this.startY  = c.y;
    this.clicked = true;

    if (this.selectedTool === "pencil" || this.selectedTool === "highlighter") {
      this.currentPencilPoints = [{ x: c.x, y: c.y }];
    }
    if (this.selectedTool === "eraser") {
      this.pendingErasedIds = new Set();
      this.pendingErasedShapes = [];
    }
  };

  // double-click opens videos so a single click can still select and move them
  dblClickHandler = (e: MouseEvent) => {
    if (this.selectedTool !== "select") return;
    const c = this.toCanvas(e.clientX, e.clientY);
    const hit = [...this.existingShapes].reverse().find(
      (s): s is VideoShape =>
        s.type === "video" &&
        c.x >= s.x && c.x <= s.x + s.width &&
        c.y >= s.y && c.y <= s.y + s.height
    );
    if (hit) this.onVideoOpen?.(hit);
  };

  // moves are coalesced to one per frame; mouseup flushes any pending one
  private moveRaf = 0;
  private pendingMove: MouseEvent | null = null;
  mouseMoveHandler = (e: MouseEvent) => {
    if (this.dragKind === "none" && !this.isPanning) return this.handleMove(e);
    this.pendingMove = e;
    if (!this.moveRaf) {
      this.moveRaf = requestAnimationFrame(() => {
        this.moveRaf = 0;
        const next = this.pendingMove;
        this.pendingMove = null;
        if (next) this.handleMove(next);
      });
    }
  };

  private flushMove() {
    if (!this.moveRaf) return;
    cancelAnimationFrame(this.moveRaf);
    this.moveRaf = 0;
    const next = this.pendingMove;
    this.pendingMove = null;
    if (next) this.handleMove(next);
  }

  private handleMove = (e: MouseEvent) => {
    if (this.isPanning) {
      this.panX = e.clientX - this.panStartX;
      this.panY = e.clientY - this.panStartY;
      this.clearCanvas();
      return;
    }

    if (this.dragKind !== "none") {
      const c = this.toCanvas(e.clientX, e.clientY);

      if (this.dragKind === "move" && this.dragLastPoint) {
        const dx = c.x - this.dragLastPoint.x;
        const dy = c.y - this.dragLastPoint.y;
        this.selectedIds.forEach((id) => {
          const shape = this.existingShapes.find((s) => s.id === id);
          if (shape) this.translateShape(shape, dx, dy);
        });
        this.dragLastPoint = c;
        this.clearCanvas();
      } else if (
        this.dragKind === "resize" && this.resizeOriginalShape &&
        this.resizeOriginalBounds && this.resizeHandle && this.resizeShapeId
      ) {
        const target = this.existingShapes.find((s) => s.id === this.resizeShapeId);
        if (target) {
          const ob = this.resizeOriginalBounds;
          const handle = this.resizeHandle;
          const anchor = this.getResizeAnchor(ob, handle);

          let scaleX = 1;
          const mx = MOVING_X[handle];
          if (mx) {
            const originalEdge = mx === "min" ? ob.minX : ob.maxX;
            const denom = originalEdge - anchor.x;
            scaleX = denom !== 0 ? (c.x - anchor.x) / denom : 1;
          }

          let scaleY = 1;
          const my = MOVING_Y[handle];
          if (my) {
            const originalEdge = my === "min" ? ob.minY : ob.maxY;
            const denom = originalEdge - anchor.y;
            scaleY = denom !== 0 ? (c.y - anchor.y) / denom : 1;
          }

          const fresh = structuredClone(this.resizeOriginalShape);
          this.scaleShapeFromAnchor(fresh, anchor.x, anchor.y, scaleX, scaleY);
          Object.assign(target, fresh);
        }
        this.clearCanvas();
      } else if (this.dragKind === "marquee") {
        this.marqueeCurrent = c;
        this.clearCanvas();
      }
      return;
    }

    if (this.selectedTool === "select") {
      this.updateSelectCursor(this.toCanvas(e.clientX, e.clientY));
    }

    if (!this.clicked) return;

    const c = this.toCanvas(e.clientX, e.clientY);
    const w = c.x - this.startX;
    const h = c.y - this.startY;

    if (this.selectedTool === "eraser") {
      const thr = 20 / this.zoom;
      const toRemove = this.existingShapes.filter((s) => isNearShape(s, c.x, c.y, thr));
      toRemove.forEach((s) => {
        if (s.id) {
          this.pendingErasedIds.add(s.id);
          this.pendingErasedShapes.push(s);
        }
      });
      if (toRemove.length > 0) {
        this.existingShapes = this.existingShapes.filter((s) => !toRemove.includes(s));
        this.clearCanvas();
      }
      return;
    }

    if (this.selectedTool === "pencil" || this.selectedTool === "highlighter") {
      const isHighlighter = this.selectedTool === "highlighter";
      this.currentPencilPoints.push({ x: c.x, y: c.y });
      this.clearCanvas();
      this.withZoom(() => {
        const pts = this.currentPencilPoints;
        if (pts.length < 2) return;
        if (isHighlighter) {
          this.ctx.save();
          this.ctx.globalAlpha = 0.35;
          this.ctx.lineWidth   = 14;
          this.ctx.strokeStyle = this.currentColor ?? "#fbbf24";
        }
        this.ctx.beginPath();
        this.ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) this.ctx.lineTo(pts[i].x, pts[i].y);
        this.ctx.stroke();
        if (isHighlighter) this.ctx.restore();
      });
      return;
    }

    this.clearCanvas();
    this.withZoom(() => {
      const ctx = this.ctx;
      switch (this.selectedTool) {
        case "rect": {
          const rx = Math.min(this.startX, c.x), ry = Math.min(this.startY, c.y);
          if (this.currentFillColor) { ctx.fillStyle = this.currentFillColor; ctx.fillRect(rx, ry, Math.abs(w), Math.abs(h)); }
          ctx.strokeRect(rx, ry, Math.abs(w), Math.abs(h));
          break;
        }
        case "ellipse":
          ctx.beginPath();
          ctx.ellipse(this.startX + w / 2, this.startY + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
          if (this.currentFillColor) { ctx.fillStyle = this.currentFillColor; ctx.fill(); }
          ctx.stroke();
          break;
        case "diamond": {
          const dx = Math.min(this.startX, c.x), dy = Math.min(this.startY, c.y);
          const dw = Math.abs(w),                dh = Math.abs(h);
          const cx = dx + dw / 2,               cy = dy + dh / 2;
          ctx.beginPath();
          ctx.moveTo(cx, dy); ctx.lineTo(dx + dw, cy);
          ctx.lineTo(cx, dy + dh); ctx.lineTo(dx, cy);
          ctx.closePath();
          if (this.currentFillColor) { ctx.fillStyle = this.currentFillColor; ctx.fill(); }
          ctx.stroke();
          break;
        }
        case "arrow": {
          const angle = Math.atan2(c.y - this.startY, c.x - this.startX);
          const hl = 14;
          ctx.beginPath();
          ctx.moveTo(this.startX, this.startY); ctx.lineTo(c.x, c.y);
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(c.x - hl * Math.cos(angle - Math.PI / 6), c.y - hl * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(c.x - hl * Math.cos(angle + Math.PI / 6), c.y - hl * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
          break;
        }
        case "line":
          ctx.beginPath();
          ctx.moveTo(this.startX, this.startY);
          ctx.lineTo(c.x, c.y);
          ctx.stroke();
          break;
      }
    });
  };

  mouseUpHandler = (e: MouseEvent) => {
    this.flushMove();
    if (this.isPanning) {
      this.isPanning = false;
      this.canvas.style.cursor = "grab";
      return;
    }

    if (this.dragKind !== "none") {
      const c = this.toCanvas(e.clientX, e.clientY);

      if (this.dragKind === "move" && this.moveSnapshots.length > 0) {
        const before = this.moveSnapshots;
        const moved = before.some((snap) => {
          const cur = this.existingShapes.find((s) => s.id === snap.id);
          return cur && JSON.stringify(cur) !== JSON.stringify(snap);
        });
        if (moved) {
          this.history.push({ type: "update", before });
          this.redoStack = [];
          before.forEach((snap) => {
            const cur = this.existingShapes.find((s) => s.id === snap.id);
            if (cur) this.broadcastShapeUpdate(cur);
          });
        }
      } else if (this.dragKind === "resize" && this.resizeOriginalShape) {
        const before = [this.resizeOriginalShape];
        const cur = this.existingShapes.find((s) => s.id === this.resizeShapeId);
        if (cur && JSON.stringify(cur) !== JSON.stringify(this.resizeOriginalShape)) {
          this.history.push({ type: "update", before });
          this.redoStack = [];
          this.broadcastShapeUpdate(cur);
        }
      } else if (this.dragKind === "marquee" && this.marqueeStart) {
        const rectMinX = Math.min(this.marqueeStart.x, c.x);
        const rectMaxX = Math.max(this.marqueeStart.x, c.x);
        const rectMinY = Math.min(this.marqueeStart.y, c.y);
        const rectMaxY = Math.max(this.marqueeStart.y, c.y);
        const dragged = rectMaxX - rectMinX > 3 || rectMaxY - rectMinY > 3;
        if (dragged) {
          const found = this.existingShapes.filter((s) => {
            const b = this.getBounds(s);
            return b.minX <= rectMaxX && b.maxX >= rectMinX && b.minY <= rectMaxY && b.maxY >= rectMinY;
          });
          const ids = found.map((s) => s.id).filter((id): id is string => Boolean(id));
          if (e.shiftKey) ids.forEach((id) => this.selectedIds.add(id));
          else this.selectedIds = new Set(ids);
        }
      }

      this.dragKind = "none";
      this.resizeHandle = null;
      this.resizeShapeId = null;
      this.resizeOriginalShape = null;
      this.resizeOriginalBounds = null;
      this.marqueeStart = null;
      this.marqueeCurrent = null;
      this.moveSnapshots = [];
      this.emitSelectionChange();
      this.clearCanvas();
      return;
    }

    if (!this.clicked) return;
    this.clicked = false;

    const c = this.toCanvas(e.clientX, e.clientY);
    const w = c.x - this.startX;
    const h = c.y - this.startY;

    if (this.selectedTool === "eraser") {
      if (this.pendingErasedIds.size > 0) {
        const ids = [...this.pendingErasedIds];
        this.history.push({ type: "erase", shapes: [...this.pendingErasedShapes] });
        this.pendingErasedIds = new Set();
        this.pendingErasedShapes = [];
        this.sendErase(ids);
      }
      this.clearCanvas();
      return;
    }

    let shape: Shape | null = null;
    const id = genId();

    const color = this.currentColor ?? undefined;
    const fillColor = this.currentFillColor ?? undefined;
    const strokeWidth = this.currentStrokeWidth;

    switch (this.selectedTool) {
      case "rect":
        if (Math.abs(w) > 2 || Math.abs(h) > 2)
          shape = { type: "rect", id, x: Math.min(this.startX, c.x), y: Math.min(this.startY, c.y), width: Math.abs(w), height: Math.abs(h), color, fillColor, strokeWidth };
        break;
      case "ellipse":
        if (Math.abs(w) > 2 || Math.abs(h) > 2)
          shape = { type: "ellipse", id, centerX: this.startX + w / 2, centerY: this.startY + h / 2, rx: Math.abs(w / 2), ry: Math.abs(h / 2), color, fillColor, strokeWidth };
        break;
      case "diamond":
        if (Math.abs(w) > 2 || Math.abs(h) > 2)
          shape = { type: "diamond", id, x: Math.min(this.startX, c.x), y: Math.min(this.startY, c.y), width: Math.abs(w), height: Math.abs(h), color, fillColor, strokeWidth };
        break;
      case "arrow":
        if (Math.hypot(w, h) > 5)
          shape = { type: "arrow", id, startX: this.startX, startY: this.startY, endX: c.x, endY: c.y, color, strokeWidth };
        break;
      case "line":
        if (Math.hypot(w, h) > 5)
          shape = { type: "line", id, startX: this.startX, startY: this.startY, endX: c.x, endY: c.y, color, strokeWidth };
        break;
      case "pencil":
        if (this.currentPencilPoints.length > 1)
          shape = { type: "pencil", id, points: [...this.currentPencilPoints], color, strokeWidth };
        this.currentPencilPoints = [];
        break;
      case "highlighter":
        if (this.currentPencilPoints.length > 1)
          shape = { type: "highlighter", id, points: [...this.currentPencilPoints], color };
        this.currentPencilPoints = [];
        break;
    }

    if (shape) {
      this.addShape(shape);
      // boxes, ellipses, diamonds, arrows and lines drop back to select; freehand stays on
      if (["rect", "ellipse", "diamond", "arrow", "line"].includes(shape.type)) this.onInsert?.();
    } else this.clearCanvas();
  };

  wheelHandler = (e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = this.canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      // trackpads send many small deltas, scale by magnitude
      const intensity = Math.min(Math.abs(e.deltaY), 50) / 50;
      const factor = e.deltaY < 0 ? 1 + 0.35 * intensity : 1 - 0.3 * intensity;
      this.zoomAbout(this.zoom * factor, mx, my);
    } else {
      this.panX -= e.deltaX;
      this.panY -= e.deltaY;
      this.clearCanvas();
    }
  };

  initMouseHandlers() {
    // pointer capture so drags that leave the canvas still end, and touch/pen work too
    this.canvas.addEventListener("pointerdown",   this.pointerDownHandler);
    this.canvas.addEventListener("pointerup",     this.mouseUpHandler);
    this.canvas.addEventListener("pointercancel", this.mouseUpHandler);
    this.canvas.addEventListener("pointermove",   this.mouseMoveHandler);
    this.canvas.addEventListener("dblclick",  this.dblClickHandler);
  }
}

// helpers
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full  = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const num   = parseInt(full, 16);
  if (full.length !== 6 || Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function isNearRectOutline(x: number, y: number, rx: number, ry: number, w: number, h: number, thr: number): boolean {
  const edges: [number, number, number, number][] = [
    [rx, ry, rx + w, ry], [rx + w, ry, rx + w, ry + h],
    [rx + w, ry + h, rx, ry + h], [rx, ry + h, rx, ry],
  ];
  return edges.some(([ax, ay, bx, by]) => segDist(x, y, ax, ay, bx, by) <= thr);
}

function isNearDiamondOutline(x: number, y: number, dx: number, dy: number, w: number, h: number, thr: number): boolean {
  const cx = dx + w / 2, cy = dy + h / 2;
  const top = { x: cx, y: dy }, right = { x: dx + w, y: cy }, bottom = { x: cx, y: dy + h }, left = { x: dx, y: cy };
  const edges = [[top, right], [right, bottom], [bottom, left], [left, top]] as const;
  return edges.some(([a, b]) => segDist(x, y, a.x, a.y, b.x, b.y) <= thr);
}

// near the ellipse ring, not just inside it; close enough for clicking
function isNearEllipseOutline(x: number, y: number, cx: number, cy: number, rx: number, ry: number, thr: number): boolean {
  const ndx = (x - cx) / Math.max(1e-6, rx);
  const ndy = (y - cy) / Math.max(1e-6, ry);
  const normalizedDist = Math.sqrt(ndx * ndx + ndy * ndy);
  const tolerance = thr / (Math.max(1e-6, (rx + ry) / 2));
  return Math.abs(normalizedDist - 1) <= tolerance;
}

// unfilled closed shapes only hit near their outline, so they don't swallow nested shapes
function isPreciseHit(shape: Shape, x: number, y: number, thr: number): boolean {
  switch (shape.type) {
    case "rect":
      if (shape.fillColor) return isNearShape(shape, x, y, thr);
      return isNearRectOutline(x, y, shape.x, shape.y, shape.width, shape.height, thr);
    case "diamond":
      if (shape.fillColor) return isNearShape(shape, x, y, thr);
      return isNearDiamondOutline(x, y, shape.x, shape.y, shape.width, shape.height, thr);
    case "ellipse":
      if (shape.fillColor) return isNearShape(shape, x, y, thr);
      return isNearEllipseOutline(x, y, shape.centerX, shape.centerY, shape.rx, shape.ry, thr);
    default:
      return isNearShape(shape, x, y, thr);
  }
}

function isNearShape(shape: Shape, x: number, y: number, thr: number): boolean {
  switch (shape.type) {
    case "rect":
      return x >= shape.x - thr && x <= shape.x + shape.width  + thr &&
             y >= shape.y - thr && y <= shape.y + shape.height + thr;
    case "ellipse": {
      const dx = (x - shape.centerX) / (shape.rx + thr);
      const dy = (y - shape.centerY) / (shape.ry + thr);
      return dx * dx + dy * dy <= 1;
    }
    case "circle":
      return Math.hypot(x - shape.centerX, y - shape.centerY) <= shape.radius + thr;
    case "diamond":
      return x >= shape.x - thr && x <= shape.x + shape.width  + thr &&
             y >= shape.y - thr && y <= shape.y + shape.height + thr;
    case "arrow":
    case "line":
      return segDist(x, y, shape.startX, shape.startY, shape.endX, shape.endY) <= thr;
    case "pencil":
    case "highlighter":
      return shape.points.some((p) => Math.hypot(p.x - x, p.y - y) <= thr * 2);
    case "text":
      return x >= shape.x - thr && x <= shape.x + 200 &&
             y >= shape.y - 20 - thr && y <= shape.y + thr;
    case "image":
    case "video":
      return x >= shape.x - thr && x <= shape.x + shape.width  + thr &&
             y >= shape.y - thr && y <= shape.y + shape.height + thr;
    default:
      return false;
  }
}
