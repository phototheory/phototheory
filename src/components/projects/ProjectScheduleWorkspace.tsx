
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStudioMemberDirectory } from "@/components/studios/useStudioMemberDirectory";
import { getStudioMemberLabel } from "@/lib/studios/members";

type EventType =
  | "photoshoot"
  | "wedding"
  | "meeting"
  | "editing_deadline"
  | "album_delivery"
  | "client_followup"
  | "payment_due"
  | "personal"
  | "other";

type EventStatus =
  | "scheduled"
  | "in_progress"
  | "completed"
  | "cancelled";

type ScheduleEvent = {
  id: string;
  studio_id: string;
  project_id: string;
  title: string;
  description: string | null;
  event_type: EventType;
  event_status: EventStatus;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
  venue_name: string | null;
  venue_address: string | null;
  assigned_to: string | null;
  reminder_minutes: number | null;
  created_at: string;
  updated_at?: string;
};

type EventForm = {
  title: string;
  description: string;
  event_type: EventType;
  event_status: EventStatus;
  start_at: string;
  end_at: string;
  all_day: boolean;
  venue_name: string;
  venue_address: string;
  assigned_to: string;
  reminder_minutes: string;
};

type Props = {
  studioId: string;
  projectId: string;
  role: string;
};

const EVENT_TYPES: { value: EventType; label: string }[] = [
  { value: "photoshoot", label: "Photoshoot" },
  { value: "wedding", label: "Wedding" },
  { value: "meeting", label: "Client meeting" },
  { value: "editing_deadline", label: "Editing deadline" },
  { value: "album_delivery", label: "Album delivery" },
  { value: "client_followup", label: "Client follow-up" },
  { value: "payment_due", label: "Payment due" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
];

const EVENT_STATUSES: { value: EventStatus; label: string }[] = [
  { value: "scheduled", label: "Scheduled" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const EMPTY_FORM: EventForm = {
  title: "",
  description: "",
  event_type: "photoshoot",
  event_status: "scheduled",
  start_at: "",
  end_at: "",
  all_day: false,
  venue_name: "",
  venue_address: "",
  assigned_to: "",
  reminder_minutes: "60",
};

function toLocalInputValue(value: string | null) {
  if (!value) return "";

  const date = new Date(value);

  const offset = date.getTimezoneOffset() * 60000;

  return new Date(date.getTime() - offset)
    .toISOString()
    .slice(0, 16);
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function getStatusStyle(status: EventStatus) {
  switch (status) {
    case "completed":
      return "bg-[#E8EEE8] text-[#34483B]";
    case "in_progress":
      return "bg-[#F1E9DC] text-[#8B6C42]";
    case "cancelled":
      return "bg-[#F6E8E6] text-[#A34F46]";
    default:
      return "bg-[#EFEEE9] text-[#77766F]";
  }
}

async function fetchScheduleEvents(endpoint: string): Promise<ScheduleEvent[]> {
  const response = await fetch(endpoint, { cache: "no-store" });
  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Unable to load project schedule.");
  }

  return result.events ?? [];
}

export default function ProjectScheduleWorkspace({
  studioId,
  projectId,
  role,
}: Props) {
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] =
    useState<ScheduleEvent | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<EventForm>(EMPTY_FORM);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<"all" | EventStatus>("all");

  const canWrite = [
    "owner",
    "admin",
    "photographer",
  ].includes(role);

  const canDelete = ["owner", "admin"].includes(role);
  const {
    members,
    error: memberDirectoryError,
  } = useStudioMemberDirectory(studioId, role);

  const endpoint =
    `/api/projects/${projectId}/events?studioId=${encodeURIComponent(studioId)}`;

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setEvents(await fetchScheduleEvents(endpoint));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load project schedule."
      );
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    let active = true;

    async function loadInitialEvents() {
      try {
        const nextEvents = await fetchScheduleEvents(endpoint);
        if (active) setEvents(nextEvents);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load project schedule."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialEvents();
    return () => {
      active = false;
    };
  }, [endpoint]);

  const filteredEvents = useMemo(() => {
    return events.filter((event) => {
      return filter === "all" || event.event_status === filter;
    });
  }, [events, filter]);

  const counts = useMemo(() => ({
    total: events.length,
    scheduled: events.filter(
      (event) => event.event_status === "scheduled"
    ).length,
    inProgress: events.filter(
      (event) => event.event_status === "in_progress"
    ).length,
    completed: events.filter(
      (event) => event.event_status === "completed"
    ).length,
  }), [events]);

  function updateForm<K extends keyof EventForm>(
    key: K,
    value: EventForm[K]
  ) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function openCreateForm() {
    setEditingEvent(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function openEditForm(event: ScheduleEvent) {
    setEditingEvent(event);

    setForm({
      title: event.title,
      description: event.description ?? "",
      event_type: event.event_type,
      event_status: event.event_status,
      start_at: toLocalInputValue(event.start_at),
      end_at: toLocalInputValue(event.end_at),
      all_day: event.all_day,
      venue_name: event.venue_name ?? "",
      venue_address: event.venue_address ?? "",
      assigned_to: event.assigned_to ?? "",
      reminder_minutes:
        event.reminder_minutes === null
          ? ""
          : String(event.reminder_minutes),
    });

    setError("");
    setNotice("");
    setFormOpen(true);
  }

  async function saveEvent() {
    setError("");
    setNotice("");

    if (!form.title.trim()) {
      setError("Event title is required.");
      return;
    }

    if (!form.start_at) {
      setError("Please select a start date and time.");
      return;
    }

    if (
      form.end_at &&
      new Date(form.end_at).getTime() <
        new Date(form.start_at).getTime()
    ) {
      setError("End time cannot be earlier than start time.");
      return;
    }

    let reminder: number | null = null;

    if (form.reminder_minutes.trim()) {
      reminder = Number(form.reminder_minutes);

      if (!Number.isInteger(reminder) || reminder < 0) {
        setError("Enter a valid non-negative reminder value.");
        return;
      }
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      event_type: form.event_type,
      event_status: form.event_status,
      start_at: new Date(form.start_at).toISOString(),
      end_at: form.end_at
        ? new Date(form.end_at).toISOString()
        : null,
      all_day: form.all_day,
      venue_name: form.venue_name.trim() || null,
      venue_address: form.venue_address.trim() || null,
      ...(editingEvent && form.assigned_to === (editingEvent.assigned_to ?? "")
        ? {}
        : { assigned_to: form.assigned_to || null }),
      reminder_minutes: reminder,
    };

    setSaving(true);

    try {
      const url = editingEvent
        ? `/api/projects/${projectId}/events/${editingEvent.id}?studioId=${encodeURIComponent(studioId)}`
        : endpoint;

      const response = await fetch(url, {
        method: editingEvent ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to save schedule event."
        );
      }

      setFormOpen(false);
      setEditingEvent(null);
      setForm(EMPTY_FORM);
      setNotice(
        editingEvent
          ? "Schedule event updated."
          : "Schedule event created."
      );

      await loadEvents();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save schedule event."
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(
    event: ScheduleEvent,
    status: EventStatus
  ) {
    setUpdatingId(event.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}/events/${event.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            event_status: status,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to update event status."
        );
      }

      setEvents((current) =>
        current.map((item) =>
          item.id === event.id ? result.event : item
        )
      );

      setNotice("Event status updated.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update event status."
      );
    } finally {
      setUpdatingId(null);
    }
  }

  async function deleteEvent(event: ScheduleEvent) {
    if (!window.confirm(`Delete "${event.title}"?`)) return;

    setDeletingId(event.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}/events/${event.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "DELETE",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to delete schedule event."
        );
      }

      setEvents((current) =>
        current.filter((item) => item.id !== event.id)
      );

      setNotice("Schedule event deleted.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to delete schedule event."
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-[#E8E2D8] bg-white p-5 sm:p-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#B9A486]">
            Project management
          </p>
          <h2 className="mt-2 text-xl font-semibold text-[#24231F]">
            Project Schedule
          </h2>
          <p className="mt-1 text-sm text-[#77766F]">
            Keep every important project date in one place.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreateForm}
            className="rounded-xl bg-[#34483B] px-5 py-3 text-sm font-medium text-white transition hover:bg-[#26382E]"
          >
            + Add event
          </button>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total events", value: counts.total },
          { label: "Scheduled", value: counts.scheduled },
          { label: "In progress", value: counts.inProgress },
          { label: "Completed", value: counts.completed },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl bg-[#F8F6F1] p-4"
          >
            <p className="text-xs text-[#77766F]">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold text-[#34483B]">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div className="mt-5 rounded-xl border border-[#DCE7DC] bg-[#F1F6F0] p-3 text-sm text-[#34483B]">
          {notice}
        </div>
      )}

      {canWrite && memberDirectoryError && (
        <div className="mt-5 rounded-xl border border-[#DED9CF] bg-[#F8F6F1] p-3 text-sm text-[#77766F]">
          {memberDirectoryError} Existing assignments are kept until changed.
        </div>
      )}

      {formOpen && (
        <div className="mt-6 rounded-xl border border-[#E8E2D8] bg-[#FBFAF7] p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold text-[#24231F]">
              {editingEvent ? "Edit event" : "Create event"}
            </h3>

            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-sm text-[#77766F] hover:text-[#24231F]"
            >
              Close
            </button>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Event title *
              </span>
              <input
                value={form.title}
                onChange={(e) =>
                  updateForm("title", e.target.value)
                }
                maxLength={200}
                placeholder="e.g. Wedding photography"
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#B9A486]"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Event type
              </span>
              <select
                value={form.event_type}
                onChange={(e) =>
                  updateForm("event_type", e.target.value as EventType)
                }
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              >
                {EVENT_TYPES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Status
              </span>
              <select
                value={form.event_status}
                onChange={(e) =>
                  updateForm("event_status", e.target.value as EventStatus)
                }
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              >
                {EVENT_STATUSES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Assigned to
              </span>
              <select
                value={form.assigned_to}
                onChange={(e) => updateForm("assigned_to", e.target.value)}
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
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
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Start date and time *
              </span>
              <input
                type="datetime-local"
                value={form.start_at}
                onChange={(e) =>
                  updateForm("start_at", e.target.value)
                }
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                End date and time
              </span>
              <input
                type="datetime-local"
                value={form.end_at}
                onChange={(e) =>
                  updateForm("end_at", e.target.value)
                }
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label className="flex items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={form.all_day}
                onChange={(e) =>
                  updateForm("all_day", e.target.checked)
                }
                className="h-4 w-4 accent-[#34483B]"
              />
              <span className="text-sm text-[#55534D]">
                All-day event
              </span>
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Venue name
              </span>
              <input
                value={form.venue_name}
                onChange={(e) =>
                  updateForm("venue_name", e.target.value)
                }
                maxLength={200}
                placeholder="Venue or location"
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Venue address
              </span>
              <input
                value={form.venue_address}
                onChange={(e) =>
                  updateForm("venue_address", e.target.value)
                }
                maxLength={1000}
                placeholder="Full address"
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Reminder (minutes before)
              </span>
              <input
                type="number"
                min="0"
                step="1"
                value={form.reminder_minutes}
                onChange={(e) =>
                  updateForm("reminder_minutes", e.target.value)
                }
                placeholder="60"
                className="w-full rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label>
              <span className="mb-1.5 block text-xs font-medium text-[#55534D]">
                Description
              </span>
              <textarea
                value={form.description}
                onChange={(e) =>
                  updateForm("description", e.target.value)
                }
                rows={3}
                maxLength={5000}
                placeholder="Event details..."
                className="w-full resize-y rounded-lg border border-[#DED9CF] bg-white px-3 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="mt-5 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving}
              className="rounded-lg border border-[#DED9CF] px-4 py-2.5 text-sm text-[#55534D]"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => void saveEvent()}
              disabled={saving}
              className="rounded-lg bg-[#34483B] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : editingEvent
                  ? "Save changes"
                  : "Create event"}
            </button>
          </div>
        </div>
      )}

      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-[#24231F]">
          Schedule events
        </h3>

        <select
          value={filter}
          onChange={(e) =>
            setFilter(e.target.value as "all" | EventStatus)
          }
          className="rounded-lg border border-[#DED9CF] bg-white px-3 py-2 text-sm"
        >
          <option value="all">All events</option>
          {EVENT_STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p className="py-12 text-center text-sm text-[#77766F]">
          Loading project schedule...
        </p>
      ) : filteredEvents.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#DED9CF] px-5 py-12 text-center">
          <p className="font-medium text-[#55534D]">
            No schedule events found
          </p>
          <p className="mt-1 text-sm text-[#77766F]">
            Add an event to start planning this project.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {filteredEvents.map((event) => (
            <article
              key={event.id}
              className="rounded-xl border border-[#E8E2D8] bg-white p-4 sm:p-5"
            >
              <div className="flex flex-col justify-between gap-4 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-[#24231F]">
                      {event.title}
                    </h4>

                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${getStatusStyle(event.event_status)}`}
                    >
                      {EVENT_STATUSES.find(
                        (item) => item.value === event.event_status
                      )?.label}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-[#B9A486]">
                    {EVENT_TYPES.find(
                      (item) => item.value === event.event_type
                    )?.label}
                  </p>

                  <p className="mt-2 text-sm text-[#55534D]">
                    {formatDate(event.start_at)}
                    {!event.all_day && (
                      <> · {formatTime(event.start_at)}</>
                    )}
                    {event.end_at && (
                      <>
                        {" "}to{" "}
                        {event.all_day
                          ? formatDate(event.end_at)
                          : formatTime(event.end_at)}
                      </>
                    )}
                    {event.all_day && " · All day"}
                  </p>

                  {event.venue_name && (
                    <p className="mt-2 text-sm text-[#77766F]">
                      {event.venue_name}
                    </p>
                  )}

                  {event.venue_address && (
                    <p className="mt-1 text-xs text-[#77766F]">
                      {event.venue_address}
                    </p>
                  )}

                  {event.assigned_to && (
                    <p className="mt-2 text-xs text-[#77766F]">
                      Assigned to {getStudioMemberLabel(event.assigned_to, members)}
                    </p>
                  )}

                  {event.description && (
                    <p className="mt-3 whitespace-pre-wrap text-sm text-[#77766F]">
                      {event.description}
                    </p>
                  )}

                  {event.reminder_minutes !== null && (
                    <p className="mt-2 text-xs text-[#77766F]">
                      Reminder: {event.reminder_minutes} minutes before
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-end">
                  {canWrite && (
                    <>
                      <select
                        aria-label={`Update status for ${event.title}`}
                        value={event.event_status}
                        disabled={updatingId === event.id}
                        onChange={(e) =>
                          void updateStatus(
                            event,
                            e.target.value as EventStatus
                          )
                        }
                        className="rounded-lg border border-[#DED9CF] bg-white px-2 py-2 text-xs"
                      >
                        {EVENT_STATUSES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => openEditForm(event)}
                        className="text-xs font-medium text-[#34483B] underline underline-offset-4"
                      >
                        Edit
                      </button>
                    </>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void deleteEvent(event)}
                      disabled={deletingId === event.id}
                      className="text-xs text-red-600 underline underline-offset-4 disabled:opacity-50"
                    >
                      {deletingId === event.id
                        ? "Deleting..."
                        : "Delete"}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
