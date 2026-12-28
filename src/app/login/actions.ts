"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (
    !email ||
    email.length > MAX_EMAIL_LENGTH ||
    !EMAIL_REGEX.test(email) ||
    !password ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    redirect("/login?error=Invalid%20email%20or%20password.");
  }

  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    redirect("/login?error=Invalid%20email%20or%20password.");
  }

  redirect("/dashboard");
}
