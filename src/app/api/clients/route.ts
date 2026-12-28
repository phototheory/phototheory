
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notifyClientCreated } from "@/lib/notifications/client-created";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import {
  paginationRange,
  parsePaginationPage,
} from "@/lib/pagination";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const WRITE_ROLES = ["owner", "admin", "photographer"];
const MAX_BODY_BYTES = 16 * 1024;
const PAGE_SIZE = 500;

type JsonBodyResult =
  | { success: true; body: Record<string, unknown> }
  | { success: false; error: string };

function response(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

async function readJsonBody(
  request: NextRequest
): Promise<JsonBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      success: false,
      error: "Content-Type must be application/json.",
    };
  }

  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    const length = Number(contentLength);

    if (!Number.isSafeInteger(length) || length < 0) {
      return {
        success: false,
        error: "Invalid request content length.",
      };
    }

    if (length > MAX_BODY_BYTES) {
      return {
        success: false,
        error: "Request body is too large.",
      };
    }
  }

  if (!request.body) {
    return {
      success: false,
      error: "Request body is required.",
    };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();

        return {
          success: false,
          error: "Request body is too large.",
        };
      }

      chunks.push(value);
    }
  } catch {
    return {
      success: false,
      error: "Unable to read request body.",
    };
  } finally {
    reader.releaseLock();
  }

  try {
    const combined = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(combined);

    const parsed: unknown = JSON.parse(text);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return {
        success: false,
        error: "Invalid JSON request body.",
      };
    }

    return {
      success: true,
      body: parsed as Record<string, unknown>,
    };
  } catch {
    return {
      success: false,
      error: "Invalid JSON request body.",
    };
  }
}

type OptionalTextResult =
  | { success: true; value: string | null }
  | { success: false; error: string };

function optionalText(
  value: unknown,
  maxLength: number,
  fieldName: string
): OptionalTextResult {
  if (value === undefined || value === null) {
    return { success: true, value: null };
  }

  if (typeof value !== "string") {
    return {
      success: false,
      error: `${fieldName} must be text.`,
    };
  }

  const trimmed = value.trim();

  if (trimmed.length > maxLength) {
    return {
      success: false,
      error: `${fieldName} must not exceed ${maxLength} characters.`,
    };
  }

  return {
    success: true,
    value: trimmed || null,
  };
}

async function getStudioAccess(
  supabase: Awaited<ReturnType<typeof createClient>>,
  studioId: string
) {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      user: null,
      membership: null,
      error: "Unauthorized.",
      status: 401,
    };
  }

  const { membership, error } =
    await lookupActiveStudioMembership(
      supabase,
      user.id,
      studioId
    );

  if (error) {
    console.error(
      "Client studio membership lookup failed:",
      error
    );

    return {
      user,
      membership: null,
      error: "Unable to verify studio access.",
      status: 500,
    };
  }

  if (!membership) {
    return {
      user,
      membership: null,
      error: "Studio access denied.",
      status: 403,
    };
  }

  return {
    user,
    membership,
    error: null,
    status: 200,
  };
}

