import crypto from "crypto";
import dotenv from "dotenv";
import path from "path";

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const KNOWN_INSECURE_SECRETS = new Set([
  "glowgoodly_secret_jwt_key_123456",
  "glowgoodly_production_jwt_secure_key_2026_!@#$%",
  "your_jwt_secret",
  "changeme",
  "secret",
  "jwt_secret",
]);

let ephemeralDevSecret: string | null = null;

/**
 * Validates that JWT_SECRET is properly configured.
 * In production, missing or known-weak secrets abort startup immediately.
 */
export function validateJwtConfig(): string {
  const isProd = process.env.NODE_ENV === "production";
  const rawSecret = (process.env.JWT_SECRET || "").trim();

  if (isProd) {
    if (!rawSecret || rawSecret.length < 32 || KNOWN_INSECURE_SECRETS.has(rawSecret)) {
      throw new Error(
        "FATAL SECURITY ERROR: A strong JWT_SECRET environment variable (minimum 32 characters, non-default) is required when NODE_ENV=production."
      );
    }
    return rawSecret;
  }

  if (rawSecret && !KNOWN_INSECURE_SECRETS.has(rawSecret)) {
    return rawSecret;
  }

  if (!ephemeralDevSecret) {
    if (rawSecret && KNOWN_INSECURE_SECRETS.has(rawSecret)) {
      console.warn("⚠️  [Security] JWT_SECRET uses a known insecure default; generating ephemeral dev secret for this process.");
    } else {
      console.warn("⚠️  [Security] JWT_SECRET not set in development; using ephemeral per-process secret.");
    }
    ephemeralDevSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralDevSecret;
}

export function getJwtSecret(): string {
  return validateJwtConfig();
}
