
"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function signup(formData: FormData) {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const studioName = String(formData.get("studioName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const terms = formData.get("terms");

  if (!fullName || !email || !password || terms !== "accepted") {
    redirect("/signup?error=Please%20complete%20all%20required%20fields.");
  }

  if (fullName.length > 100 || studioName.length > 120) {
    redirect("/signup?error=Please%20check%20your%20name%20and%20studio%20name.");
  }

  if (password.length < 8) {
    redirect("/signup?error=Password%20must%20contain%20at%20least%208%20characters.");
  }

  const supabase = await createClient();

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
  data: {
    full_name: fullName,
    studio_name: studioName,
    account_type: "photographer",
  },
},
  });

  if (error) {
    redirect(`/signup?error=${encodeURIComponent(error.message)}`);
  }

  redirect("/signup?message=check-email");
}
