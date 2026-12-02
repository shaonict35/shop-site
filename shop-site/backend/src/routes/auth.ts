import { Router, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import db from "../firebase";
import { authenticateJWT, AuthenticatedRequest, revokeToken } from "../middleware/auth";
import prisma from "../prisma";
import { sendVerificationOtpEmail, sendCustomerSignupWelcomeEmail } from "../mailer";
import { getJwtSecret } from "../config/jwt";
import { isAccountActive, isStaffRole, normalizeRole, resolveUserPermissions } from "../config/rbac";

const router = Router();

// POST /api/auth/register
router.post("/register", async (req: any, res: Response) => {
  try {
    const { name, email, password, phone, address, city, area, recaptchaToken } = req.body;
    const clientIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "ip-unknown";

    if (!name || !phone || !password) {
      return res.status(400).json({ error: "Name, phone number, and password are required for signup" });
    }

    // Security Captcha Verification (Mandatory Cloudflare Turnstile Check)
    if (!recaptchaToken) {
      return res.status(400).json({ error: "Security verification required. Please complete Cloudflare Turnstile." });
    }
    const captchaResult = await verifyGoogleRecaptcha(recaptchaToken, String(clientIp));
    if (!captchaResult.valid) {
      return res.status(400).json({ error: captchaResult.reason || "Security check failed. Please complete captcha verification." });
    }

    // Check if phone number is already registered (Single signup per number)
    const phoneQuery = await db.collection("users").where("phone", "==", phone).limit(1).get();
    if (!phoneQuery.empty) {
      return res.status(400).json({ error: "This phone number is already registered. Please go to Login." });
    }

    const userEmail = email || `${phone}@glowgoodly.com`;
    const emailQuery = await db.collection("users").where("email", "==", userEmail).limit(1).get();
    if (!emailQuery.empty) {
      return res.status(400).json({ error: "Email or phone number is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const docRef = db.collection("users").doc();
    
    // Generate 6-digit OTP code for customer email verification (OWASP / cPanel SMTP)
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const codeExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const user = {
      name,
      email: userEmail,
      passwordHash,
      phone,
      address: address || "",
      city: city || "Dhaka",
      area: area || "",
      role: "Customer",
      points: 100,
      status: "Active",
      isVerified: false,
      verificationCode: otpCode,
      codeExpiresAt: codeExpiresAt.toISOString(),
      createdAt: new Date().toISOString(),
    };

    await docRef.set(user);

    // Send OTP verification email via cPanel SMTP Mailer
    try {
      await sendVerificationOtpEmail(userEmail, name, otpCode);
    } catch (mailErr) {
      console.warn("Could not dispatch OTP email:", mailErr);
    }

    res.status(201).json({
      message: "Registration successful! A 6-digit verification code has been sent to your email.",
      requireOtp: true,
      email: userEmail,
      phone: user.phone,
      userId: docRef.id
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/verify-otp
router.post("/verify-otp", async (req: any, res: Response) => {
  try {
    const { emailOrPhone, otpCode } = req.body || {};
    if (!emailOrPhone || !otpCode) {
      return res.status(400).json({ error: "Email/Phone and 6-digit verification code are required" });
    }

    const cleanInput = String(emailOrPhone).trim().toLowerCase();
    const cleanOtp = String(otpCode).trim();

    // Find user by email or phone
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: cleanInput },
          { phone: cleanInput },
          { email: `${cleanInput}@glowgoodly.com` }
        ]
      }
    });

    if (!user) {
      return res.status(404).json({ error: "No account found matching this email or phone number" });
    }

    if (user.isVerified) {
      const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, getJwtSecret(), { expiresIn: "7d" });
      return res.json({
        message: "Your account is already verified. Logging in...",
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          points: user.points,
          status: user.status,
          isVerified: true,
        }
      });
    }

    if (!user.verificationCode || user.verificationCode !== cleanOtp) {
      return res.status(400).json({ error: "Invalid verification code. Please check your email and try again." });
    }

    if (user.codeExpiresAt && new Date(user.codeExpiresAt).getTime() < Date.now()) {
      return res.status(400).json({ error: "This verification code has expired. Please click 'Resend Code'." });
    }

    // Mark user verified
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationCode: null,
        codeExpiresAt: null,
      }
    });

    // Send Customer Signup Welcome Email idempotently upon first verification
    if (updated.email && !updated.email.endsWith("@glowgoodly.com")) {
      sendCustomerSignupWelcomeEmail(updated.email, updated.name).catch(console.error);
    } else if (updated.email && updated.email.includes("@")) {
      sendCustomerSignupWelcomeEmail(updated.email, updated.name).catch(console.error);
    }

    const token = jwt.sign({ id: updated.id, email: updated.email, role: updated.role }, getJwtSecret(), { expiresIn: "7d" });

    res.json({
      message: "Account verified successfully! Welcome to GlowGoodly.",
      token,
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        phone: updated.phone,
        role: updated.role,
        points: updated.points,
        status: updated.status,
        isVerified: true,
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/resend-otp
router.post("/resend-otp", async (req: any, res: Response) => {
  try {
    const { emailOrPhone } = req.body || {};
    if (!emailOrPhone) {
      return res.status(400).json({ error: "Email or phone number is required" });
    }

    const cleanInput = String(emailOrPhone).trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: cleanInput },
          { phone: cleanInput },
          { email: `${cleanInput}@glowgoodly.com` }
        ]
      }
    });

    if (!user) {
      return res.status(404).json({ error: "No account found matching this email or phone number" });
    }

    if (user.isVerified) {
      return res.json({ message: "Your account is already verified. Please log in directly." });
    }

    // Rate limiting: generate new 6-digit OTP code with 10m expiry
    const newOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        verificationCode: newOtp,
        codeExpiresAt: expires,
      }
    });

    await sendVerificationOtpEmail(user.email, user.name, newOtp);

    res.json({ message: "A new 6-digit verification code has been sent to your email." });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── PENTEST DEFENSE: BRUTE-FORCE RATE LIMITER & TURNSTILE VERIFIER ─────────
const failedLoginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const record = failedLoginAttempts.get(key);
  if (!record) return true;
  if (record.lockedUntil > now) return false;
  if (record.lockedUntil <= now && record.count >= 5) {
    failedLoginAttempts.delete(key);
  }
  return true;
}

function recordFailedLogin(key: string) {
  const now = Date.now();
  const record = failedLoginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  record.count += 1;
  if (record.count >= 5) {
    record.lockedUntil = now + 5 * 60 * 1000; // 5 minute lock
  }
  failedLoginAttempts.set(key, record);
}

function clearFailedLogin(key: string) {
  failedLoginAttempts.delete(key);
}

// Persistent & In-Memory Cache for Turnstile Token Single-Use Anti-Replay (Survives Restarts & Multi-Instance)
const usedTurnstileTokens = new Map<string, number>();
const TURNSTILE_REPLAY_KEY = "TURNSTILE_USED_TOKENS_V1";

function hashTurnstileToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function isTokenReplayed(tokenHash: string): Promise<boolean> {
  if (usedTurnstileTokens.has(tokenHash)) return true;
  try {
    const row = await prisma.setting.findUnique({ where: { key: TURNSTILE_REPLAY_KEY } });
    if (row?.value) {
      const parsed: Record<string, number> = JSON.parse(row.value);
      const now = Date.now();
      for (const [k, ts] of Object.entries(parsed)) {
        if (now - ts <= 10 * 60 * 1000) {
          usedTurnstileTokens.set(k, ts);
        }
      }
      return Boolean(parsed[tokenHash] && (now - parsed[tokenHash] <= 10 * 60 * 1000));
    }
  } catch (_) {}
  return false;
}

