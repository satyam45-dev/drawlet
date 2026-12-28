import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { auth } from "./routes/auth";
import { google } from "./routes/google";
import { rooms } from "./routes/rooms";
import { ai } from "./routes/ai";
import { uploads } from "./routes/uploads";
import { warmModels, activeModels } from "@repo/ai";
import { attachRealtime, stats } from "./realtime";

const PORT = Number(process.env.PORT) || 8080;
const origins = (process.env.WEB_ORIGIN ?? "http://localhost:3001").split(",").map((o) => o.trim());

const app = express();

app.use(cors({ origin: origins }));
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => void res.send("ok"));
app.get("/metrics", (_req, res) => void res.json({ ...stats(), models: activeModels() }));

app.use("/auth/google", google);
app.use("/auth", auth);
app.use("/ai", ai);
app.use(rooms);
app.use(uploads);

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err?.type === "entity.parse.failed") return void res.status(400).json({ message: "Invalid JSON body." });
  console.error("[api]", err);
  res.status(500).json({ message: "Something went wrong." });
};
app.use(onError);

const server = app.listen(PORT, () => console.log(`Drawlet server on :${PORT}`));
attachRealtime(server);

warmModels().then(
  () => console.log("[ai] models", JSON.stringify(activeModels())),
  (err) => console.warn("[ai] model check failed, using the default order", err?.message ?? err),
);
