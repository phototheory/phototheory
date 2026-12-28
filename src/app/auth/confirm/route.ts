
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const redirectUrl = new URL("/login", request.url);

  if (
    !tokenHash ||
    (type !== "email" && type !== "recovery")
  ) {
    redirectUrl.searchParams.set("error", "confirmation");
    return NextResponse.redirect(redirectUrl);
  }

  const supabase = await createClient();

  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type,
  });

  if (error) {
    redirectUrl.searchParams.set("error", "confirmation");
    return NextResponse.redirect(redirectUrl);
  }

  if (type === "recovery") {
    return NextResponse.redirect(
      new URL("/update-password", request.url)
    );
  }

  redirectUrl.searchParams.set("message", "verified");

  return NextResponse.redirect(redirectUrl);
}
