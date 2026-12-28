import { z } from "zod";

// every field required: openai strict mode rejects optionals, so clamp() fills defaults
export const NodeSchema = z.object({
  id: z.string(),
  type: z.enum(["rectangle", "diamond", "ellipse"]),
  label: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const ConnectionSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string(),
});

export const DiagramSchema = z.object({
  title: z.string(),
  elements: z.array(NodeSchema),
  connections: z.array(ConnectionSchema),
});

export type DiagramNode = z.infer<typeof NodeSchema> & { stroke: string; fill: string };
export type DiagramConnection = z.infer<typeof ConnectionSchema>;
export type Diagram = { title: string; elements: DiagramNode[]; connections: DiagramConnection[] };

// saturated strokes on pale fills vanish on a dark canvas, so each theme gets its own ramp
const PALETTE_LIGHT = [
  { stroke: "#2563eb", fill: "#dbeafe" },
  { stroke: "#16a34a", fill: "#dcfce7" },
  { stroke: "#7c3aed", fill: "#ede9fe" },
  { stroke: "#ea580c", fill: "#ffedd5" },
  { stroke: "#0891b2", fill: "#cffafe" },
  { stroke: "#be123c", fill: "#ffe4e6" },
  { stroke: "#475569", fill: "#f1f5f9" },
];

const PALETTE_DARK = [
  { stroke: "#7dd3fc", fill: "#0c2a3f" },
  { stroke: "#86efac", fill: "#0d2f1d" },
  { stroke: "#c4b5fd", fill: "#241b4a" },
  { stroke: "#fdba74", fill: "#3a2008" },
  { stroke: "#67e8f9", fill: "#0b2f36" },
  { stroke: "#fda4af", fill: "#3c1220" },
  { stroke: "#cbd5e1", fill: "#1e2430" },
];

export type Theme = "light" | "dark";

export const titleColorFor = (theme: Theme) => (theme === "dark" ? "#e2e8f0" : "#0f172a");
export const edgeColorFor = (theme: Theme) => (theme === "dark" ? "#94a3b8" : "#64748b");

const MAX_NODES = 12;
const clampNum = (v: unknown, lo: number, hi: number, fallback: number) =>
  Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : fallback;

const slug = (v: string, fallback: string) =>
  v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;

// connection labels are drawn at 14px, about 0.55em a character, plus room for the arrowhead
const labelRoom = (label: string) => label.length * 14 * 0.55 + 36;

// spread the columns until every label on a sideways arrow fits between its two boxes
function spreadForLabels(elements: DiagramNode[], connections: DiagramConnection[]) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  let stretch = 1;
  for (const c of connections) {
    const [a, b] = [byId.get(c.from)!, byId.get(c.to)!].sort((p, q) => p.x - q.x) as [DiagramNode, DiagramNode];
    const gap = b.x - (a.x + a.width);
    const stacked = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height)) >= gap;
    if (c.label && gap > 0 && !stacked) stretch = Math.max(stretch, (a.width + labelRoom(c.label)) / (b.x - a.x));
  }
  if (stretch > 1) for (const e of elements) e.x = Math.round(e.x * stretch);
}

// trust boundary: a hallucinating model must not put nonsense on someone's canvas
export function clamp(raw: z.infer<typeof DiagramSchema>, theme: Theme = "light"): Diagram {
  const elements = raw.elements.slice(0, MAX_NODES).map((n, i) => {
    const ramp = theme === "dark" ? PALETTE_DARK : PALETTE_LIGHT;
    const palette = ramp[i % ramp.length]!;
    return {
      id: slug(n.id, `node-${i + 1}`),
      type: n.type,
      label: n.label.replace(/\s+/g, " ").trim().slice(0, 56) || `Step ${i + 1}`,
      x: clampNum(n.x, -5000, 5000, (i % 3) * 300),
      y: clampNum(n.y, -5000, 5000, Math.floor(i / 3) * 170),
      width: clampNum(n.width, 180, 300, 240),
      height: clampNum(n.height, 80, 150, 96),
      stroke: palette.stroke,
      fill: palette.fill,
    };
  });

  const ids = new Set(elements.map((e) => e.id));
  const connections = raw.connections
    .map((c, i) => ({
      id: slug(c.id, `edge-${i + 1}`),
      from: slug(c.from, ""),
      to: slug(c.to, ""),
      label: c.label.replace(/\s+/g, " ").trim().slice(0, 32),
    }))
    // models routinely invent edges to nodes they never emitted
    .filter((c) => ids.has(c.from) && ids.has(c.to) && c.from !== c.to);

  spreadForLabels(elements, connections);
  return { title: raw.title.trim().slice(0, 80) || "Diagram", elements, connections };
}

export const DIAGRAM_SYSTEM = `You turn a description into a clear, labelled diagram.

Work out what kind of diagram is being asked for and follow its conventions:
- Process or flow: ellipses for start and end, rectangles for steps, diamonds for
  decisions, top to bottom.
- System or architecture: clients and users on the left, services in the middle,
  datastores and external systems on the right.
- Screen or wireframe: navigation, headers, content sections, cards and actions as
  blocks, connected along the user's path.
- Anything else: group related things and connect them in reading order.

Quality rules:
- Produce 6 to 10 nodes unless the request is very small.
- Short labels: 2 to 6 words, no sentences.
- Connection labels only when they clarify the relationship, otherwise "".
- Lay nodes on a clean grid with no overlap: about 300 apart horizontally, 170 vertically.
- Start near x=0, y=0. Use width 220-280 and height 80-120.
- Every connection must reference ids that exist in elements.`;