export async function GET(request: NextRequest) {
  try {
    const studioId = request.nextUrl.searchParams.get("studioId");
    const page = parsePaginationPage(
      request.nextUrl.searchParams.get("page")
    );

    if (!studioId || !UUID_REGEX.test(studioId)) {
      return response(
        {
          success: false,
          error: "A valid studio ID is required.",
        },
        400
      );
    }

    if (page === null) {
      return response(
        {
          success: false,
          error: "Invalid client page.",
        },
        400
      );
    }

    const supabase = await createClient();
    const access = await getStudioAccess(supabase, studioId);

    if (access.error) {
      return response(
        {
          success: false,
          error: access.error,
        },
        access.status
      );
    }

    const { from, through } = paginationRange(
      page,
      PAGE_SIZE
    );

    const {
      data: rows,
      error,
      count,
    } = await supabase
      .from("clients")
      .select(
        "id, studio_id, full_name, email, phone, company_name, address_line, city, state, country, postal_code, notes, client_status, created_at, updated_at",
        { count: "exact" }
      )
      .eq("studio_id", studioId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, through);

    if (error) {
      console.error("Clients fetch error:", error);

      return response(
        {
          success: false,
          error: "Unable to load clients.",
        },
        500
      );
    }

    const clients = rows ?? [];
    const hasMore = clients.length > PAGE_SIZE;

    return response({
      success: true,
      clients: clients.slice(0, PAGE_SIZE),
      count: count ?? from + Math.min(clients.length, PAGE_SIZE),
      page,
      hasMore,
    });
  } catch (error) {
    console.error("Clients GET error:", error);

    return response(
      {
        success: false,
        error: "Unable to load clients.",
      },
      500
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const parsedBody = await readJsonBody(request);

    if (!parsedBody.success) {
      return response(
        {
          success: false,
          error: parsedBody.error,
        },
        400
      );
    }

    const body = parsedBody.body;

    const studioId =
      typeof body.studioId === "string"
        ? body.studioId
        : "";

    if (!UUID_REGEX.test(studioId)) {
      return response(
        {
          success: false,
          error: "A valid studio ID is required.",
        },
        400
      );
    }

    if (typeof body.full_name !== "string") {
      return response(
        {
          success: false,
          error: "Client name is required.",
        },
        400
      );
    }

    const fullName = body.full_name.trim();

    if (!fullName || fullName.length > 150) {
      return response(
        {
          success: false,
          error: "Client name is required and must be under 150 characters.",
        },
        400
      );
    }

    let email: string | null = null;

    if (body.email !== undefined && body.email !== null) {
      if (typeof body.email !== "string") {
        return response(
          {
            success: false,
            error: "Enter a valid email address.",
          },
          400
        );
      }

      const trimmedEmail = body.email.trim();

      if (trimmedEmail) {
        email = trimmedEmail.toLowerCase();

        if (
          email.length > 320 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
          return response(
            {
              success: false,
              error: "Enter a valid email address.",
            },
            400
          );
        }
      }
    }

    const phone = optionalText(body.phone, 40, "Phone");
    const companyName = optionalText(
      body.company_name,
      150,
      "Company name"
    );
    const addressLine = optionalText(
      body.address_line,
      250,
      "Address"
    );
    const city = optionalText(body.city, 100, "City");
    const state = optionalText(body.state, 100, "State");
    const country = optionalText(body.country, 100, "Country");
    const postalCode = optionalText(
      body.postal_code,
      20,
      "Postal code"
    );
    const notes = optionalText(body.notes, 5000, "Notes");

    if (!phone.success) {
      return response(
        { success: false, error: phone.error },
        400
      );
    }

    if (!companyName.success) {
      return response(
        { success: false, error: companyName.error },
        400
      );
    }

    if (!addressLine.success) {
      return response(
        { success: false, error: addressLine.error },
        400
      );
    }

    if (!city.success) {
      return response(
        { success: false, error: city.error },
        400
      );
    }

    if (!state.success) {
      return response(
        { success: false, error: state.error },
        400
      );
    }

    if (!country.success) {
      return response(
        { success: false, error: country.error },
        400
      );
    }

    if (!postalCode.success) {
      return response(
        { success: false, error: postalCode.error },
        400
      );
    }

    if (!notes.success) {
      return response(
        { success: false, error: notes.error },
        400
      );
    }

    const supabase = await createClient();
    const access = await getStudioAccess(supabase, studioId);

    if (access.error || !access.user || !access.membership) {
      return response(
        {
          success: false,
          error: access.error ?? "Unauthorized.",
        },
        access.status
      );
    }

    if (!WRITE_ROLES.includes(access.membership.role)) {
      return response(
        {
          success: false,
          error: "You cannot create clients.",
        },
        403
      );
    }

    const clientData = {
      studio_id: studioId,
      full_name: fullName,
      email,
      phone: phone.value,
      company_name: companyName.value,
      address_line: addressLine.value,
      city: city.value,
      state: state.value,
      country: country.value,
      postal_code: postalCode.value,
      notes: notes.value,
      created_by: access.user.id,
    };

    const {
      data: client,
      error,
    } = await supabase
      .from("clients")
      .insert(clientData)
      .select(
        "id, studio_id, full_name, email, phone, company_name, address_line, city, state, country, postal_code, notes, client_status, created_at, updated_at"
      )
      .single();

    if (error || !client) {
      console.error("Client creation error:", error);

      return response(
        {
          success: false,
          error: "Unable to create client.",
        },
        500
      );
    }

    try {
      await notifyClientCreated({
        studioId,
        clientId: client.id,
        clientName: client.full_name,
        createdBy: access.user.id,
      });
    } catch (notificationError) {
      console.error(
        "Client creation notification failed:",
        notificationError
      );
    }

    return response(
      {
        success: true,
        message: "Client created successfully.",
        client,
      },
      201
    );
  } catch (error) {
    console.error("Clients POST error:", error);

    return response(
      {
        success: false,
        error: "Unable to create client.",
      },
      500
    );
  }
}
