
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useStudioMemberDirectory } from "@/components/studios/useStudioMemberDirectory";
import { getStudioMemberLabel } from "@/lib/studios/members";

type CalendarView = "month" | "week" | "day";
type CalendarItemType = "event" | "task";

type CalendarItem = {
  id: string;
  item_type: CalendarItemType;
  title: string;
  description?: string | null;
  calendar_date: string;
  start_at?: string;
  end_at?: string | null;
  due_at?: string | null;
  event_type?: string;
  event_status?: string;
  task_status?: string;
  priority?: string;
  project_id?: string | null;
  all_day?: boolean;
  venue_name?: string | null;
  venue_address?: string | null;
  assigned_to?: string | null;
};

type CalendarResponse = {
  success: boolean;
  error?: string;
  items?: CalendarItem[];
};

type Props = {
  studioId: string;
  role: string;
};

type EventForm = {
  title: string;
  event_type: string;
  event_status: string;
  description: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  venue_name: string;
  venue_address: string;
  assigned_to: string;
};

const EMPTY_FORM: EventForm = {
  title: "",
  event_type: "photoshoot",
  event_status: "scheduled",
  description: "",
  start_at: "",
  end_at: "",
  all_day: false,
  venue_name: "",
  venue_address: "",
  assigned_to: "",
};

