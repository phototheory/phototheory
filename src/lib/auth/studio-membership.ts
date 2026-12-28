import type { createClient } from "@/lib/supabase/server";

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type StudioMembershipRecord = {
  studio_id: string;
  user_id: string;
  role: string;
  status: string;
};

export function hasActiveStudioMembership(
  membership: StudioMembershipRecord | null | undefined,
  userId: string,
  studioId: string
): membership is StudioMembershipRecord {
  return Boolean(
    membership &&
      membership.user_id === userId &&
      membership.studio_id === studioId &&
      membership.status === "active"
  );
}

export function hasStudioRole(
  membership: StudioMembershipRecord | null | undefined,
  userId: string,
  studioId: string,
  allowedRoles: readonly string[]
): membership is StudioMembershipRecord {
  return (
    hasActiveStudioMembership(membership, userId, studioId) &&
    allowedRoles.includes(membership.role)
  );
}

export async function lookupActiveStudioMembership(
  supabase: ServerSupabaseClient,
  userId: string,
  studioId: string
): Promise<{
  membership: StudioMembershipRecord | null;
  error: unknown | null;
}> {
  const { data, error } = await supabase
    .from("studio_members")
    .select("studio_id, user_id, role, status")
    .eq("studio_id", studioId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error) {
    return { membership: null, error };
  }

  if (!hasActiveStudioMembership(data, userId, studioId)) {
    return { membership: null, error: null };
  }

  return { membership: data, error: null };
}
