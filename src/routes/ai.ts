import { Router } from "express";
import type { Request, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { createSupabaseClient } from "../lib/supabase";

const router = Router();

// All AI routes require authentication
router.use(authMiddleware);

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

/**
 * POST /ai/extract
 * Extract coupons from text and/or an image using Gemini.
 * Body: { text?: string, image?: string (base64 JPEG) }
 */
router.post(
  "/extract",
  async (req: Request, res: Response): Promise<void> => {
    const { text, image } = req.body as {
      text?: string;
      image?: string;
    };

    if (!text && !image) {
      res
        .status(400)
        .json({ error: "At least one of text or image is required" });
      return;
    }

    const extractionPrompt = `
Extract coupon details from the following information.
Return a raw JSON array of objects. Do not include markdown formatting or tags like \`\`\`json.
Each object should have the exact following keys:
- code: String (the promo code, e.g., "FLY20")
- brand: String (e.g., "MakeMyTrip")
- description: String (e.g., "20% off on flights")
- discountAmount: Double (exact discount value, nullable)
- discountPercentage: Double (percentage discount, nullable)
- category: String (Must be one of "Flights", "Hotels", "Food Delivery", "Grocery", "Shopping", "Fashion", "Electronics", "Entertainment", "Ride Booking", "Subscription Services", "Cashback Offers", "Credit Card Offers", "Others")
- expiryTimestamp: Long (Unix timestamp in milliseconds if expiry is found, else null)
- minimumOrderValue: Double (minimum order to apply, nullable)
- termsAndConditions: String (short summary of terms, nullable)

Text Data: ${text || "None"}
    `.trim();

    try {
      const parts: Array<Record<string, unknown>> = [
        { text: extractionPrompt },
      ];

      if (image) {
        parts.push({
          inlineData: { mimeType: "image/jpeg", data: image },
        });
      }

      const geminiResponse = await callGemini(parts);
      const coupons = parseGeminiCoupons(geminiResponse);

      res.json({ coupons });
    } catch (err) {
      console.error("AI extract error:", err);
      res.status(500).json({ error: "Failed to extract coupons" });
    }
  }
);

/**
 * POST /ai/chat
 * Chat with the AI assistant. Includes user's saved coupons as context.
 * Body: { query: string, image?: string (base64 JPEG) }
 */
router.post(
  "/chat",
  async (req: Request, res: Response): Promise<void> => {
    const { query, image } = req.body as {
      query: string;
      image?: string;
    };

    if (!query) {
      res.status(400).json({ error: "query is required" });
      return;
    }

    try {
      // Fetch user's coupons for context
      const supabase = createSupabaseClient(req.accessToken!);
      const { data: userCoupons } = await supabase
        .from("coupons")
        .select("*")
        .eq("user_id", req.user!.id)
        .order("timestamp_added", { ascending: false });

      const couponsJson = JSON.stringify(userCoupons || []);

      const chatPrompt = `
You are a helpful AI Coupon Assistant.
The user is saying: "${query}"

Here are the user's saved coupons in JSON format. Do NOT re-extract these or include them in the 'extractedCoupons' output unless the user is specifically modifying them or creating a duplicate.
${couponsJson}

Based on the user's request and any provided image:
1. If they ask a question regarding their existing coupons, search their saved coupons and answer concisely.
2. If they are intending to add a new coupon (via text or image), extract the coupon details completely from the prompt or image.

You MUST return exactly a JSON object in this format (no markdown code blocks, just raw JSON):
{
   "reply": "Your conversational response here. If you found a new coupon to add, mention that you're adding it.",
   "extractedCoupons": [
      { 
         "code": "FLY20",
         "brand": "MakeMyTrip",
         "description": "20% off on flights",
         "discountAmount": null,
         "discountPercentage": 20.0,
         "category": "Flights",
         "expiryTimestamp": null,
         "minimumOrderValue": null,
         "termsAndConditions": null
      }
   ]
}
      `.trim();

      const parts: Array<Record<string, unknown>> = [{ text: chatPrompt }];

      if (image) {
        parts.push({
          inlineData: { mimeType: "image/jpeg", data: image },
        });
      }

      const geminiResponse = await callGemini(parts);
      const parsed = parseChatResponse(geminiResponse);

      // Auto-insert any extracted coupons into the database
      if (parsed.extractedCoupons.length > 0) {
        const rows = parsed.extractedCoupons.map((c: Record<string, unknown>) => ({
          user_id: req.user!.id,
          code: c.code,
          brand: c.brand,
          description: c.description,
          discount_amount: c.discountAmount ?? null,
          discount_percentage: c.discountPercentage ?? null,
          category: c.category || "Others",
          expiry_timestamp: c.expiryTimestamp ?? null,
          minimum_order_value: c.minimumOrderValue ?? null,
          terms_and_conditions: c.termsAndConditions ?? null,
          timestamp_added: Date.now(),
        }));

        await supabase.from("coupons").insert(rows);
      }

      res.json(parsed);
    } catch (err) {
      console.error("AI chat error:", err);
      res.status(500).json({ error: "Failed to process chat request" });
    }
  }
);

/**
 * POST /ai/suggest-coupons
 * Provides AI-driven suggestions based on the user's coupon library.
 */
router.post(
  "/suggest-coupons",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const supabase = createSupabaseClient(req.accessToken!);
      const { data: userCoupons } = await supabase
        .from("coupons")
        .select("*")
        .eq("user_id", req.user!.id);

      const couponsJson = JSON.stringify(userCoupons || []);

      const suggestPrompt = `
You are a Coupon Expert.
Based on the user's current list of coupons:
${couponsJson}

Suggest 3 potential types of coupons or specific deals they should look for to maximize savings.
Categorize them as "High Priority", "Medium Priority", or "Low Priority" based on their current gaps (e.g., if they have no Food coupons, suggest looking for Swiggy/Zomato deals).

Return a raw JSON object:
{
  "suggestions": [
    {
      "priority": "High",
      "category": "Food",
      "reason": "You don't have any active food discounts.",
      "tip": "Check Zomatogold or Swiggy HDFC offers."
    }
  ]
}
      `.trim();

      const parts = [{ text: suggestPrompt }];
      const geminiResponse = await callGemini(parts);
      const cleaned = cleanJsonString(geminiResponse);
      const parsed = JSON.parse(cleaned);

      res.json(parsed);
    } catch (err) {
      console.error("AI suggest error:", err);
      res.status(500).json({ error: "Failed to get suggestions" });
    }
  }
);

