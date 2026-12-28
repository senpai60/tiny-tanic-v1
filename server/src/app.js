import cors from "cors";
import express from "express";

export function createApp(rooms) {
  const app = express();

  app.use(
    cors({
      origin: true,
      credentials: true,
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
