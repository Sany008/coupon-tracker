import { Router } from "express";
import type { Request, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { supabaseAdmin } from "../lib/supabase";

const router = Router();

router.use(authMiddleware);

/**
 * POST /upload/image
 * Uploads a base64 encoded image to Supabase Storage.
 * Body: { image: "base64_string", filename: "my-coupon.jpg" }
 */
router.post("/image", async (req: Request, res: Response): Promise<void> => {
  const { image, filename } = req.body as { image: string; filename?: string };

  if (!image) {
    res.status(400).json({ error: "Image data (base64) is required" });
    return;
  }

  try {
    const fileName = filename || `upload_${Date.now()}.jpg`;
    const filePath = `${req.user!.id}/${fileName}`;
    
    // Decode base64 string to Buffer
    const imageBuffer = Buffer.from(image, "base64");

    const { data, error } = await supabaseAdmin.storage
      .from("images")
      .upload(filePath, imageBuffer, {
        contentType: "image/jpeg",
        upsert: true,
      });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const { data: { publicUrl } } = supabaseAdmin.storage
      .from("images")
      .getPublicUrl(filePath);

    res.json({
      message: "Image uploaded successfully",
      url: publicUrl,
      path: data.path,
    });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ error: "Internal server error during upload" });
  }
});

export default router;