// ─── Helpers ──────────────────────────────────────────────────

async function callGemini(
  parts: Array<Record<string, unknown>>
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

  const response = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errorText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content: { parts: Array<{ text?: string }> };
    }>;
  };

  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
}

function cleanJsonString(raw: string): string {
  if (raw.startsWith("```json")) {
    return raw.slice(7).replace(/```\s*$/, "").trim();
  }
  if (raw.startsWith("```")) {
    return raw.slice(3).replace(/```\s*$/, "").trim();
  }
  return raw;
}

function parseGeminiCoupons(raw: string): unknown[] {
  try {
    const cleaned = cleanJsonString(raw);
    return JSON.parse(cleaned);
  } catch {
    console.error("Failed to parse Gemini coupons:", raw);
    return [];
  }
}

function parseChatResponse(raw: string): {
  reply: string;
  extractedCoupons: Record<string, unknown>[];
} {
  try {
    const cleaned = cleanJsonString(raw);
    const parsed = JSON.parse(cleaned);
    return {
      reply: parsed.reply || "I couldn't process that.",
      extractedCoupons: parsed.extractedCoupons || [],
    };
  } catch {
    console.error("Failed to parse chat response:", raw);
    return {
      reply: "I'm sorry, I couldn't process that request.",
      extractedCoupons: [],
    };
  }
}

export default router;
