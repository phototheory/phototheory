import assert from "node:assert/strict";
import test from "node:test";

import {
  hasActiveStudioMembership,
  hasStudioRole,
  lookupActiveStudioMembership,
} from "../src/lib/auth/studio-membership.ts";
import {
  MAX_IMAGE_SIZE,
  processImage,
  readMultipartFormData,
} from "../src/lib/supabase/storage.ts";
import sharp from "sharp";
import {
  canManageClientArchive,
  isClientArchiveStatus,
  matchesClientListFilter,
} from "../src/lib/clients/status.ts";
import {
  buildStudioMemberDirectory,
  canManageStudioAssignments,
  getStudioMemberLabel,
  isActiveStudioAssignee,
} from "../src/lib/studios/members.ts";
import { filterUpcomingScheduleItems } from "../src/lib/calendar/upcoming-schedule.ts";
import {
  hasExactPhotoOrder,
  uploadProgressPercent,
  uploadResultKey,
} from "../src/lib/galleries/upload-progress.ts";
import {
  galleryPhotoRange,
  pageAfterPhotoDeletion,
  parseGalleryPhotoPage,
} from "../src/lib/galleries/photo-pagination.ts";
import {
  normalizeGalleryShareRequest,
  toGalleryShareSummary,
} from "../src/lib/galleries/shares.ts";
import {
  isJsonObject,
  parseCommentPage,
  parsePublicJsonBody,
} from "../src/lib/public-gallery/request-validation.ts";
import {
  paginationRange,
  parsePaginationPage,
} from "../src/lib/pagination.ts";
import { isValidProjectClientId } from "../src/lib/projects/query-validation.ts";
import {
  isTaskOverdue,
  matchesTaskDeadlineFilter,
} from "../src/lib/projects/task-deadlines.ts";

const studioA = "188881aa-3cea-4caa-9695-8e27d625410e";
const studioB = "0a1e38fe-f64b-49f8-9311-056285095263";
const userA = "d8d80193-2a38-409e-ad73-d41f0ddba8de";

function membership(overrides = {}) {
  return {
    studio_id: studioA,
    user_id: userA,
    role: "owner",
    status: "active",
    ...overrides,
  };
}

function createSupabaseMock(result) {
  const calls = [];
  const query = {
    select(columns) {
      calls.push(["select", columns]);
      return query;
    },
    eq(column, value) {
      calls.push(["eq", column, value]);
      return query;
    },
    async maybeSingle() {
      calls.push(["maybeSingle"]);
      return result;
    },
  };

  return {
    calls,
    supabase: {
      from(table) {
        calls.push(["from", table]);
        return query;
      },
    },
  };
}

test("accepts only the active membership for the requested user and studio", () => {
  assert.equal(
    hasActiveStudioMembership(membership(), userA, studioA),
    true
  );
  assert.equal(
    hasActiveStudioMembership(membership(), userA, studioB),
    false
  );
  assert.equal(
    hasActiveStudioMembership(
      membership({ user_id: "a570548d-a413-4ffa-803a-3f1696e4ab52" }),
      userA,
      studioA
    ),
    false
  );
  assert.equal(
    hasActiveStudioMembership(
      membership({ status: "suspended" }),
      userA,
      studioA
    ),
    false
  );
  assert.equal(hasActiveStudioMembership(null, userA, studioA), false);
});

test("requires an active exact-studio membership and an allowed role for writes", () => {
  const writeRoles = ["owner", "admin", "photographer"];

  assert.equal(
    hasStudioRole(membership(), userA, studioA, writeRoles),
    true
  );
  assert.equal(
    hasStudioRole(
      membership({ role: "viewer" }),
      userA,
      studioA,
      writeRoles
    ),
    false
  );
  assert.equal(
    hasStudioRole(
      membership({ status: "suspended" }),
      userA,
      studioA,
      writeRoles
    ),
    false
  );
  assert.equal(
    hasStudioRole(membership(), userA, studioB, writeRoles),
    false
  );
});

test("limits client archive actions to studio owners and admins", () => {
  assert.equal(canManageClientArchive("owner"), true);
  assert.equal(canManageClientArchive("admin"), true);
  assert.equal(canManageClientArchive("photographer"), false);
  assert.equal(canManageClientArchive("editor"), false);
  assert.equal(canManageClientArchive("viewer"), false);
});

test("accepts only active and archived client statuses", () => {
  assert.equal(isClientArchiveStatus("active"), true);
  assert.equal(isClientArchiveStatus("archived"), true);
  assert.equal(isClientArchiveStatus("deleted"), false);
  assert.equal(isClientArchiveStatus(null), false);
});

