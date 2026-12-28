
import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_RANGE_DAYS = 366;
const MAX_RESULTS = 1000;

function jsonResponse(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;

    const studioId = searchParams.get("studioId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const includeEvents = searchParams.get("events") !== "false";
    const includeTasks = searchParams.get("tasks") !== "false";

    if (!studioId || !UUID_REGEX.test(studioId)) {
      return jsonResponse(
        { success: false, error: "A valid studio ID is required." },
        400
      );
    }

    if (!from || !to) {
      return jsonResponse(
        { success: false, error: "Both from and to dates are required." },
        400
      );
    }

    const fromDate = new Date(from);
    const toDate = new Date(to);

    if (
      Number.isNaN(fromDate.getTime()) ||
      Number.isNaN(toDate.getTime()) ||
      fromDate >= toDate
    ) {
      return jsonResponse(
        { success: false, error: "The requested date range is invalid." },
        400
      );
    }

    const rangeDays =
      (toDate.getTime() - fromDate.getTime()) /
      (1000 * 60 * 60 * 24);

    if (rangeDays > MAX_RANGE_DAYS) {
      return jsonResponse(
        {
          success: false,
          error: "Date range cannot exceed 366 days.",
        },
        400
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        { success: false, error: "Authentication required." },
        401
      );
    }

    const {
      data: membership,
      error: membershipError,
    } = await supabase
      .from("studio_members")
      .select("studio_id")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      console.error(
        "Calendar membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to verify studio access.",
        },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        {
          success: false,
          error: "You do not have access to this studio.",
        },
        403
      );
    }

    const fromISO = fromDate.toISOString();
    const toISO = toDate.toISOString();

    const [eventsResult, tasksResult] = await Promise.all([
      includeEvents
        ? supabase
            .from("calendar_events")
            .select("*")
            .eq("studio_id", studioId)
            .gte("start_at", fromISO)
            .lte("start_at", toISO)
            .order("start_at", { ascending: true })
            .limit(MAX_RESULTS + 1)
        : Promise.resolve({ data: [], error: null }),

      includeTasks
        ? supabase
            .from("studio_tasks")
            .select("*")
            .eq("studio_id", studioId)
            .not("due_at", "is", null)
            .gte("due_at", fromISO)
            .lte("due_at", toISO)
            .order("due_at", { ascending: true })
            .limit(MAX_RESULTS + 1)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (eventsResult.error) {
      console.error(
        "Calendar events query failed:",
        eventsResult.error
      );

      return jsonResponse(
        { success: false, error: "Unable to load calendar events." },
        500
      );
    }

    if (tasksResult.error) {
      console.error(
        "Calendar tasks query failed:",
        tasksResult.error
      );

      return jsonResponse(
        { success: false, error: "Unable to load calendar tasks." },
        500
      );
    }

    const allEvents = eventsResult.data ?? [];
    const allTasks = tasksResult.data ?? [];

    const eventsTruncated = allEvents.length > MAX_RESULTS;
    const tasksTruncated = allTasks.length > MAX_RESULTS;

    const events = allEvents.slice(0, MAX_RESULTS);
    const tasks = allTasks.slice(0, MAX_RESULTS);

    const calendarItems = [
      ...events.map((event) => ({
        ...event,
        item_type: "event" as const,
        calendar_date: event.start_at,
      })),
      ...tasks.map((task) => ({
        ...task,
        item_type: "task" as const,
        calendar_date: task.due_at,
      })),
    ].sort(
      (a, b) =>
        new Date(a.calendar_date).getTime() -
        new Date(b.calendar_date).getTime()
    );

    return jsonResponse({
      success: true,
      studioId,
      range: {
        from: fromISO,
        to: toISO,
      },
      events,
      tasks,
      items: calendarItems,
      totals: {
        events: events.length,
        tasks: tasks.length,
        items: calendarItems.length,
      },
      truncated: {
        events: eventsTruncated,
        tasks: tasksTruncated,
      },
    });
  } catch (error) {
    unstable_rethrow(error);

    console.error("Calendar API error:", error);

    return jsonResponse(
      {
        success: false,
        error: "An unexpected error occurred.",
      },
      500
    );
  }
}