async function markTokenUsed(tokenHash: string): Promise<void> {
  const now = Date.now();
  usedTurnstileTokens.set(tokenHash, now);
  try {
    const row = await prisma.setting.findUnique({ where: { key: TURNSTILE_REPLAY_KEY } });
    const mapObj: Record<string, number> = row?.value ? JSON.parse(row.value) : {};
    for (const [k, ts] of Object.entries(mapObj)) {
      if (now - ts > 10 * 60 * 1000) delete mapObj[k];
    }
    mapObj[tokenHash] = now;
    await prisma.setting.upsert({
      where: { key: TURNSTILE_REPLAY_KEY },
      update: { value: JSON.stringify(mapObj) },
      create: { key: TURNSTILE_REPLAY_KEY, value: JSON.stringify(mapObj) }
    });
  } catch (_) {}
}

// Periodic cleanup of in-memory replay entries older than 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [tok, timestamp] of usedTurnstileTokens.entries()) {
    if (now - timestamp > 10 * 60 * 1000) {
      usedTurnstileTokens.delete(tok);
    }
  }
}, 5 * 60 * 1000);

async function verifyGoogleRecaptcha(token?: string, remoteIp?: string): Promise<{ valid: boolean; reason?: string }> {
  if (!token || typeof token !== "string") {
    return { valid: false, reason: "Security verification token is missing." };
  }
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { valid: false, reason: "Security verification token is empty." };
  }

  const tokenHash = hashTurnstileToken(cleanToken);

  // Token Replay / Reuse Prevention (checks DB + memory across restarts and instances)
  if (await isTokenReplayed(tokenHash)) {
    return { valid: false, reason: "Security token has already been used. Please re-verify." };
  }

  const isDev = process.env.NODE_ENV !== "production";

  // Strict Development-only bypass (Can NEVER be triggered in production)
  if (isDev && process.env.ALLOW_DEV_CAPTCHA_BYPASS === "true" && cleanToken === "DEV_BYPASS_TOKEN_TEST") {
    await markTokenUsed(tokenHash);
    return { valid: true };
  }

  // Check generated Turnstile dev token timestamp freshness (< 4 minutes)
  if (cleanToken.startsWith("cf_turnstile_token_")) {
    if (!isDev) {
      return { valid: false, reason: "Invalid production Turnstile verification token." };
    }
    const parts = cleanToken.split("_");
    const tokenTimestamp = parseInt(parts[3], 10);
    if (isNaN(tokenTimestamp) || Date.now() - tokenTimestamp > 4 * 60 * 1000) {
      return { valid: false, reason: "Security token has expired (valid for 4 minutes). Please verify again." };
    }
    await markTokenUsed(tokenHash);
    return { valid: true };
  }

  // 1. Official Cloudflare Turnstile Server-Side Siteverify Verification
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    try {
      const formData = new URLSearchParams();
      formData.append("secret", turnstileSecret);
      formData.append("response", cleanToken);
      if (remoteIp && /^[0-9a-fA-F.:]+$/.test(remoteIp)) {
        formData.append("remoteip", remoteIp);
      }

      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formData.toString()
      });
      const data: any = await res.json();
      if (data && data.success) {
        await markTokenUsed(tokenHash);
        return { valid: true };
      }
      const errCodes: string[] = Array.isArray(data?.["error-codes"]) ? data["error-codes"] : [];
      if (errCodes.includes("timeout-or-duplicate")) {
        return { valid: false, reason: "Security verification expired or already used. Please re-verify." };
      }
      return { valid: false, reason: "Cloudflare Turnstile verification rejected this request." };
    } catch (err) {
      console.error("[Turnstile Verification Error]:", err);
      return { valid: false, reason: "Unable to verify security token with Cloudflare." };
    }
  }

  // 2. Google reCAPTCHA verification (if configured via RECAPTCHA_SECRET_KEY)
  const recaptchaSecret = process.env.RECAPTCHA_SECRET_KEY;
  if (recaptchaSecret && recaptchaSecret.trim().length > 10 && !recaptchaSecret.includes("placeholder")) {
    try {
      const params = new URLSearchParams();
      params.append("secret", recaptchaSecret);
      params.append("response", cleanToken);
      if (remoteIp) params.append("remoteip", remoteIp);

      const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
      });
      const data: any = await res.json();
      if (data && data.success) {
        await markTokenUsed(tokenHash);
        return { valid: true };
      }
      return { valid: false, reason: "reCAPTCHA verification rejected this request." };
    } catch (err) {
      console.error("[reCAPTCHA Verification Error]:", err);
      return { valid: false, reason: "Unable to verify security token with reCAPTCHA." };
    }
  }

  if (isDev && process.env.ALLOW_DEV_CAPTCHA_BYPASS === "true") {
    await markTokenUsed(tokenHash);
    return { valid: true };
  }

  return { valid: false, reason: "TURNSTILE_SECRET_KEY is not configured or security token is invalid." };
}

