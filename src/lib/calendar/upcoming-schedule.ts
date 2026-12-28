export type UpcomingScheduleStatus = {
  item_type: "event" | "task";
  task_status?: string;
};

export function filterUpcomingScheduleItems<T extends UpcomingScheduleStatus>(
  items: T[]
): T[] {
  return items.filter(
    (item) =>
      item.item_type !== "task" ||
      !["completed", "cancelled"].includes(item.task_status ?? "")
  );
}
