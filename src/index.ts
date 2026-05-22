import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth";
import couponRoutes from "./routes/coupons";
import aiRoutes from "./routes/ai";
import uploadRoutes from "./routes/upload";
import notificationRoutes from "./routes/notifications";

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Middleware ──────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: "10mb" })); // large limit for base64 images

// ─── Health check ───────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "coupon-tracker-api",
    timestamp: new Date().toISOString(),
  });
});

// ─── Routes ─────────────────────────────────────────────────
app.use("/auth", authRoutes);
app.use("/coupons", couponRoutes);
app.use("/ai", aiRoutes);
app.use("/upload", uploadRoutes);
app.use("/notifications", notificationRoutes);

// ─── 404 handler ────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// ─── Global error handler ───────────────────────────────────
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("Unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
);

// ─── Start server ───────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 Coupon Tracker API running on http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/health`);
});

export default app;
