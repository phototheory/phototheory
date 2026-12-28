import "server-only";

import { createHash } from "crypto";
import type { NextRequest } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";

type RateLimitOptions = {
  scope: string;
  token: string;
  request: NextRequest;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: string;
};

function sha256(value: string): string {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();

  if (realIp) {
    return realIp;
  }

  const forwardedFor = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();

  return forwardedFor || "unknown";
}

export async function consumePublicRateLimit({
  scope,
  token,
  request,
  limit,
  windowSeconds,
}: RateLimitOptions): Promise<RateLimitResult> {
  if (
    !scope ||
    !token ||
    !Number.isInteger(limit) ||
    !Number.isInteger(windowSeconds) ||
    limit < 1 ||
    windowSeconds < 1
  ) {
    throw new Error("Invalid public rate limit configuration.");
  }

  const tokenHash = sha256(token);
  const ipHash = sha256(getClientIp(request));

  // The database stores only this hashed identifier.
  const rateKey = sha256(
    `${scope}:${tokenHash}:${ipHash}`
  );

  const admin = createAdminClient();

  const { data, error } = await admin.rpc(
    "consume_public_rate_limit",
    {
      p_key: rateKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    }
  );

  if (error) {
    console.error("Public rate limit check failed:", error.message);

    // Fail closed if the rate-limit database check fails.
    throw new Error("Unable to verify request rate limit.");
  }

  const rows = data as unknown as Array<{
    allowed: boolean;
    remaining: number;
    reset_at: string;
  }> | null;

  const result = rows?.[0];

  if (
    !result ||
    typeof result.allowed !== "boolean" ||
    typeof result.remaining !== "number" ||
    typeof result.reset_at !== "string"
  ) {
    throw new Error("Invalid public rate limit response.");
  }

  return {
    allowed: result.allowed,
    remaining: result.remaining,
    resetAt: result.reset_at,
  };
}