test("filters clients by archive status while keeping unarchived rows visible", () => {
  assert.equal(matchesClientListFilter(null, "all"), true);
  assert.equal(matchesClientListFilter("active", "current"), true);
  assert.equal(matchesClientListFilter(null, "current"), true);
  assert.equal(matchesClientListFilter("archived", "current"), false);
  assert.equal(matchesClientListFilter("archived", "archived"), true);
  assert.equal(matchesClientListFilter("active", "archived"), false);
});

test("builds an assignment directory from only supplied active studio members", () => {
  const members = [
    { user_id: userA, role: "owner" },
    { user_id: "88c49404-3514-43a8-9016-8cf531e6f996", role: "photographer" },
  ];
  const profiles = [
    { id: userA, full_name: " Studio Owner " },
    { id: "88c49404-3514-43a8-9016-8cf531e6f996", full_name: null },
  ];

  assert.deepEqual(buildStudioMemberDirectory(members, profiles), [
    { userId: userA, role: "owner", fullName: "Studio Owner" },
    {
      userId: "88c49404-3514-43a8-9016-8cf531e6f996",
      role: "photographer",
      fullName: null,
    },
  ]);
});

test("limits assignment directory access to roles that can assign work", () => {
  assert.equal(canManageStudioAssignments("owner"), true);
  assert.equal(canManageStudioAssignments("admin"), true);
  assert.equal(canManageStudioAssignments("photographer"), true);
  assert.equal(canManageStudioAssignments("editor"), false);
  assert.equal(canManageStudioAssignments("viewer"), false);
});

test("accepts only active assignees from the exact studio and user", () => {
  const activeAssignee = {
    studio_id: studioA,
    user_id: userA,
    status: "active",
  };

  assert.equal(isActiveStudioAssignee(activeAssignee, studioA, userA), true);
  assert.equal(isActiveStudioAssignee(activeAssignee, studioB, userA), false);
  assert.equal(
    isActiveStudioAssignee(
      { ...activeAssignee, user_id: "88c49404-3514-43a8-9016-8cf531e6f996" },
      studioA,
      userA
    ),
    false
  );
  assert.equal(
    isActiveStudioAssignee({ ...activeAssignee, status: "suspended" }, studioA, userA),
    false
  );
  assert.equal(isActiveStudioAssignee(null, studioA, userA), false);
});

test("shows a readable member name or a safe short ID fallback", () => {
  const members = buildStudioMemberDirectory(
    [{ user_id: userA, role: "owner" }],
    [{ id: userA, full_name: "Studio Owner" }]
  );

  assert.equal(getStudioMemberLabel(userA, members), "Studio Owner · Owner");
  assert.equal(
    getStudioMemberLabel("88c49404-3514-43a8-9016-8cf531e6f996", members),
    "Unlisted member · 88c49404"
  );
});

test("hides completed and cancelled tasks from the upcoming schedule", () => {
  const items = [
    { item_type: "event", id: "event-1", title: "Client meeting" },
    { item_type: "task", id: "task-1", task_status: "pending" },
    { item_type: "task", id: "task-2", task_status: "completed" },
    { item_type: "task", id: "task-3", task_status: "cancelled" },
    { item_type: "task", id: "task-4", task_status: "in_progress" },
  ];

  assert.deepEqual(
    filterUpcomingScheduleItems(items).map((item) => item.id),
    ["event-1", "task-1", "task-4"]
  );
});

test("bounds upload progress and keeps same-name file results distinct", () => {
  assert.equal(uploadProgressPercent(0, 100), 0);
  assert.equal(uploadProgressPercent(50, 100), 50);
  assert.equal(uploadProgressPercent(120, 100), 100);
  assert.equal(uploadProgressPercent(10, 0), 0);
  assert.notEqual(uploadResultKey(0, "photo.jpg"), uploadResultKey(1, "photo.jpg"));
});

test("accepts only a complete unique photo ordering for one gallery", () => {
  const existing = ["photo-a", "photo-b", "photo-c"];

  assert.equal(hasExactPhotoOrder(existing, ["photo-c", "photo-a", "photo-b"]), true);
  assert.equal(hasExactPhotoOrder(existing, ["photo-a", "photo-b"]), false);
  assert.equal(hasExactPhotoOrder(existing, ["photo-a", "photo-a", "photo-c"]), false);
  assert.equal(hasExactPhotoOrder(existing, ["photo-a", "photo-b", "foreign"]), false);
  assert.equal(hasExactPhotoOrder(existing, "photo-a"), false);
});

