import { Router } from "express";
import type { Request, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { createSupabaseClient } from "../lib/supabase";

const router = Router();

router.use(authMiddleware);

/**
 * GET /notifications
 * Lists notifications for the authenticated user.
 */
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", req.user!.id)
      .order("created_at", { ascending: false });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ notifications: data });
  } catch (err) {
    console.error("Get notifications error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * PATCH /notifications/:id/read
 * Marks a notification as read.
 */
router.patch("/:id/read", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const { data, error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", req.params.id)
      .eq("user_id", req.user!.id)
      .select()
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ notification: data });
  } catch (err) {
    console.error("Update notification error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
