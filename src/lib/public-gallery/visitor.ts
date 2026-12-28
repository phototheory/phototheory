import "server-only";

import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";

import type { NextRequest, NextResponse } from "next/server";

const VISITOR_COOKIE_DURATION = 30 * 24 * 60 * 60;

function getSecret() {
  const secret = process.env.SHARE_SESSION_SECRET;

  if (!secret || secret.length < 64) {
    throw new Error("SHARE_SESSION_SECRET is missing or invalid.");
  }

  return secret;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieName(tokenHash: string) {
  return `pt_visitor_${tokenHash.slice(0, 12)}`;
}

function signVisitor(
  tokenHash: string,
  visitorId: string,
  expiresAt: number
) {
  return createHmac("sha256", getSecret())
    .update(`${tokenHash}.${visitorId}.${expiresAt}`)
    .digest("hex");
}

function safeCompare(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function getVisitorHash(
  request: NextRequest,
  token: string
): string | null {
  const tokenHash = hashToken(token);
  const value = request.cookies.get(cookieName(tokenHash))?.value;

  if (!value) return null;

  const [visitorId, expiresValue, signature, extra] = value.split(".");

  if (
    !visitorId ||
    !/^[a-f0-9]{64}$/i.test(visitorId) ||
    !expiresValue ||
    !signature ||
    !/^[a-f0-9]{64}$/i.test(signature) ||
    extra !== undefined
  ) {
    return null;
  }

  const expiresAt = Number(expiresValue);

  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  const expected = signVisitor(tokenHash, visitorId, expiresAt);

  if (
    !safeCompare(
      Buffer.from(signature, "hex"),
      Buffer.from(expected, "hex")
    )
  ) {
    return null;
  }

  return hashToken(visitorId);
}

export function ensureVisitorCookie(
  request: NextRequest,
  response: NextResponse,
  token: string
) {
  const tokenHash = hashToken(token);

  if (getVisitorHash(request, token)) {
    return;
  }

  const visitorId = randomBytes(32).toString("hex");
  const expiresAt =
    Math.floor(Date.now() / 1000) + VISITOR_COOKIE_DURATION;

  const signature = signVisitor(tokenHash, visitorId, expiresAt);

  response.cookies.set(
    cookieName(tokenHash),
    `${visitorId}.${expiresAt}.${signature}`,
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: `/api/public/shares/${token}`,
      maxAge: VISITOR_COOKIE_DURATION,
    }
  );
}