test("validates gallery photo pages and moves back after deleting the final page", () => {
  assert.equal(parseGalleryPhotoPage(null), 0);
  assert.equal(parseGalleryPhotoPage("0"), 0);
  assert.equal(parseGalleryPhotoPage("1"), 1);
  assert.equal(parseGalleryPhotoPage("-1"), null);
  assert.equal(parseGalleryPhotoPage("1.5"), null);
  assert.equal(parseGalleryPhotoPage("10001"), null);
  assert.deepEqual(galleryPhotoRange(0), { from: 0, through: 100 });
  assert.deepEqual(galleryPhotoRange(1), { from: 100, through: 200 });
  assert.deepEqual(galleryPhotoRange(2), { from: 200, through: 300 });
  assert.equal(pageAfterPhotoDeletion(2, 201, 2), 1);
  assert.equal(pageAfterPhotoDeletion(1, 150, 1), 1);
  assert.equal(pageAfterPhotoDeletion(0, 1, 1), 0);
});

test("validates gallery share input and rejects malformed request shapes", () => {
  const now = Date.parse("2026-12-24T10:00:00.000Z");
  const valid = normalizeGalleryShareRequest(
    {
      recipientName: " Client ",
      recipientEmail: "CLIENT@example.com ",
      password: "safe-passphrase",
      expiresAt: "2026-12-25T10:00:00.000Z",
      allowDownload: true,
      allowFavorites: false,
    },
    now
  );

  assert.deepEqual(valid, {
    ok: true,
    value: {
      recipientName: "Client",
      recipientEmail: "client@example.com",
      password: "safe-passphrase",
      expiresAt: "2026-12-25T10:00:00.000Z",
      allowDownload: true,
      allowFavorites: false,
      allowComments: true,
      allowProofing: false,
    },
  });
  assert.equal(normalizeGalleryShareRequest(null, now).ok, false);
  assert.equal(normalizeGalleryShareRequest([], now).ok, false);
  assert.equal(
    normalizeGalleryShareRequest({ recipientName: 123 }, now).ok,
    false
  );
  assert.equal(
    normalizeGalleryShareRequest({ password: 123 }, now).ok,
    false
  );
  assert.equal(
    normalizeGalleryShareRequest({ password: "short" }, now).ok,
    false
  );
  assert.equal(
    normalizeGalleryShareRequest(
      { expiresAt: "2026-12-24T09:59:59.000Z" },
      now
    ).ok,
    false
  );
});

test("summarizes share protection without exposing password hashes", () => {
  const summary = toGalleryShareSummary(
    {
      id: "share-1",
      gallery_id: "gallery-1",
      recipient_name: "Client",
      recipient_email: null,
      password_hash: "scrypt$salt$derived-key",
      allow_download: false,
      allow_favorites: true,
      allow_comments: true,
      expires_at: "2026-12-24T09:00:00.000Z",
      status: "active",
      created_at: "2026-12-20T09:00:00.000Z",
      updated_at: "2026-12-20T09:00:00.000Z",
      last_accessed_at: null,
    },
    Date.parse("2026-12-24T10:00:00.000Z")
  );

  assert.equal(summary.passwordProtected, true);
  assert.equal(summary.status, "expired");
  assert.equal("password_hash" in summary, false);
  assert.equal(JSON.stringify(summary).includes("derived-key"), false);
});

test("accepts JSON objects and rejects malformed comments/favorites payload shapes", () => {
  assert.equal(isJsonObject({ photoId: "photo-1" }), true);
  assert.equal(isJsonObject(null), false);
  assert.equal(isJsonObject([]), false);
  assert.equal(isJsonObject("photo-1"), false);
  assert.equal(isJsonObject(5), false);
  assert.equal(isJsonObject(true), false);
});

test("parses bounded non-negative comment pages", () => {
  assert.equal(parseCommentPage(null), 0);
  assert.equal(parseCommentPage("0"), 0);
  assert.equal(parseCommentPage("125"), 125);
  assert.equal(parseCommentPage("-1"), null);
  assert.equal(parseCommentPage("1.5"), null);
  assert.equal(parseCommentPage("many"), null);
  assert.equal(parseCommentPage("10001"), null);
});

test("parses bounded client and project pages and computes lookahead ranges", () => {
  assert.equal(parsePaginationPage(null), 0);
  assert.equal(parsePaginationPage("0"), 0);
  assert.equal(parsePaginationPage("10000"), 10000);
  assert.equal(parsePaginationPage("10001"), null);
  assert.equal(parsePaginationPage("-1"), null);
  assert.equal(parsePaginationPage("1.5"), null);
  assert.equal(parsePaginationPage("lots"), null);
  assert.deepEqual(paginationRange(0, 100), { from: 0, through: 100 });
  assert.deepEqual(paginationRange(2, 500), { from: 1000, through: 1500 });
});