const EVENT_TYPES = [
  { value: "photoshoot", label: "Photoshoot" },
  { value: "wedding", label: "Wedding" },
  { value: "meeting", label: "Meeting" },
  { value: "editing_deadline", label: "Editing deadline" },
  { value: "album_delivery", label: "Album delivery" },
  { value: "client_followup", label: "Client follow-up" },
  { value: "payment_due", label: "Payment due" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
];

const EVENT_STATUSES = [
  { value: "scheduled", label: "Scheduled" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, amount: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getRange(date: Date, view: CalendarView) {
  let start: Date;
  let end: Date;

  if (view === "month") {
    const firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
    start = addDays(firstDay, -firstDay.getDay());
    end = addDays(start, 41);
  } else if (view === "week") {
    start = addDays(startOfDay(date), -date.getDay());
    end = addDays(start, 6);
  } else {
    start = startOfDay(date);
    end = start;
  }

  const rangeStart = startOfDay(start);
  const rangeEnd = new Date(end);
  rangeEnd.setHours(23, 59, 59, 999);

  return {
    from: rangeStart.toISOString(),
    to: rangeEnd.toISOString(),
    start,
    end,
  };
}

function formatMonth(date: Date) {
  return date.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

function formatDate(date: Date) {
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value?: string | null) {
  if (!value) return "";

  return new Date(value).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toLocalInput(value?: string | null) {
  if (!value) return "";

  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;

  return new Date(date.getTime() - offset)
    .toISOString()
    .slice(0, 16);
}

function getItemColor(item: CalendarItem) {
  if (item.item_type === "task") {
    if (item.task_status === "completed") {
      return "border-[#B9A486] bg-[#F5F2EC] text-[#77766F]";
    }

    if (item.priority === "urgent" || item.priority === "high") {
      return "border-red-200 bg-red-50 text-red-800";
    }

    return "border-[#B9A486]/60 bg-[#F8F5EF] text-[#66543C]";
  }

  if (item.event_status === "cancelled") {
    return "border-black/10 bg-stone-100 text-stone-500";
  }

  if (item.event_status === "completed") {
    return "border-[#B9A486] bg-[#F5F2EC] text-[#66543C]";
  }

  return "border-[#34483B]/20 bg-[#EEF2ED] text-[#34483B]";
}

function getItemLabel(item: CalendarItem) {
  if (item.item_type === "task") {
    return `TASK · ${(item.task_status || "pending").replace("_", " ")}`;
  }

  return `EVENT · ${(item.event_type || "other").replace("_", " ")}`;
}

async function fetchCalendarItems(
  studioId: string,
  from: string,
  to: string,
  showEvents: boolean,
  showTasks: boolean,
  signal?: AbortSignal
): Promise<CalendarItem[]> {
  const params = new URLSearchParams({
    studioId,
    from,
    to,
    events: String(showEvents),
    tasks: String(showTasks),
  });

  const response = await fetch(`/api/calendar?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  const result = (await response.json()) as CalendarResponse;

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Could not load calendar.");
  }

  return result.items || [];
}

export default function StudioCalendarWorkspace({
  studioId,
  role,
}: Props) {
  const canWrite = ["owner", "admin", "photographer"].includes(role);
  const canDelete = ["owner", "admin"].includes(role);
  const {
    members,
    error: memberDirectoryError,
  } = useStudioMemberDirectory(studioId, role);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [view, setView] = useState<CalendarView>("month");
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showEvents, setShowEvents] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarItem | null>(null);
  const [form, setForm] = useState<EventForm>(EMPTY_FORM);

  const range = useMemo(
    () => getRange(selectedDate, view),
    [selectedDate, view]
  );

  const loadCalendar = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");

      try {
        setItems(
          await fetchCalendarItems(
            studioId,
            range.from,
            range.to,
            showEvents,
            showTasks,
            signal
          )
        );
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while loading the calendar."
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [studioId, range.from, range.to, showEvents, showTasks]
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialCalendar() {
      try {
        const nextItems = await fetchCalendarItems(
          studioId,
          range.from,
          range.to,
          showEvents,
          showTasks,
          controller.signal
        );

        if (!controller.signal.aborted) setItems(nextItems);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Something went wrong while loading the calendar."
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadInitialCalendar();
    return () => controller.abort();
  }, [studioId, range.from, range.to, showEvents, showTasks]);

  const visibleDates = useMemo(() => {
    if (view === "month") {
      return Array.from({ length: 42 }, (_, index) =>
        addDays(range.start, index)
      );
    }

    if (view === "week") {
      return Array.from({ length: 7 }, (_, index) =>
        addDays(range.start, index)
      );
    }

    return [startOfDay(selectedDate)];
  }, [view, range.start, selectedDate]);

  const itemsByDate = useMemo(() => {
    const grouped: Record<string, CalendarItem[]> = {};

    for (const item of items) {
      const key = dateKey(new Date(item.calendar_date));

      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(item);
    }

    return grouped;
  }, [items]);

  const totals = useMemo(
    () => ({
      events: items.filter((item) => item.item_type === "event").length,
      tasks: items.filter((item) => item.item_type === "task").length,
    }),
    [items]
  );

  function moveDate(direction: number) {
    if (view === "month") {
      setSelectedDate(
        new Date(
          selectedDate.getFullYear(),
          selectedDate.getMonth() + direction,
          1
        )
      );
    } else if (view === "week") {
      setSelectedDate(addDays(selectedDate, direction * 7));
    } else {
      setSelectedDate(addDays(selectedDate, direction));
    }
  }

  function openCreate(date?: Date) {
    if (!canWrite) return;

    const initial = new Date(date || selectedDate);
    initial.setHours(9, 0, 0, 0);

    const end = new Date(initial);
    end.setHours(end.getHours() + 1);

    setEditingEvent(null);
    setForm({
      ...EMPTY_FORM,
      start_at: toLocalInput(initial.toISOString()),
      end_at: toLocalInput(end.toISOString()),
    });
    setError("");
    setSuccess("");
    setModalOpen(true);
  }

  function openEdit(item: CalendarItem) {
    if (!canWrite || item.item_type !== "event") return;

    setEditingEvent(item);
    setForm({
      title: item.title,
      event_type: item.event_type || "other",
      event_status: item.event_status || "scheduled",
      description: item.description || "",
      start_at: toLocalInput(item.start_at),
      end_at: toLocalInput(item.end_at),
      all_day: Boolean(item.all_day),
      venue_name: item.venue_name || "",
      venue_address: item.venue_address || "",
      assigned_to: item.assigned_to || "",
    });
    setError("");
    setSuccess("");
    setModalOpen(true);
  }

  function updateForm<K extends keyof EventForm>(
    key: K,
    value: EventForm[K]
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving) return;
    setError("");
    setSuccess("");

    if (!form.title.trim()) {
      setError("Enter an event title.");
      return;
    }

    if (!form.start_at) {
      setError("Choose an event start date and time.");
      return;
    }

    const start = new Date(form.start_at);
    const end = form.end_at ? new Date(form.end_at) : null;

    if (Number.isNaN(start.getTime())) {
      setError("Choose a valid start date.");
      return;
    }

    if (end && (Number.isNaN(end.getTime()) || end < start)) {
      setError("End time cannot be earlier than start time.");
      return;
    }

    const payload = {
      title: form.title.trim(),
      event_type: form.event_type,
      event_status: form.event_status,
      description: form.description,
      start_at: start.toISOString(),
      end_at: end ? end.toISOString() : null,
      all_day: form.all_day,
      venue_name: form.venue_name,
      venue_address: form.venue_address,
      ...(editingEvent && form.assigned_to === (editingEvent.assigned_to ?? "")
        ? {}
        : { assigned_to: form.assigned_to || null }),
    };

    setSaving(true);

    try {
      const editing = Boolean(editingEvent);
      const url = editing
        ? `/api/calendar/events/${editingEvent!.id}?studioId=${encodeURIComponent(studioId)}`
        : "/api/calendar/events";

      const response = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editing ? payload : { ...payload, studio_id: studioId }
        ),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to save event.");
      }

      setModalOpen(false);
      setEditingEvent(null);
      setSuccess(editing ? "Event updated successfully." : "Event created successfully.");
      await loadCalendar();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save event."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteEvent() {
    if (!canDelete || !editingEvent) return;

    const confirmed = window.confirm(
      `Delete "${editingEvent.title}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeleting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/calendar/events/${editingEvent.id}?studioId=${encodeURIComponent(studioId)}`,
        { method: "DELETE" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to delete event.");
      }

      setModalOpen(false);
      setEditingEvent(null);
      setSuccess("Event deleted successfully.");
      await loadCalendar();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete event."
      );
    } finally {
      setDeleting(false);
    }
  }

  function renderCalendarItem(item: CalendarItem) {
    const time =
      item.item_type === "event" && !item.all_day
        ? formatTime(item.start_at)
        : "";

    return (
      <div
        key={`${item.item_type}-${item.id}`}
        className={`mb-1 rounded-md border px-2 py-1.5 text-left text-xs ${getItemColor(item)}`}
      >
        {item.item_type === "event" && canWrite ? (
          <button
            type="button"
            onClick={() => openEdit(item)}
            className="w-full text-left"
            title="Edit event"
          >
            <span className="block font-medium">
              {time && <span className="mr-1">{time}</span>}
              {item.title}
            </span>
            <span className="mt-1 block text-[10px] uppercase tracking-wide opacity-70">
              {getItemLabel(item)}
            </span>
            {item.assigned_to && (
              <span className="mt-1 block text-[10px] opacity-80">
                {getStudioMemberLabel(item.assigned_to, members)}
              </span>
            )}
          </button>
        ) : item.item_type === "event" ? (
          <div className="w-full text-left">
            <span className="block font-medium">
              {time && <span className="mr-1">{time}</span>}
              {item.title}
            </span>
            <span className="mt-1 block text-[10px] uppercase tracking-wide opacity-70">
              {getItemLabel(item)}
            </span>
            {item.assigned_to && (
              <span className="mt-1 block text-[10px] opacity-80">
                {getStudioMemberLabel(item.assigned_to, members)}
              </span>
            )}
          </div>
        ) : (
          <>
            <div className="font-medium">{item.title}</div>
            <div className="mt-1 text-[10px] uppercase tracking-wide opacity-70">
              {getItemLabel(item)}
            </div>
          </>
        )}

        {item.project_id && (
          <Link
            href={`/dashboard/projects/${item.project_id}`}
            className="mt-1 inline-block underline underline-offset-2"
          >
            Open project
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="border border-black/10 bg-white p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-medium">
              {formatMonth(selectedDate)}
            </h2>
            <p className="mt-1 text-xs text-[#77766F]">
              {view === "day"
                ? formatDate(selectedDate)
                : view === "week"
                  ? `${formatDate(range.start)} - ${formatDate(range.end)}`
                  : "Your studio schedule"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => moveDate(-1)}
              className="border border-black/15 px-4 py-2 text-sm hover:border-[#34483B]"
              aria-label="Previous period"
            >
              Previous
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(new Date())}
              className="border border-black/15 px-4 py-2 text-sm hover:border-[#34483B]"
            >
              Today
            </button>

            <button
              type="button"
              onClick={() => moveDate(1)}
              className="border border-black/15 px-4 py-2 text-sm hover:border-[#34483B]"
              aria-label="Next period"
            >
              Next
            </button>

            {canWrite && (
              <button
                type="button"
                onClick={() => openCreate()}
                className="bg-[#34483B] px-5 py-2 text-sm text-white hover:bg-[#26372C]"
              >
                + Add event
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {(["month", "week", "day"] as CalendarView[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setView(option)}
                className={`px-4 py-2 text-xs capitalize ${
                  view === option
                    ? "bg-[#34483B] text-white"
                    : "border border-black/15 text-[#555]"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-5 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showEvents}
                onChange={(event) => setShowEvents(event.target.checked)}
              />
              Events ({totals.events})
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showTasks}
                onChange={(event) => setShowTasks(event.target.checked)}
              />
              Tasks ({totals.tasks})
            </label>
          </div>
        </div>
      </div>

      {error && !modalOpen && (
        <div className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {success && (
        <div className="border border-[#B9A486]/50 bg-[#F5F2EC] p-3 text-sm text-[#34483B]">
          {success}
        </div>
      )}

      {canWrite && memberDirectoryError && (
        <div className="border border-black/10 bg-[#F5F2EC] p-3 text-sm text-[#77766F]">
          {memberDirectoryError} Existing assignments are kept until changed.
        </div>
      )}

      <div className="border border-black/10 bg-white">
        {loading ? (
          <div className="p-12 text-center text-sm text-[#77766F]">
            Loading studio calendar...
          </div>
        ) : (
          <>
            {view !== "day" && (
              <div className="grid grid-cols-7 border-b border-black/10">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                  (day) => (
                    <div
                      key={day}
                      className="border-r border-black/5 px-2 py-3 text-center text-xs uppercase tracking-wider text-[#77766F] last:border-r-0"
                    >
                      {day}
                    </div>
                  )
                )}
              </div>
            )}

            <div
              className={
                view === "day"
                  ? "grid grid-cols-1"
                  : "grid grid-cols-7"
              }
            >
              {visibleDates.map((date) => {
                const key = dateKey(date);
                const dayItems = itemsByDate[key] || [];
                const isCurrentMonth =
                  date.getMonth() === selectedDate.getMonth();
                const isToday = key === dateKey(new Date());

                return (
                  <div
                    key={key}
                    className={`min-h-32 border-b border-r border-black/10 p-2 ${
                      view === "month" && !isCurrentMonth
                        ? "bg-[#FAF9F6] text-[#B7B4AD]"
                        : "bg-white"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(date);
                          if (view === "month") setView("day");
                        }}
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${
                          isToday
                            ? "bg-[#34483B] text-white"
                            : "hover:bg-[#F5F2EC]"
                        }`}
                      >
                        {date.getDate()}
                      </button>

                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => openCreate(date)}
                          className="text-xs text-[#77766F] hover:text-[#34483B]"
                          aria-label={`Add event on ${formatDate(date)}`}
                          title="Add event"
                        >
                          + Add
                        </button>
                      )}
                    </div>

                    {dayItems.length > 0 ? (
                      dayItems.map(renderCalendarItem)
                    ) : (
                      <p className="py-2 text-[10px] text-[#B7B4AD]">
                        No items
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <div className="my-auto w-full max-w-2xl border border-black/10 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-black/10 p-5">
              <div>
                <h3 className="text-lg font-medium">
                  {editingEvent ? "Edit calendar event" : "Create calendar event"}
                </h3>
                <p className="mt-1 text-xs text-[#77766F]">
                  Manage your studio schedule.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setError("");
                }}
                className="px-3 py-2 text-sm text-[#77766F] hover:text-black"
                aria-label="Close event form"
              >
                Close
              </button>
            </div>

            <form onSubmit={saveEvent} className="space-y-5 p-5">
              {error && (
                <div className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                  Event title *
                </label>
                <input
                  required
                  maxLength={200}
                  value={form.title}
                  onChange={(event) => updateForm("title", event.target.value)}
                  placeholder="e.g. Wedding photography at Hyderabad"
                  className="w-full border border-black/15 px-3 py-3 text-sm outline-none focus:border-[#34483B]"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                    Event type
                  </label>
                  <select
                    value={form.event_type}
                    onChange={(event) =>
                      updateForm("event_type", event.target.value)
                    }
                    className="w-full border border-black/15 bg-white px-3 py-3 text-sm"
                  >
                    {EVENT_TYPES.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                    Status
                  </label>
                  <select
                    value={form.event_status}
                    onChange={(event) =>
                      updateForm("event_status", event.target.value)
                    }
                    className="w-full border border-black/15 bg-white px-3 py-3 text-sm"
                  >
                    {EVENT_STATUSES.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                    Assigned to
                  </label>
                  <select
                    value={form.assigned_to}
                    onChange={(event) =>
                      updateForm("assigned_to", event.target.value)
                    }
                    className="w-full border border-black/15 bg-white px-3 py-3 text-sm"
                  >
                    <option value="">Unassigned</option>
                    {form.assigned_to &&
                      !members.some((member) => member.userId === form.assigned_to) && (
                        <option value={form.assigned_to}>
                          {getStudioMemberLabel(form.assigned_to, members)} (current)
                        </option>
                      )}
                    {members.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {getStudioMemberLabel(member.userId, members)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="calendar-all-day"
                  type="checkbox"
                  checked={form.all_day}
                  onChange={(event) =>
                    updateForm("all_day", event.target.checked)
                  }
                />
                <label htmlFor="calendar-all-day" className="text-sm">
                  All-day event
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                    Start date and time *
                  </label>
                  <input
                    required
                    type="datetime-local"
                    value={form.start_at}
                    onChange={(event) =>
                      updateForm("start_at", event.target.value)
                    }
                    className="w-full border border-black/15 px-3 py-3 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                    End date and time
                  </label>
                  <input
                    type="datetime-local"
                    value={form.end_at}
                    onChange={(event) =>
                      updateForm("end_at", event.target.value)
                    }
                    className="w-full border border-black/15 px-3 py-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                  Venue name
                </label>
                <input
                  maxLength={200}
                  value={form.venue_name}
                  onChange={(event) =>
                    updateForm("venue_name", event.target.value)
                  }
                  placeholder="Venue or location"
                  className="w-full border border-black/15 px-3 py-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                  Venue address
                </label>
                <input
                  maxLength={1000}
                  value={form.venue_address}
                  onChange={(event) =>
                    updateForm("venue_address", event.target.value)
                  }
                  placeholder="Full address"
                  className="w-full border border-black/15 px-3 py-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium uppercase tracking-wide">
                  Description
                </label>
                <textarea
                  rows={4}
                  maxLength={5000}
                  value={form.description}
                  onChange={(event) =>
                    updateForm("description", event.target.value)
                  }
                  placeholder="Additional event details..."
                  className="w-full resize-y border border-black/15 px-3 py-3 text-sm"
                />
              </div>

              <div className="flex flex-col-reverse justify-between gap-3 border-t border-black/10 pt-5 sm:flex-row sm:items-center">
                <div>
                  {canDelete && editingEvent && (
                    <button
                      type="button"
                      disabled={deleting || saving}
                      onClick={() => void deleteEvent()}
                      className="border border-red-200 px-4 py-2.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {deleting ? "Deleting..." : "Delete event"}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="border border-black/15 px-5 py-2.5 text-sm hover:border-black"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={saving || deleting}
                    className="bg-[#34483B] px-6 py-2.5 text-sm text-white hover:bg-[#26372C] disabled:opacity-50"
                  >
                    {saving
                      ? "Saving..."
                      : editingEvent
                        ? "Save changes"
                        : "Create event"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