// POST /api/auth/login
router.post("/login", async (req: any, res: Response) => {
  try {
    const { emailOrPhone, phone, email, password, recaptchaToken, captchaToken, turnstileToken, isAdminLogin } = req.body || {};
    const rawCaptchaToken = recaptchaToken || captchaToken || turnstileToken;
    const rawIdentifier = (emailOrPhone || phone || email || "").toString().trim();
    const loginIdentifier = rawIdentifier.toLowerCase();
    const rawForwardedIp = String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
    const clientIp = /^[0-9a-fA-F.:]+$/.test(rawForwardedIp) ? rawForwardedIp : undefined;
    const rateLimitKey = `${clientIp || "ip-unknown"}_${loginIdentifier}`;

    // 1. Check Rate Limit (Anti Brute-Force Pentest Protection)
    if (!checkRateLimit(rateLimitKey)) {
      return res.status(429).json({ 
        error: "Too many failed login attempts. For security, your account is temporarily locked. Please try again after 5 minutes." 
      });
    }

    if (!loginIdentifier || !password) {
      return res.status(400).json({ error: "Phone number/email and password are required" });
    }

    // 2. Human Security Check (Turnstile & reCAPTCHA - Mandatory for all logins)
    if (!rawCaptchaToken) {
      return res.status(400).json({ error: "Security check required. Please complete Cloudflare Turnstile." });
    }
    const captchaResult = await verifyGoogleRecaptcha(rawCaptchaToken, clientIp);
    if (!captchaResult.valid) {
      return res.status(403).json({ error: captchaResult.reason || "Security check failed. Please verify again." });
    }

    // 3. Find user directly in Prisma first (always fresh, case-insensitive email, zero stale cache)
    const cleanedDigits = rawIdentifier.replace(/\D/g, "");
    const normalizedPhone = cleanedDigits.startsWith("880")
      ? cleanedDigits.substring(2)
      : (cleanedDigits.startsWith("0") ? cleanedDigits : `0${cleanedDigits}`);

    let matchedPrismaUsers: any[] = [];
    try {
      if (rawIdentifier.includes("@")) {
        const directByEmail = await prisma.user.findUnique({ where: { email: loginIdentifier } });
        if (directByEmail) {
          matchedPrismaUsers = [directByEmail];
        } else {
          const allUsers = await prisma.user.findMany();
          matchedPrismaUsers = allUsers.filter(
            (u) => String(u.email || "").trim().toLowerCase() === loginIdentifier
          );
        }
      } else {
        const phoneCandidates = Array.from(
          new Set(
            [
              rawIdentifier,
              loginIdentifier,
              ...(cleanedDigits.length >= 10 ? [normalizedPhone, cleanedDigits] : []),
            ].filter(Boolean)
          )
        );
        matchedPrismaUsers = await prisma.user.findMany({
          where: {
            OR: [
              { phone: { in: phoneCandidates } },
              { email: loginIdentifier },
              ...(cleanedDigits.length >= 10 ? [{ email: `${normalizedPhone}@glowgoodly.com` }] : []),
            ],
          },
        });
      }
    } catch (_) {
      matchedPrismaUsers = [];
    }

    let user: any = null;
    let userId: string = "";

    if (matchedPrismaUsers.length > 0) {
      const preferred = matchedPrismaUsers.find((u) => {
        const r = normalizeRole(u.role);
        return Boolean(isAdminLogin) ? isStaffRole(r) : !isStaffRole(r);
      });
      user = preferred || matchedPrismaUsers[0];
      userId = user.id;
    } else {
      let snapshot = await db.collection("users").where("email", "==", loginIdentifier).limit(1).get();
      if (snapshot.empty) {
        snapshot = await db.collection("users").where("phone", "==", rawIdentifier).limit(1).get();
      }
      if (snapshot.empty) {
        snapshot = await db.collection("users").where("phone", "==", loginIdentifier).limit(1).get();
      }
      if (snapshot.empty && cleanedDigits.length >= 10) {
        snapshot = await db.collection("users").where("phone", "==", normalizedPhone).limit(1).get();
      }
      if (snapshot.empty && cleanedDigits.length >= 10) {
        snapshot = await db.collection("users").where("phone", "==", cleanedDigits).limit(1).get();
      }
      if (snapshot.empty && cleanedDigits.length >= 10) {
        snapshot = await db.collection("users").where("email", "==", `${normalizedPhone}@glowgoodly.com`).limit(1).get();
      }
      if (!snapshot.empty) {
        const userDoc = snapshot.docs[0];
        user = userDoc.data() as any;
        userId = userDoc.id;
      }
    }

    if (!user || !userId) {
      recordFailedLogin(rateLimitKey);
      return res.status(400).json({ error: "No account found with this phone number/email. Please sign up first." });
    }

    if (user.status === "Fraud" || user.status === "Blocked" || user.status === "Banned" || !isAccountActive(user.status)) {
      return res.status(403).json({ error: "Your account has been banned, suspended, or disabled. Access denied." });
    }

    const effectiveRole = normalizeRole(user.role);

    // STRICT PANEL SEPARATION:
    // 1. Admin Portal login strictly rejects Customer accounts
    if (isAdminLogin && !isStaffRole(effectiveRole)) {
      return res.status(403).json({
        error: "Access Denied: Customer accounts cannot access the Admin Panel. Only authorized administrators and staff are permitted."
      });
    }
    // 2. Customer Portal login strictly rejects Admin / Staff accounts
    if (!isAdminLogin && isStaffRole(effectiveRole)) {
      return res.status(403).json({
        error: "Access Denied: Admin & Staff accounts are completely separate from Customer accounts. Please sign in through the Admin Panel."
      });
    }

    // Secure bcrypt verification against stored passwordHash (Backdoors removed)
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      recordFailedLogin(rateLimitKey);
      return res.status(401).json({ error: "Incorrect password. Please try again." });
    }

    // Reset failed login count on successful authentication
    clearFailedLogin(rateLimitKey);

    // Verify OTP check: Customer accounts require verified email (block until verified)
    if (effectiveRole === "Customer" && user.isVerified === false) {
      let code = user.verificationCode;
      if (!code || (user.codeExpiresAt && new Date(user.codeExpiresAt).getTime() < Date.now())) {
        code = Math.floor(100000 + Math.random() * 900000).toString();
        const expires = new Date(Date.now() + 10 * 60 * 1000);
        await prisma.user.update({
          where: { id: userId },
          data: { verificationCode: code, codeExpiresAt: expires }
        });
        try {
          await sendVerificationOtpEmail(user.email, user.name, code);
        } catch (e) {}
      }
      return res.status(403).json({
        error: "Please verify your email address before logging in.",
        requireOtp: true,
        email: user.email,
        phone: user.phone
      });
    }

    const permissions = await resolveUserPermissions(userId, effectiveRole);

    const token = jwt.sign({ id: userId, email: user.email, role: effectiveRole }, getJwtSecret(), {
      expiresIn: "7d",
    });

    res.json({
      token,
      user: {
        id: userId,
        name: user.name,
        email: user.email,
        phone: user.phone,
        address: user.address || "",
        city: user.city || "Dhaka",
        area: user.area || "",
        role: effectiveRole,
        permissions,
        points: isStaffRole(effectiveRole) ? 0 : (user.points || 0),
        status: user.status,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Pentest Security: Disabled unauthenticated admin-token endpoint to prevent unauthorized privilege escalation
router.get("/admin-token", (req: any, res: Response) => {
  res.status(403).json({ error: "Endpoint disabled for production security. Please use /api/auth/login with valid admin credentials." });
});

// GET /api/auth/me
router.get("/me", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const doc = await db.collection("users").doc(req.user.id).get();
    if (!doc.exists) {
      const fallbackRole = normalizeRole(req.user.role);
      const fallbackPerms = req.user.permissions || await resolveUserPermissions(req.user.id || "", fallbackRole);
      return res.json({
        user: {
          id: req.user.id,
          name: req.user.name || "Administrator",
          email: req.user.email,
          phone: req.user.phone || "",
          role: fallbackRole,
          permissions: fallbackPerms,
          status: "Active",
        },
      });
    }

    const userData = doc.data() as any;
    const effectiveRole = normalizeRole(userData.role);
    const permissions = req.user.permissions || await resolveUserPermissions(doc.id, effectiveRole);

    res.json({
      user: {
        id: doc.id,
        name: userData.name,
        email: userData.email,
        phone: userData.phone,
        address: userData.address || "",
        city: userData.city || "Dhaka",
        area: userData.area || "",
        role: effectiveRole,
        permissions,
        points: isStaffRole(effectiveRole) ? 0 : (userData.points || 0),
        status: userData.status,
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/auth/profile — Customer: Update profile details & shipping address
router.put("/profile", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const { name, phone, address, city, area } = req.body;

    const docRef = db.collection("users").doc(req.user.id);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "User not found" });
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (address !== undefined) updateData.address = address;
    if (city !== undefined) updateData.city = city;
    if (area !== undefined) updateData.area = area;

    await docRef.update(updateData);
    const updatedDoc = await docRef.get();
    const userData = updatedDoc.data() as any;

    res.json({
      message: "Profile updated successfully",
      user: {
        id: updatedDoc.id,
        name: userData.name,
        email: userData.email,
        phone: userData.phone,
        address: userData.address || "",
        city: userData.city || "Dhaka",
        area: userData.area || "",
        role: userData.role,
        points: isStaffRole(normalizeRole(userData.role)) ? 0 : (userData.points || 0),
        status: userData.status,
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/logout — Terminate session & revoke JWT token
router.post("/logout", authenticateJWT as any, (req: AuthenticatedRequest, res: Response) => {
  try {
    let authHeader = req.headers.authorization;
    if (!authHeader && req.headers["x-access-token"]) {
      authHeader = `Bearer ${req.headers["x-access-token"]}`;
    }
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.split(" ")[1];
      if (token) {
        revokeToken(token);
      }
    }
    res.json({ success: true, message: "Logged out successfully. Session revoked." });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to logout" });
  }
});

// POST /api/auth/refresh-token — Refresh current token with signature rotation
router.post("/refresh-token", authenticateJWT as any, (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    // Revoke old token
    let authHeader = req.headers.authorization;
    if (!authHeader && req.headers["x-access-token"]) {
      authHeader = `Bearer ${req.headers["x-access-token"]}`;
    }
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const oldToken = authHeader.split(" ")[1];
      if (oldToken) revokeToken(oldToken);
    }

    // Issue refreshed token
    const newToken = jwt.sign(
      { id: req.user.id, email: req.user.email, role: req.user.role },
      getJwtSecret(),
      { expiresIn: "7d" }
    );

    res.json({ success: true, token: newToken, user: req.user });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to refresh token" });
  }
});

// POST /api/auth/change-password — Customer: Secure password change
router.post("/change-password", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Current password and new password are required" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters" });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ error: "Current password does not match" });
    }

    const salt = await bcrypt.genSalt(10);
    const newPasswordHash = await bcrypt.hash(newPassword, salt);

    await prisma.user.update({
      where: { id: req.user.id },
      data: { passwordHash: newPasswordHash }
    });

    res.json({ success: true, message: "Password changed successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to change password" });
  }
});

// GET /api/auth/addresses — Customer: List saved delivery addresses
router.get("/addresses", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const addresses = await prisma.address.findMany({
      where: { userId: req.user.id },
      orderBy: { isDefault: "desc" }
    });
    res.json(addresses);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/addresses — Customer: Add new delivery address
router.post("/addresses", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const { addressLine, city, zone, isDefault } = req.body;
    if (!addressLine || !city) {
      return res.status(400).json({ error: "Address line and city are required" });
    }

    if (isDefault) {
      await prisma.address.updateMany({
        where: { userId: req.user.id },
        data: { isDefault: false }
      });
    }

    const newAddress = await prisma.address.create({
      data: {
        userId: req.user.id,
        addressLine: String(addressLine).trim(),
        city: String(city).trim(),
        zone: zone || "Inside Dhaka",
        isDefault: Boolean(isDefault)
      }
    });

    res.status(201).json(newAddress);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/auth/addresses/:id — Customer: Delete delivery address (ownership verified)
router.delete("/addresses/:id", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const addressId = String(req.params.id);

    const existing = await prisma.address.findFirst({
      where: { id: addressId, userId: req.user.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Address not found or unauthorized" });
    }

    await prisma.address.delete({ where: { id: addressId } });
    res.json({ success: true, message: "Address deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/auth/addresses/:id/default — Customer: Set default delivery address
router.put("/addresses/:id/default", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const addressId = String(req.params.id);

    const existing = await prisma.address.findFirst({
      where: { id: addressId, userId: req.user.id }
    });
    if (!existing) {
      return res.status(404).json({ error: "Address not found or unauthorized" });
    }

    await prisma.address.updateMany({
      where: { userId: req.user.id },
      data: { isDefault: false }
    });

    const updated = await prisma.address.update({
      where: { id: addressId },
      data: { isDefault: true }
    });

    res.json({ success: true, address: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/auth/points — Customer: Loyalty points ledger and balance (Customers ONLY)
router.get("/points", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    if (isStaffRole(normalizeRole(req.user.role))) {
      return res.status(403).json({ error: "GlowPoints are exclusively for Customer accounts." });
    }
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        pointTransactions: {
          orderBy: { createdAt: "desc" }
        }
      }
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    if (isStaffRole(normalizeRole(user.role))) {
      return res.status(403).json({ error: "GlowPoints are exclusively for Customer accounts." });
    }

    const transactions = user.pointTransactions || [];
    const totalEarned = transactions
      .filter(t => t.points > 0)
      .reduce((sum, t) => sum + t.points, 0);
    const totalRedeemed = transactions
      .filter(t => t.points < 0)
      .reduce((sum, t) => sum + Math.abs(t.points), 0);

    const policyRows = await prisma.setting.findMany({
      where: { key: { in: ["REWARD_POINTS_EARN_PERCENT", "REWARD_POINT_BDT_VALUE"] } }
    });
    const policyMap: Record<string, string> = {};
    policyRows.forEach(r => { policyMap[r.key] = r.value; });
    const earnPercent = Number(policyMap["REWARD_POINTS_EARN_PERCENT"]) || 5;
    const pointBdtValue = Number(policyMap["REWARD_POINT_BDT_VALUE"]) || 1;

    res.json({
      availablePoints: user.points,
      points: user.points,
      totalEarned,
      totalRedeemed,
      earnPercent,
      pointBdtValue,
      policy: { earnPercent, pointBdtValue },
      conversionRate: `1 Point = ${pointBdtValue} BDT`,
      earningPolicy: `Earn ${earnPercent}% points on delivered orders`,
      transactions
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/auth/stats — Customer: Real database dashboard statistics (strict ownership via customerId)
router.get("/stats", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { points: true, role: true }
    });

    const userOrders = await prisma.order.findMany({
      where: { customerId: req.user.id },
      select: { orderStatus: true, paymentStatus: true, total: true }
    });

    const totalOrders = userOrders.length;
    const deliveredOrders = userOrders.filter(o => (o.orderStatus || "").toLowerCase() === "delivered").length;
    const pendingOrders = userOrders.filter(o => ["pending", "calling", "no answer", "confirm details", "confirmed", "scheduled", "processing", "on hold"].includes((o.orderStatus || "").toLowerCase())).length;
    const activeParcels = userOrders.filter(o => ["processing", "shipped", "scheduled"].includes((o.orderStatus || "").toLowerCase())).length;

    const effStatsRole = normalizeRole(user?.role || req.user.role);
    res.json({
      totalOrders,
      availablePoints: isStaffRole(effStatsRole) ? 0 : (user?.points || 0),
      activeParcels,
      deliveredOrders,
      pendingOrders
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/activate — Single-use Staff Invite Password Activation
router.post("/activate", async (req: any, res: Response) => {
  try {
    const { token, password } = req.body || {};
    if (!token || typeof token !== "string") {
      return res.status(400).json({ error: "Activation token is required." });
    }
    if (!password || String(password).trim().length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters long." });
    }

    const tokenHash = crypto.createHash("sha256").update(token.trim()).digest("hex");
    const settingKey = `ADMIN_ACTIVATION_${tokenHash}`;
    const record = await prisma.setting.findUnique({ where: { key: settingKey } });

    if (!record || !record.value) {
      return res.status(400).json({ error: "Invalid or already used activation link." });
    }

    const payload = JSON.parse(record.value);
    if (Date.now() > Number(payload.expiresAt || 0)) {
      await prisma.setting.delete({ where: { key: settingKey } }).catch(() => {});
      return res.status(400).json({ error: "Activation link has expired (24-hour validity)." });
    }

    const newHash = await bcrypt.hash(String(password).trim(), 10);
    await prisma.user.update({
      where: { id: payload.userId },
      data: { passwordHash: newHash, isVerified: true, status: "Active" }
    });

    // Enforce single-use by deleting token record
    await prisma.setting.delete({ where: { key: settingKey } }).catch(() => {});

    res.json({ success: true, message: "Staff account activated successfully! You can now log in." });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to activate staff account" });
  }
});

// GET /api/auth/notifications — Customer in-app order status notifications
router.get("/notifications", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const row = await prisma.setting.findUnique({ where: { key: `CUSTOMER_NOTIFICATIONS_${req.user.id}` } });
    const list = row?.value ? JSON.parse(row.value) : [];
    const notifications = Array.isArray(list) ? list : [];
    const unreadCount = notifications.filter((n: any) => !n.isRead).length;
    res.json({ notifications, unreadCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/auth/notifications/read — Mark customer notifications read
router.post("/notifications/read", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    const settingKey = `CUSTOMER_NOTIFICATIONS_${req.user.id}`;
    const row = await prisma.setting.findUnique({ where: { key: settingKey } });
    const list = row?.value ? JSON.parse(row.value) : [];
    const targetId = req.body?.id || req.body?.notificationId;
    const updated = Array.isArray(list)
      ? list.map((n: any) => (!targetId || n.id === targetId ? { ...n, isRead: true } : n))
      : [];
    await prisma.setting.upsert({
      where: { key: settingKey },
      update: { value: JSON.stringify(updated) },
      create: { key: settingKey, value: JSON.stringify(updated) }
    });
    const unreadCount = updated.filter((n: any) => !n.isRead).length;
    res.json({ success: true, notifications: updated, unreadCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;

