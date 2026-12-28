import cors from "cors";
import express from "express";

export function createApp(rooms) {
  const app = express();

  const rawOrigin = process.env.CLIENT_URL;
  const corsOrigin = rawOrigin
    ? rawOrigin.split(",").map((s) => s.trim()).filter(Boolean)
    : "*";

  app.use(
    cors({
      origin: corsOrigin,
      credentials: corsOrigin !== "*",
    })
  );
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      rooms: Object.keys(rooms).length,
    });
  });

  return app;
}
