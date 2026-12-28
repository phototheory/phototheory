"use client";

import { useEffect, useState } from "react";
import type { StudioMemberDirectoryEntry } from "@/lib/studios/members";

type MemberDirectoryResponse = {
  success?: boolean;
  error?: string;
  members?: StudioMemberDirectoryEntry[];
};

type TeamDirectoryState = {
  studioId: string;
  members: StudioMemberDirectoryEntry[];
  loading: boolean;
  error: string;
};

function formatRole(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export default function StudioTeamDirectory({ studioId }: { studioId: string }) {
  const [directory, setDirectory] = useState<TeamDirectoryState>({
    studioId: "",
    members: [],
    loading: true,
    error: "",
  });
  const currentDirectory = directory.studioId === studioId;
  const members = currentDirectory ? directory.members : [];
  const loading = !currentDirectory || directory.loading;
  const error = currentDirectory ? directory.error : "";

  useEffect(() => {
    let active = true;

    async function loadMembers() {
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
            loading: false,
            error: "",
          });
        }
      } catch {
        if (active) {
          setDirectory({
            studioId,
            members: [],
            loading: false,
            error: "The active studio member list could not be loaded.",
          });
        }
      } finally {
        if (active) {
          setDirectory((current) =>
            current.studioId === studioId
              ? { ...current, loading: false }
              : current
          );
        }
      }
    }

    void loadMembers();
    return () => {
      active = false;
    };
  }, [studioId]);

  return (
    <section className="border border-black/10 bg-white">
      <div className="flex flex-col gap-1 border-b border-black/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium text-[#252720]">Active members</h2>
          <p className="mt-1 text-xs text-[#77766F]">
            Only active memberships in this studio are shown.
          </p>
        </div>
        {!loading && !error && (
          <p className="text-xs text-[#77766F]">
            {members.length} {members.length === 1 ? "member" : "members"}
          </p>
        )}
      </div>

      {loading ? (
        <div className="px-5 py-10 text-center text-sm text-[#77766F]">
          Loading active members...
        </div>
      ) : error ? (
        <div className="m-5 border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : members.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="font-medium text-[#55534D]">No active team members found</p>
          <p className="mt-1 text-sm text-[#77766F]">
            The roster may be unavailable under the current studio access rules.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-black/10">
          {members.map((member) => (
            <li
              key={member.userId}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[#252720]">
                  {member.fullName || `Studio member · ${member.userId.slice(0, 8)}`}
                </p>
              </div>
              <span className="w-fit border border-[#B9A486]/50 bg-[#F5F2EC] px-3 py-1.5 text-xs text-[#34483B]">
                {formatRole(member.role)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
