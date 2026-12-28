
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import {
  canManageClientArchive,
  isClientArchiveStatus,
} from "@/lib/clients/status";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_CLIENT_PATCH_BODY_BYTES = 16 * 1024;

const CLIENT_FIELDS = [
  "full_name",
  "email",
  "phone",
  "company_name",
  "address_line",
  "city",
  "state",
  "country",
  "postal_code",
  "notes",
] as const;

type ClientField = (typeof CLIENT_FIELDS)[number];

function response(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}

async function authorize(studioId: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      supabase,
      user: null,
      membership: null,
      error: "Unauthorized.",
      status: 401,
    };
  }

  const { data: membership, error } = await supabase
    .from("studio_members")
    .select("id, role, status")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (error) {
    console.error("Client membership lookup failed:", error);

    return {
      supabase,
      user,
      membership: null,
      error: "Unable to verify studio access.",
      status: 500,
    };
  }

  if (!membership) {
    return {
      supabase,
      user,
      membership: null,
      error: "Studio access denied.",
      status: 403,
    };
  }

  return {
    supabase,
    user,
    membership,
    error: null,
    status: 200,
  };
}

type RouteContext = {
  params: Promise<{
    clientId: string;
  }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { clientId } = await context.params;
    const studioId = request.nextUrl.searchParams.get("studioId");

    if (
      !UUID_REGEX.test(clientId) ||
      !studioId ||
      !UUID_REGEX.test(studioId)
    ) {
      return response(
        { success: false, error: "Invalid client or studio ID." },
        400
      );
    }

    const access = await authorize(studioId);

    if (access.error) {
      return response(
        { success: false, error: access.error },
        access.status
      );
    }

    const { data: client, error } = await access.supabase
      .from("clients")
      .select("*")
      .eq("id", clientId)
      .eq("studio_id", studioId)
      .maybeSingle();

    if (error) {
      console.error("Client fetch error:", error);

      return response(
        { success: false, error: "Unable to load client." },
        500
      );
    }

    if (!client) {
      return response(
        { success: false, error: "Client not found." },
        404
      );
    }

    return response({
      success: true,
      client,
    });
  } catch (error) {
    console.error("Client GET error:", error);

    return response(
      { success: false, error: "Internal server error." },
      500
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { clientId } = await context.params;
    const body = await parsePublicJsonBody(
      request,
      MAX_CLIENT_PATCH_BODY_BYTES
    );

    if (!body) {
      return response(
        { success: false, error: "Invalid or oversized JSON request body." },
        400
      );
    }

    const studioId =
      typeof body.studioId === "string"
        ? body.studioId
        : "";

    if (
      !UUID_REGEX.test(clientId) ||
      !UUID_REGEX.test(studioId)
    ) {
      return response(
        { success: false, error: "Invalid client or studio ID." },
        400
      );
    }

    const access = await authorize(studioId);

    if (
      access.error ||
      !access.user ||
      !access.membership
    ) {
      return response(
        { success: false, error: access.error ?? "Unauthorized." },
        access.status
      );
    }

    if (
      !["owner", "admin", "photographer"].includes(
        access.membership.role
      )
    ) {
      return response(
        { success: false, error: "You cannot edit clients." },
        403
      );
    }

    const updates: Record<string, string | null> = {};

    for (const field of CLIENT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        const value = body[field];

        if (typeof value !== "string" && value !== null) {
          return response(
            { success: false, error: `Invalid ${field} value.` },
            400
          );
        }

        const limits: Record<ClientField, number> = {
          full_name: 150,
          email: 320,
          phone: 40,
          company_name: 150,
          address_line: 250,
          city: 100,
          state: 100,
          country: 100,
          postal_code: 20,
          notes: 5000,
        };

        const cleaned =
          typeof value === "string" ? value.trim() : null;

        if (cleaned && cleaned.length > limits[field]) {
          return response(
            { success: false, error: `${field} is too long.` },
            400
          );
        }

        updates[field] = cleaned || null;
      }
    }

    if (
      Object.prototype.hasOwnProperty.call(updates, "full_name") &&
      !updates.full_name
    ) {
      return response(
        { success: false, error: "Client name cannot be empty." },
        400
      );
    }

    if (
      updates.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)
    ) {
      return response(
        { success: false, error: "Enter a valid email address." },
        400
      );
    }

    if (Object.prototype.hasOwnProperty.call(body, "client_status")) {
      if (!isClientArchiveStatus(body.client_status)) {
        return response(
          { success: false, error: "Choose a valid client status." },
          400
        );
      }

      if (!canManageClientArchive(access.membership.role)) {
        return response(
          {
            success: false,
            error: "Only studio owners and admins can archive clients.",
          },
          403
        );
      }

      updates.client_status = body.client_status;
    }

    if (Object.keys(updates).length === 0) {
      return response(
        { success: false, error: "No valid fields provided." },
        400
      );
    }

    updates.updated_at = new Date().toISOString();

    const { data: client, error } = await access.supabase
      .from("clients")
      .update(updates)
      .eq("id", clientId)
      .eq("studio_id", studioId)
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("Client update error:", error);

      return response(
        { success: false, error: "Unable to update client." },
        500
      );
    }

    if (!client) {
      return response(
        { success: false, error: "Client not found." },
        404
      );
    }

    return response({
      success: true,
      message: "Client updated successfully.",
      client,
    });
  } catch (error) {
    console.error("Client PATCH error:", error);

    return response(
      { success: false, error: "Invalid request or server error." },
      400
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { clientId } = await context.params;
    const studioId = request.nextUrl.searchParams.get("studioId");

    if (
      !UUID_REGEX.test(clientId) ||
      !studioId ||
      !UUID_REGEX.test(studioId)
    ) {
      return response(
        { success: false, error: "Invalid client or studio ID." },
        400
      );
    }

    const access = await authorize(studioId);

    if (
      access.error ||
      !access.user ||
      !access.membership
    ) {
      return response(
        { success: false, error: access.error ?? "Unauthorized." },
        access.status
      );
    }

    if (
      !["owner", "admin"].includes(access.membership.role)
    ) {
      return response(
        {
          success: false,
          error: "Only studio owners and admins can delete clients.",
        },
        403
      );
    }

    const { data: client, error } = await access.supabase
      .from("clients")
      .delete()
      .eq("id", clientId)
      .eq("studio_id", studioId)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Client deletion error:", error);

      return response(
        {
          success: false,
          error: "Unable to delete client. Check whether linked records prevent deletion.",
        },
        500
      );
    }

    if (!client) {
      return response(
        { success: false, error: "Client not found." },
        404
      );
    }

    return response({
      success: true,
      message: "Client deleted successfully.",
      clientId: client.id,
    });
  } catch (error) {
    console.error("Client DELETE error:", error);

    return response(
      { success: false, error: "Internal server error." },
      500
    );
  }
}