test("accepts only UUID client filters for project history", () => {
  assert.equal(
    isValidProjectClientId("188881aa-3cea-4caa-9695-8e27d625410e"),
    true
  );
  assert.equal(
    isValidProjectClientId("not-a-client-id"),
    false
  );
  assert.equal(
    isValidProjectClientId("188881aa-3cea-4caa-9695-8e27d625410e&studioId=other"),
    false
  );
});

test("flags and filters overdue and upcoming task deadlines safely", () => {
  const now = Date.parse("2026-12-25T12:00:00.000Z");
  const overdue = "2026-12-25T11:59:00.000Z";
  const dueSoon = "2026-12-29T12:00:00.000Z";
  const dueLater = "2027-01-03T12:00:00.000Z";

  assert.equal(isTaskOverdue(overdue, "pending", now), true);
  assert.equal(isTaskOverdue(overdue, "in_progress", now), true);
  assert.equal(isTaskOverdue(overdue, "completed", now), false);
  assert.equal(isTaskOverdue(overdue, "cancelled", now), false);
  assert.equal(isTaskOverdue("not-a-date", "pending", now), false);
  assert.equal(isTaskOverdue(null, "pending", now), false);
  assert.equal(matchesTaskDeadlineFilter(overdue, "pending", "overdue", now), true);
  assert.equal(matchesTaskDeadlineFilter(dueSoon, "pending", "due_soon", now), true);
  assert.equal(matchesTaskDeadlineFilter(dueLater, "pending", "due_soon", now), false);
  assert.equal(matchesTaskDeadlineFilter(dueSoon, "completed", "due_soon", now), false);
  assert.equal(matchesTaskDeadlineFilter(null, "pending", "no_due_date", now), true);
});

test("looks up membership using the authenticated user, requested studio, and active status", async () => {
  const fixture = createSupabaseMock({ data: membership(), error: null });

  const result = await lookupActiveStudioMembership(
    fixture.supabase,
    userA,
    studioA
  );

  assert.equal(result.error, null);
  assert.deepEqual(result.membership, membership());
  assert.deepEqual(
    fixture.calls.filter(([method]) => method === "eq"),
    [
      ["eq", "studio_id", studioA],
      ["eq", "user_id", userA],
      ["eq", "status", "active"],
    ]
  );
});

test("fails closed when the membership lookup errors or returns no active row", async () => {
  const queryError = new Error("membership lookup failed");
  const failedLookup = await lookupActiveStudioMembership(
    createSupabaseMock({ data: null, error: queryError }).supabase,
    userA,
    studioA
  );
  const missingMembership = await lookupActiveStudioMembership(
    createSupabaseMock({ data: null, error: null }).supabase,
    userA,
    studioA
  );

  assert.equal(failedLookup.membership, null);
  assert.equal(failedLookup.error, queryError);
  assert.equal(missingMembership.membership, null);
  assert.equal(missingMembership.error, null);
});

test("bounds multipart uploads even when Content-Length is absent", async () => {
  const formData = new FormData();
  formData.set("studioId", studioA);
  formData.set("galleryId", "e99d8348-87c7-4be0-b167-744d94c34643");
  formData.set(
    "file",
    new Blob([new Uint8Array(256)], { type: "image/jpeg" }),
    "large.jpg"
  );
  const request = new Request("http://localhost/api/photos/upload", {
    method: "POST",
    body: formData,
  });

  const result = await readMultipartFormData(request, 128);

  assert.deepEqual(result, { ok: false, reason: "too_large" });
});

test("validates image bytes against the declared MIME type", async () => {
  const jpeg = await sharp({
    create: {
      width: 4,
      height: 3,
      channels: 3,
      background: { r: 80, g: 120, b: 160 },
    },
  })
    .jpeg()
    .toBuffer();

  const processed = await processImage(jpeg, "image/jpeg");
  assert.equal(processed.width, 4);
  assert.equal(processed.height, 3);
  assert.ok(processed.preview.length > 0);
  assert.ok(processed.thumbnail.length > 0);

  await assert.rejects(
    processImage(jpeg, "image/png"),
    /content does not match/
  );
  assert.equal(MAX_IMAGE_SIZE, 25 * 1024 * 1024);
});


test("parses only bounded application/json object request bodies", async () => {
  const validRequest = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipientName: "Client" }),
  });

  assert.deepEqual(await parsePublicJsonBody(validRequest), {
    recipientName: "Client",
  });

  const wrongContentType = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ recipientName: "Client" }),
  });
  assert.equal(await parsePublicJsonBody(wrongContentType), null);

  const malformedJson = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not-json",
  });
  assert.equal(await parsePublicJsonBody(malformedJson), null);

  const oversizedRequest = new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: "x".repeat(9 * 1024) }),
  });
  assert.equal(await parsePublicJsonBody(oversizedRequest), null);
});
