import { Router } from "express";
import type { Request, Response } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { authMiddleware } from "../middleware/auth";

const router = Router();

/**
 * POST /auth/signup
 * Body: { email, password, name }
 */
router.post("/signup", async (req: Request, res: Response): Promise<void> => {
  const { email: rawEmail, password, name } = req.body;
  const email = typeof rawEmail === "string" ? rawEmail.trim() : rawEmail;

  console.log(`Signup attempt for: "${email}"`);

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required" });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name || "User" },
      },
    });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({
      message: "User created successfully",
      user: {
        id: data.user?.id,
        email: data.user?.email,
        name: data.user?.user_metadata?.full_name,
      },
      session: data.session
        ? {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
          }
        : null,
    });
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /auth/login
 * Body: { email, password }
 */
router.post("/login", async (req: Request, res: Response): Promise<void> => {
  const { email: rawEmail, password } = req.body;
  const email = typeof rawEmail === "string" ? rawEmail.trim() : rawEmail;

  if (!email || !password) {
    res.status(400).json({ error: "Email and password are required" });
    return;
  }

  try {
    const { data, error } =
      await supabaseAdmin.auth.signInWithPassword({
        email,
        password,
      });

    if (error) {
      res.status(401).json({ error: error.message });
      return;
    }

    res.json({
      user: {
        id: data.user.id,
        email: data.user.email,
        name: data.user.user_metadata?.full_name || "User",
      },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /auth/refresh
 * Body: { refresh_token }
 */
router.post("/refresh", async (req: Request, res: Response): Promise<void> => {
  const { refresh_token } = req.body;

  if (!refresh_token) {
    res.status(400).json({ error: "Refresh token is required" });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.refreshSession({
      refresh_token,
    });

    if (error) {
      res.status(401).json({ error: error.message });
      return;
    }

    res.json({
      session: {
        access_token: data.session!.access_token,
        refresh_token: data.session!.refresh_token,
        expires_in: data.session!.expires_in,
      },
    });
  } catch (err) {
    console.error("Refresh error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /auth/logout
 * Requires: Authorization header
 */
router.post(
  "/logout",
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Supabase admin sign out the user by ID
      await supabaseAdmin.auth.admin.signOut(req.accessToken!);
      res.json({ message: "Logged out successfully" });
    } catch (err) {
      console.error("Logout error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

/**
 * GET /auth/me
 * Returns the current user's profile.
 * Requires: Authorization header
 */
router.get(
  "/me",
  authMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { data: profile, error } = await supabaseAdmin
        .from("profiles")
        .select("*")
        .eq("id", req.user!.id)
        .single();

      if (error || !profile) {
        res.status(404).json({ error: "Profile not found" });
        return;
      }

      res.json({
        user: {
          id: profile.id,
          email: profile.email,
          name: profile.full_name || "User",
          avatarUrl: profile.avatar_url,
          updated_at: profile.updated_at,
        },
      });
    } catch (err) {
      console.error("Get user error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

export default router;
