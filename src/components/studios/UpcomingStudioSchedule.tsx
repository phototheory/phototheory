"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { filterUpcomingScheduleItems } from "@/lib/calendar/upcoming-schedule";

type ScheduleItem = {
  id: string;
  item_type: "event" | "task";
  title: string;
  calendar_date: string;
  start_at?: string;
  due_at?: string | null;
  event_type?: string;
  event_status?: string;
  task_status?: string;
  project_id?: string | null;
};

type ScheduleResponse = {
  success?: boolean;
  error?: string;
  items?: ScheduleItem[];
};

async function fetchUpcomingItems(
  studioId: string,
  signal?: AbortSignal
): Promise<ScheduleItem[]> {
  const from = new Date();
  const to = new Date(from);
  to.setDate(to.getDate() + 30);

  const params = new URLSearchParams({
    studioId,
    from: from.toISOString(),
    to: to.toISOString(),
    events: "true",
    tasks: "true",
  });
  const response = await fetch(`/api/calendar?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  const result = (await response.json()) as ScheduleResponse;

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Unable to load the upcoming schedule.");
  }

  return filterUpcomingScheduleItems(
    Array.isArray(result.items) ? result.items : []
  );
}

function formatItemDate(item: ScheduleItem) {
  const value = item.item_type === "task"
    ? item.due_at || item.calendar_date
    : item.start_at || item.calendar_date;
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatItemType(item: ScheduleItem) {
  const value = item.item_type === "task"
    ? item.task_status || "pending"
    : item.event_type || "event";

  return `${item.item_type} · ${value.replaceAll("_", " ")}`;
}

export default function UpcomingStudioSchedule({
  studioId,
}: {
  studioId: string;
}) {
  const [items, setItems] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setItems(await fetchUpcomingItems(studioId));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load the upcoming schedule."
      );
    } finally {
      setLoading(false);
    }
  }, [studioId]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialSchedule() {
      try {
        const nextItems = await fetchUpcomingItems(studioId, controller.signal);
        if (!controller.signal.aborted) setItems(nextItems);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load the upcoming schedule."
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadInitialSchedule();
    return () => controller.abort();
  }, [studioId]);

  return (
    <section className="mt-10 border border-black/10 bg-white">
      <div className="flex flex-col gap-4 border-b border-black/10 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs tracking-[0.2em] text-[#B9A486]">NEXT 30 DAYS</p>
          <h2 className="mt-2 text-xl font-medium text-[#252720]">
            Upcoming schedule
          </h2>
          <p className="mt-1 text-sm text-[#77766F]">
            Project events and task deadlines coming up in your studio.
          </p>
        </div>
        <Link
          href="/dashboard/calendar"
          className="w-fit border border-[#34483B] px-4 py-2.5 text-xs tracking-wider text-[#34483B] transition hover:bg-[#F5F2EC]"
        >
          OPEN CALENDAR
        </Link>
      </div>

      {loading ? (
        <div className="space-y-3 px-6 py-6" aria-busy="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-14 animate-pulse bg-[#F5F2EC]" />
          ))}
          <p className="text-sm text-[#77766F]">Loading upcoming items...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col gap-4 px-6 py-6 sm:flex-row sm:items-center sm:justify-between">
          <p role="alert" className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => void reload()}
            className="w-fit border border-black/15 px-4 py-2 text-xs text-[#34483B] hover:border-[#34483B]"
          >
            TRY AGAIN
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="font-medium text-[#55534D]">Nothing scheduled in the next 30 days</p>
          <p className="mt-2 text-sm text-[#77766F]">
            New events and task deadlines will appear here.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-black/10">
          {items.slice(0, 5).map((item) => (
            <li
              key={`${item.item_type}-${item.id}`}
              className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[#252720]">
                  {item.title}
                </p>
                <p className="mt-1 text-xs capitalize text-[#77766F]">
                  {formatItemType(item)}
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 sm:justify-end">
                <p className="text-xs text-[#77766F]">{formatItemDate(item)}</p>
                {item.project_id && (
                  <Link
                    href={`/dashboard/projects/${item.project_id}`}
                    className="text-xs text-[#34483B] underline underline-offset-4"
                  >
                    Project
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
