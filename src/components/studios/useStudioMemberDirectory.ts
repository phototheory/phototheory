"use client";

import { useEffect, useState } from "react";
import {
  canManageStudioAssignments,
  type StudioMemberDirectoryEntry,
} from "@/lib/studios/members";

type MemberDirectoryResponse = {
  success?: boolean;
  error?: string;
  members?: StudioMemberDirectoryEntry[];
};

type DirectoryState = {
  studioId: string;
  members: StudioMemberDirectoryEntry[];
  error: string;
};

export function useStudioMemberDirectory(studioId: string, role: string) {
  const canManageAssignments = canManageStudioAssignments(role);
  const [directory, setDirectory] = useState<DirectoryState>({
    studioId: "",
    members: [],
    error: "",
  });

  useEffect(() => {
    if (!canManageAssignments) return;

    let active = true;

    async function loadDirectory() {
      try {
        const response = await fetch(
          `/api/studios/${encodeURIComponent(studioId)}/members`,
          { cache: "no-store" }
        );
        const result = (await response.json()) as MemberDirectoryResponse;

        if (!response.ok || !result.success) {
          throw new Error(result.error || "Unable to load studio members.");
        }

        if (active) {
          setDirectory({
            studioId,
            members: Array.isArray(result.members) ? result.members : [],
            error: "",
          });
        }
      } catch {
        if (active) {
          setDirectory({
            studioId,
            members: [],
            error: "The active studio member list could not be loaded.",
          });
        }
      }
    }

    void loadDirectory();

    return () => {
      active = false;
    };
  }, [canManageAssignments, studioId]);

  return {
    members:
      canManageAssignments && directory.studioId === studioId
        ? directory.members
        : [],
    error:
      canManageAssignments && directory.studioId === studioId
        ? directory.error
        : "",
  };
}
