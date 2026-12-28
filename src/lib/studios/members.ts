export type StudioMemberRow = {
  user_id: string;
  role: string;
};

export type StudioProfileRow = {
  id: string;
  full_name: string | null;
};

export type ActiveStudioAssigneeRow = {
  studio_id: string;
  user_id: string;
  status: string;
};

export type StudioMemberDirectoryEntry = {
  userId: string;
  role: string;
  fullName: string | null;
};

export function canManageStudioAssignments(role: string): boolean {
  return ["owner", "admin", "photographer"].includes(role);
}

export function isActiveStudioAssignee(
  membership: ActiveStudioAssigneeRow | null,
  studioId: string,
  userId: string
): boolean {
  return Boolean(
    membership &&
      membership.studio_id === studioId &&
      membership.user_id === userId &&
      membership.status === "active"
  );
}

export function getStudioMemberLabel(
  userId: string,
  members: StudioMemberDirectoryEntry[]
): string {
  const member = members.find((entry) => entry.userId === userId);
  const role = member?.role
    ? `${member.role[0].toUpperCase()}${member.role.slice(1)}`
    : null;
  const shortId = userId.slice(0, 8);

  if (!member) return `Unlisted member · ${shortId}`;
  if (member.fullName) return role ? `${member.fullName} · ${role}` : member.fullName;
  return role ? `${role} · ${shortId}` : `Member · ${shortId}`;
}

export function buildStudioMemberDirectory(
  members: StudioMemberRow[],
  profiles: StudioProfileRow[]
): StudioMemberDirectoryEntry[] {
  const nameByUserId = new Map(
    profiles.map((profile) => [profile.id, profile.full_name?.trim() || null])
  );

  return members.map((member) => ({
    userId: member.user_id,
    role: member.role,
    fullName: nameByUserId.get(member.user_id) ?? null,
  }));
}
