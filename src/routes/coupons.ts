import { Router } from "express";
import type { Request, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { createSupabaseClient } from "../lib/supabase";

const router = Router();

// All coupon routes require authentication
router.use(authMiddleware);

/** Shape of a coupon in request body */
interface CouponBody {
  code: string;
  brand: string;
  description: string;
  discount_amount?: number | null;
  discount_percentage?: number | null;
  category?: string;
  expiry_timestamp?: number | null;
  minimum_order_value?: number | null;
  terms_and_conditions?: string | null;
}

/**
 * GET /coupons
 * Lists all coupons for the authenticated user.
 * Query params: ?category=Food&search=pizza
 */
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = createSupabaseClient(req.accessToken!);
    let query = supabase
      .from("coupons")
      .select("*")
      .eq("user_id", req.user!.id)
      .order("timestamp_added", { ascending: false });

    // Optional category filter
    if (req.query.category && typeof req.query.category === "string") {
      query = query.eq("category", req.query.category);
    }

    // Optional text search across code, brand, description
    if (req.query.search && typeof req.query.search === "string") {
      const term = `%${req.query.search}%`;
      query = query.or(
        `code.ilike.${term},brand.ilike.${term},description.ilike.${term}`
      );
    }

    const { data, error } = await query;

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    // Map DB snake_case to camelCase for the Android client
    const coupons = (data || []).map(mapCouponToClient);

    res.json({ coupons });
  } catch (err) {
    console.error("Get coupons error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /coupons/search
 * Dedicated search endpoint as requested.
 * Query params: ?q=pizza
 */
router.get("/search", async (req: Request, res: Response): Promise<void> => {
  const queryText = req.query.q;
  if (!queryText || typeof queryText !== "string") {
    res.status(400).json({ error: "Search query 'q' is required" });
    return;
  }

  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const term = `%${queryText}%`;
    const { data, error } = await supabase
      .from("coupons")
      .select("*")
      .eq("user_id", req.user!.id)
      .or(`code.ilike.${term},brand.ilike.${term},description.ilike.${term}`)
      .order("timestamp_added", { ascending: false });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ coupons: (data || []).map(mapCouponToClient) });
  } catch (err) {
    console.error("Search coupons error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /coupons/:id
 * Returns a single coupon by ID.
 */
router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const { data, error } = await supabase
      .from("coupons")
      .select("*")
      .eq("id", req.params.id)
      .eq("user_id", req.user!.id)
      .single();

    if (error || !data) {
      res.status(404).json({ error: "Coupon not found" });
      return;
    }

    res.json({ coupon: mapCouponToClient(data) });
  } catch (err) {
    console.error("Get coupon error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /coupons
 * Creates a new coupon for the authenticated user.
 * Body: CouponBody
 */
router.post("/", async (req: Request, res: Response): Promise<void> => {
  const body: CouponBody = req.body;

  if (!body.code || !body.brand || !body.description) {
    res
      .status(400)
      .json({ error: "code, brand, and description are required" });
    return;
  }

  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const { data, error } = await supabase
      .from("coupons")
      .insert({
        user_id: req.user!.id,
        code: body.code,
        brand: body.brand,
        description: body.description,
        discount_amount: body.discount_amount ?? null,
        discount_percentage: body.discount_percentage ?? null,
        category: body.category || "Others",
        expiry_timestamp: body.expiry_timestamp ?? null,
        minimum_order_value: body.minimum_order_value ?? null,
        terms_and_conditions: body.terms_and_conditions ?? null,
        timestamp_added: Date.now(),
      })
      .select()
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ coupon: mapCouponToClient(data) });
  } catch (err) {
    console.error("Create coupon error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /coupons/bulk
 * Creates multiple coupons at once (used after AI extraction).
 * Body: { coupons: CouponBody[] }
 */
router.post("/bulk", async (req: Request, res: Response): Promise<void> => {
  const { coupons } = req.body as { coupons: CouponBody[] };

  if (!Array.isArray(coupons) || coupons.length === 0) {
    res.status(400).json({ error: "coupons array is required" });
    return;
  }

  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const rows = coupons.map((c) => ({
      user_id: req.user!.id,
      code: c.code,
      brand: c.brand,
      description: c.description,
      discount_amount: c.discount_amount ?? null,
      discount_percentage: c.discount_percentage ?? null,
      category: c.category || "Others",
      expiry_timestamp: c.expiry_timestamp ?? null,
      minimum_order_value: c.minimum_order_value ?? null,
      terms_and_conditions: c.terms_and_conditions ?? null,
      timestamp_added: Date.now(),
    }));

    const { data, error } = await supabase
      .from("coupons")
      .insert(rows)
      .select();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ coupons: (data || []).map(mapCouponToClient) });
  } catch (err) {
    console.error("Bulk create coupons error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * PUT /coupons/:id
 * Updates an existing coupon (Full/Partial).
 */
router.put("/:id", async (req: Request, res: Response): Promise<void> => {
  await updateCouponHandler(req, res);
});

/**
 * PATCH /coupons/:id
 * Updates an existing coupon (Partial).
 */
router.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  await updateCouponHandler(req, res);
});

/**
 * Shared handler for PUT and PATCH updates.
 */
async function updateCouponHandler(req: Request, res: Response): Promise<void> {
  const body: Partial<CouponBody> = req.body;

  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const updates: Record<string, unknown> = {};

    if (body.code !== undefined) updates.code = body.code;
    if (body.brand !== undefined) updates.brand = body.brand;
    if (body.description !== undefined) updates.description = body.description;
    if (body.discount_amount !== undefined)
      updates.discount_amount = body.discount_amount;
    if (body.discount_percentage !== undefined)
      updates.discount_percentage = body.discount_percentage;
    if (body.category !== undefined) updates.category = body.category;
    if (body.expiry_timestamp !== undefined)
      updates.expiry_timestamp = body.expiry_timestamp;
    if (body.minimum_order_value !== undefined)
      updates.minimum_order_value = body.minimum_order_value;
    if (body.terms_and_conditions !== undefined)
      updates.terms_and_conditions = body.terms_and_conditions;

    const { data, error } = await supabase
      .from("coupons")
      .update(updates)
      .eq("id", req.params.id)
      .eq("user_id", req.user!.id)
      .select()
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    if (!data) {
      res.status(404).json({ error: "Coupon not found" });
      return;
    }

    res.json({ coupon: mapCouponToClient(data) });
  } catch (err) {
    console.error("Update coupon error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * DELETE /coupons/:id
 * Deletes a coupon.
 */
router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const supabase = createSupabaseClient(req.accessToken!);
    const { error } = await supabase
      .from("coupons")
      .delete()
      .eq("id", req.params.id)
      .eq("user_id", req.user!.id);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ message: "Coupon deleted successfully" });
  } catch (err) {
    console.error("Delete coupon error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * Map database snake_case columns to camelCase for the Android client.
 */
function mapCouponToClient(row: Record<string, unknown>) {
  return {
    id: row.id,
    code: row.code,
    brand: row.brand,
    description: row.description,
    discountAmount: row.discount_amount,
    discountPercentage: row.discount_percentage,
    category: row.category,
    expiryTimestamp: row.expiry_timestamp,
    minimumOrderValue: row.minimum_order_value,
    termsAndConditions: row.terms_and_conditions,
    timestampAdded: row.timestamp_added,
  };
}

export default router;
