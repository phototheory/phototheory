"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;

export async function signup(formData: FormData) {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const studioName = String(formData.get("studioName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const terms = formData.get("terms");

  if (
    !fullName ||
    fullName.length > 100 ||
    studioName.length > 120 ||
    !email ||
    email.length > MAX_EMAIL_LENGTH ||
    !EMAIL_REGEX.test(email) ||
    terms !== "accepted"
  ) {
    redirect("/signup?error=Please%20check%20your%20details%20and%20accept%20the%20terms.");
  }

  if (password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
    redirect("/signup?error=Password%20must%20be%208%20to%20128%20characters.");
  }

  const supabase = await createClient();
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${siteUrl}/auth/confirm`,
      data: {
        full_name: fullName,
        studio_name: studioName,
        account_type: "photographer",
      },
    },
  });

  if (error) {
    // Do not expose provider details or account state to the browser.
    redirect("/signup?error=Unable%20to%20create%20your%20account.%20Please%20check%20your%20details%20or%20try%20again.");
  }

  redirect("/signup?message=check-email");
}
