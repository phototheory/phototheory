
"use client";

import Link from "next/link";
import {
  canManageClientArchive,
  matchesClientListFilter,
  type ClientListFilter,
} from "@/lib/clients/status";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

type Client = {
  id: string;
  studio_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  address_line: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postal_code: string | null;
  notes: string | null;
  client_status?: string | null;
  created_at: string;
  updated_at: string;
};

type Project = {
  id: string;
  studio_id: string;
  name: string;
  client_id: string | null;
  client_name: string | null;
  event_type: string;
  event_date: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};

type ClientForm = {
  full_name: string;
  email: string;
  phone: string;
  company_name: string;
  address_line: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
  notes: string;
};

type Props = {
  studioId: string;
  role: string;
};

const EMPTY_FORM: ClientForm = {
  full_name: "",
  email: "",
  phone: "",
  company_name: "",
  address_line: "",
  city: "",
  state: "",
  country: "",
  postal_code: "",
  notes: "",
};

const FIELDS: {
  name: keyof ClientForm;
  label: string;
  placeholder: string;
  type?: string;
}[] = [
  {
    name: "full_name",
    label: "Full name",
    placeholder: "Client name",
  },
  {
    name: "email",
    label: "Email",
    placeholder: "client@example.com",
    type: "email",
  },
  {
    name: "phone",
    label: "Phone",
    placeholder: "+91 98765 43210",
  },
  {
    name: "company_name",
    label: "Company",
    placeholder: "Company name",
  },
  {
    name: "address_line",
    label: "Address",
    placeholder: "Street address",
  },
  {
    name: "city",
    label: "City",
    placeholder: "City",
  },
  {
    name: "state",
    label: "State",
    placeholder: "State",
  },
  {
    name: "country",
    label: "Country",
    placeholder: "Country",
  },
  {
    name: "postal_code",
    label: "Postal code",
    placeholder: "Postal code",
  },
];

function formatDate(date: string | null) {
  if (!date) return "No event date";

  const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) {
    return "Invalid date";
  }

  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatEventType(value: string) {
  return value.replaceAll("_", " ");
}

function formatClientStatus(status: string | null | undefined) {
  if (!status) return "Active";

  return status
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ClientsWorkspace({
  studioId,
  role,
}: Props) {
  const [clients, setClients] = useState<Client[]>([]);
  const [totalClientCount, setTotalClientCount] = useState(0);
  const [clientPage, setClientPage] = useState(0);
  const [clientsHaveMore, setClientsHaveMore] = useState(false);
  const [loadingMoreClients, setLoadingMoreClients] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ClientListFilter>("all");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);

  const [form, setForm] = useState<ClientForm>(EMPTY_FORM);

  const [selectedClient, setSelectedClient] =
    useState<Client | null>(null);

  const [clientProjects, setClientProjects] = useState<Project[]>([]);
  const [clientProjectCount, setClientProjectCount] = useState(0);
  const [clientProjectsPage, setClientProjectsPage] = useState(0);
  const [clientProjectsHaveMore, setClientProjectsHaveMore] = useState(false);
  const [loadingMoreClientProjects, setLoadingMoreClientProjects] = useState(false);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState("");
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [deletingClientId, setDeletingClientId] = useState<string | null>(null);

  const canCreate = ["owner", "admin", "photographer"].includes(role);
  const canEdit = canCreate;
  const canDelete = role === "owner" || role === "admin";
  const canArchive = canManageClientArchive(role);

  const fetchClients = useCallback(async (page = 0) => {
    const response = await fetch(
      `/api/clients?studioId=${encodeURIComponent(studioId)}&page=${page}`,
      { cache: "no-store" }
    );

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Unable to load clients.");
    }

    const nextClients = (Array.isArray(data.clients) ? data.clients : []) as Client[];
    return {
      clients: nextClients,
      count: Number.isSafeInteger(data.count) ? data.count as number : nextClients.length,
      page: Number.isSafeInteger(data.page) ? data.page as number : page,
      hasMore: data.hasMore === true,
    };
  }, [studioId]);

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await fetchClients(0);
      setClients(result.clients);
      setTotalClientCount(result.count);
      setClientPage(result.page);
      setClientsHaveMore(result.hasMore);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load clients."
      );
    } finally {
      setLoading(false);
    }
  }, [fetchClients]);

  useEffect(() => {
    let active = true;

    async function loadInitialClients() {
      try {
        const result = await fetchClients(0);
        if (!active) return;
        setError("");
        setClients(result.clients);
        setTotalClientCount(result.count);
        setClientPage(result.page);
        setClientsHaveMore(result.hasMore);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load clients."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialClients();
    return () => {
      active = false;
    };
  }, [fetchClients]);

  const loadMoreClients = useCallback(async () => {
    if (!clientsHaveMore || loadingMoreClients) return;

    setLoadingMoreClients(true);
    setError("");

    try {
      const result = await fetchClients(clientPage + 1);
      setClients((current) => [...current, ...result.clients]);
      setTotalClientCount(result.count);
      setClientPage(result.page);
      setClientsHaveMore(result.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more clients.");
    } finally {
      setLoadingMoreClients(false);
    }
  }, [clientPage, clientsHaveMore, fetchClients, loadingMoreClients]);

  const filteredClients = useMemo(() => {
    const term = search.trim().toLowerCase();

    return clients.filter((client) =>
      matchesClientListFilter(client.client_status, statusFilter) &&
      (!term ||
        [
          client.full_name,
          client.email,
          client.phone,
          client.company_name,
          client.city,
          client.state,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term)))
    );
  }, [clients, search, statusFilter]);

  function openCreateModal() {
    if (!canCreate) return;

    setEditingClient(null);
    setForm(EMPTY_FORM);
    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function openEditModal(client: Client) {
    if (!canEdit) return;

    setEditingClient(client);

    setForm({
      full_name: client.full_name || "",
      email: client.email || "",
      phone: client.phone || "",
      company_name: client.company_name || "",
      address_line: client.address_line || "",
      city: client.city || "",
      state: client.state || "",
      country: client.country || "",
      postal_code: client.postal_code || "",
      notes: client.notes || "",
    });

    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function updateField(
    name: keyof ClientForm,
    value: string
  ) {
    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if ((editingClient && !canEdit) || (!editingClient && !canCreate)) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    if (!form.full_name.trim()) {
      setError("Please enter the client's full name.");
      setSaving(false);
      return;
    }

    try {
      const isEditing = Boolean(editingClient);

      const url = isEditing
        ? `/api/clients/${editingClient!.id}?studioId=${encodeURIComponent(studioId)}`
        : "/api/clients";

      const payload = Object.fromEntries(
        Object.entries(form).map(([key, value]) => [
          key,
          value.trim() || null,
        ])
      );

      const response = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          isEditing
            ? payload
            : {
                ...payload,
                studioId,
              }
        ),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to save this client."
        );
      }

      setModalOpen(false);
      setEditingClient(null);
      setForm(EMPTY_FORM);

      setNotice(
        isEditing
          ? "Client updated successfully."
          : "Client created successfully."
      );

      await loadClients();

      if (selectedClient && data.client) {
        setSelectedClient((current) =>
          current?.id === data.client.id
            ? data.client
            : current
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save this client."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(client: Client) {
    if (!canDelete || deletingClientId || updatingStatusId) return;

    const confirmed = window.confirm(
      `Delete ${client.full_name}? This action cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingClientId(client.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/clients/${client.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to delete this client."
        );
      }

      if (selectedClient?.id === client.id) {
        setSelectedClient(null);
        setClientProjects([]);
        setClientProjectCount(0);
        setClientProjectsHaveMore(false);
      }

      setNotice("Client deleted successfully.");

      await loadClients();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to delete this client."
      );
    } finally {
      setDeletingClientId(null);
    }
  }

  async function toggleClientArchive(client: Client) {
    if (!canArchive || updatingStatusId || deletingClientId) return;

    const nextStatus =
      client.client_status === "archived" ? "active" : "archived";

    setUpdatingStatusId(client.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/clients/${client.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_status: nextStatus }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update client status.");
      }

      if (data.client) {
        setClients((current) =>
          current.map((item) =>
            item.id === client.id ? data.client : item
          )
        );
      } else {
        await loadClients();
      }

      setNotice(
        nextStatus === "archived"
          ? `${client.full_name} was moved to the archive.`
          : `${client.full_name} was restored to current clients.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update client status."
      );
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function openClientProjects(client: Client) {
    setSelectedClient(client);
    setClientProjects([]);
    setClientProjectCount(0);
    setClientProjectsPage(0);
    setClientProjectsHaveMore(false);
    setProjectsError("");
    setProjectsLoading(true);

    try {
      const response = await fetch(
        `/api/projects?studioId=${encodeURIComponent(studioId)}&clientId=${encodeURIComponent(client.id)}`,
        {
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "Unable to load project history."
        );
      }

      const projects: Project[] = Array.isArray(data.projects)
        ? data.projects
        : [];

      setClientProjects(projects);
      setClientProjectCount(
        Number.isSafeInteger(data.count) ? data.count : projects.length
      );
      setClientProjectsPage(Number.isSafeInteger(data.page) ? data.page : 0);
      setClientProjectsHaveMore(data.hasMore === true);
    } catch (err) {
      setProjectsError(
        err instanceof Error
          ? err.message
          : "Unable to load project history."
      );
    } finally {
      setProjectsLoading(false);
    }
  }

  const loadMoreClientProjects = useCallback(async () => {
    if (!selectedClient || !clientProjectsHaveMore || loadingMoreClientProjects) {
      return;
    }

    setLoadingMoreClientProjects(true);
    setProjectsError("");
    try {
      const response = await fetch(
        `/api/projects?studioId=${encodeURIComponent(studioId)}&clientId=${encodeURIComponent(selectedClient.id)}&page=${clientProjectsPage + 1}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to load more project history.");
      }

      const nextProjects: Project[] = Array.isArray(data.projects)
        ? data.projects
        : [];
      setClientProjects((current) => [...current, ...nextProjects]);
      setClientProjectCount(
        Number.isSafeInteger(data.count) ? data.count : clientProjectCount
      );
      setClientProjectsPage(
        Number.isSafeInteger(data.page) ? data.page : clientProjectsPage + 1
      );
      setClientProjectsHaveMore(data.hasMore === true);
    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : "Unable to load more project history."
      );
    } finally {
      setLoadingMoreClientProjects(false);
    }
  }, [clientProjectCount, clientProjectsHaveMore, clientProjectsPage, loadingMoreClientProjects, selectedClient, studioId]);

  function closeProjectHistory() {
    setSelectedClient(null);
    setClientProjects([]);
    setClientProjectCount(0);
    setClientProjectsHaveMore(false);
    setProjectsError("");
  }

  return (
    <main className="min-h-screen bg-[#F5F2EC] px-4 py-8 text-[#171717] sm:px-8">
      <div className="mx-auto max-w-7xl">
        {/* Header */}
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[#8A7964]">
              PHOTOTHEORY / WORKSPACE
            </p>

            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              Clients
            </h1>

            <p className="mt-2 text-sm text-[#77766F]">
              Keep client details organized in one place.
            </p>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-xl bg-[#34483B] px-5 py-3 text-sm font-medium text-white transition hover:bg-[#26382E]"
            >
              + Add client
            </button>
          )}
        </div>

        {/* Statistics */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-[#E3DED4] bg-white p-5">
            <p className="text-sm text-[#77766F]">
              Total clients
            </p>

            <p className="mt-2 text-3xl font-semibold">
              {totalClientCount}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E3DED4] bg-white p-5">
            <p className="text-sm text-[#77766F]">
              Workspace access
            </p>

            <p className="mt-2 text-lg font-semibold capitalize">
              {role}
            </p>
          </div>
        </div>

        {/* Client Directory */}
        <section className="mt-8 rounded-2xl border border-[#E3DED4] bg-white p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold">
                Client directory
              </h2>

              <p className="mt-1 text-sm text-[#77766F]">
                {filteredClients.length}{" "}
                {filteredClients.length === 1
                  ? "client"
                  : "clients"}{" "}
                shown from {clients.length} loaded
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 sm:max-w-md sm:flex-row">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search clients..."
                aria-label="Search clients"
                className="w-full rounded-xl border border-[#DED9CF] bg-[#FCFBF8] px-4 py-3 text-sm outline-none transition focus:border-[#B9A486]"
              />
              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as ClientListFilter)
                }
                aria-label="Filter clients by archive status"
                className="rounded-xl border border-[#DED9CF] bg-[#FCFBF8] px-4 py-3 text-sm outline-none transition focus:border-[#B9A486]"
              >
                <option value="all">All clients</option>
                <option value="current">Current</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {notice && (
            <p className="mt-4 rounded-xl bg-[#EDF3ED] px-4 py-3 text-sm text-[#34483B]">
              {notice}
            </p>
          )}

          {error && !modalOpen && (
            <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}

          {loading ? (
            <div className="py-16 text-center text-sm text-[#77766F]">
              Loading clients...
            </div>
          ) : filteredClients.length === 0 ? (
            <div className="py-16 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F2EC] text-2xl">
                ♙
              </div>

              <h3 className="mt-4 font-semibold">
                {search
                  ? "No matching clients"
                  : statusFilter === "archived"
                    ? "No archived clients"
                    : statusFilter === "current"
                      ? "No current clients"
                      : "No clients yet"}
              </h3>

              <p className="mx-auto mt-2 max-w-sm text-sm text-[#77766F]">
                {search || statusFilter !== "all"
                  ? "Adjust your search or archive filter to see other clients."
                  : "Add your first client to start building your studio directory."}
              </p>

              {!search && statusFilter === "all" && canCreate && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="mt-5 rounded-xl border border-[#34483B] px-5 py-2.5 text-sm font-medium text-[#34483B] hover:bg-[#F5F2EC]"
                >
                  Add your first client
                </button>
              )}
            </div>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAE6DE] text-xs uppercase tracking-wider text-[#8A887F]">
                    <th className="px-3 py-4 font-medium">
                      Client
                    </th>

                    <th className="px-3 py-4 font-medium">
                      Contact
                    </th>

                    <th className="px-3 py-4 font-medium">
                      Location
                    </th>

                    <th className="px-3 py-4 font-medium">
                      Status
                    </th>

                    <th className="px-3 py-4 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {filteredClients.map((client) => (
                    <tr
                      key={client.id}
                      className="border-b border-[#F0EDE7] last:border-0"
                    >
                      <td className="px-3 py-4">
                        <Link
                          href={`/dashboard/clients/${client.id}`}
                          className="font-medium text-[#25251F] underline-offset-4 hover:text-[#34483B] hover:underline"
                        >
                          {client.full_name}
                        </Link>

                        {client.company_name && (
                          <p className="mt-1 text-xs text-[#77766F]">
                            {client.company_name}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-4">
                        <p>{client.email || "No email"}</p>

                        <p className="mt-1 text-xs text-[#77766F]">
                          {client.phone || "No phone"}
                        </p>
                      </td>

                      <td className="px-3 py-4 text-[#77766F]">
                        {[
                          client.city,
                          client.state,
                        ]
                          .filter(Boolean)
                          .join(", ") || "Not provided"}
                      </td>

                      <td className="px-3 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                            client.client_status === "archived"
                              ? "bg-gray-100 text-gray-600"
                              : "bg-green-50 text-green-800"
                          }`}
                        >
                          {formatClientStatus(client.client_status)}
                        </span>
                      </td>

                      <td className="px-3 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void openClientProjects(client)
                            }
                            className="rounded-lg border border-[#34483B] px-3 py-2 text-xs font-medium text-[#34483B] hover:bg-[#F5F2EC]"
                          >
                            Projects
                          </button>

                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                openEditModal(client)
                              }
                              className="rounded-lg border border-[#DED9CF] px-3 py-2 text-xs font-medium hover:bg-[#F5F2EC]"
                            >
                              Edit
                            </button>
                          )}

                          {canArchive && (
                            <button
                              type="button"
                              onClick={() => void toggleClientArchive(client)}
                              disabled={
                                updatingStatusId !== null ||
                                deletingClientId !== null
                              }
                              aria-label={`${client.client_status === "archived" ? "Restore" : "Archive"} ${client.full_name}`}
                              className="rounded-lg border border-[#DED9CF] px-3 py-2 text-xs font-medium text-[#34483B] hover:bg-[#F5F2EC] disabled:cursor-wait disabled:opacity-50"
                            >
                              {updatingStatusId === client.id
                                ? "Saving..."
                                : client.client_status === "archived"
                                  ? "Restore"
                                  : "Archive"}
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDelete(client)
                              }
                              disabled={
                                deletingClientId !== null ||
                                updatingStatusId !== null
                              }
                              className="rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              {deletingClientId === client.id
                                ? "Deleting..."
                                : "Delete"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && (
            <div className="mt-5 flex flex-col items-start justify-between gap-3 border-t border-[#EAE6DE] pt-4 text-xs text-[#77766F] sm:flex-row sm:items-center">
              <p>
                Showing {clients.length} of {totalClientCount} clients. Search and archive filters apply to loaded clients.
              </p>
              {clientsHaveMore && (
                <button
                  type="button"
                  onClick={() => void loadMoreClients()}
                  disabled={loadingMoreClients}
                  className="rounded-xl border border-[#34483B] px-4 py-2 text-sm font-medium text-[#34483B] transition hover:bg-[#F5F2EC] disabled:cursor-wait disabled:opacity-60"
                >
                  {loadingMoreClients ? "Loading..." : "Load more clients"}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Client Project History */}
        {selectedClient && (
          <section className="mt-8 rounded-2xl border border-[#E3DED4] bg-white p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8A7964]">
                  CLIENT PROJECT HISTORY
                </p>

                <h2 className="mt-2 text-2xl font-semibold">
                  {selectedClient.full_name}
                </h2>

                <p className="mt-1 text-sm text-[#77766F]">
                  {selectedClient.email || "No email provided"}
                </p>
              </div>

              <button
                type="button"
                onClick={closeProjectHistory}
                className="rounded-lg border border-[#DED9CF] px-4 py-2 text-sm hover:bg-[#F5F2EC]"
              >
                Close
              </button>
            </div>

            {projectsLoading ? (
              <div className="py-12 text-center text-sm text-[#77766F]">
                Loading project history...
              </div>
            ) : projectsError ? (
              <p className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">
                {projectsError}
              </p>
            ) : clientProjects.length === 0 ? (
              <div className="py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F5F2EC] text-xl">
                  ◇
                </div>

                <h3 className="mt-4 font-medium">
                  No linked projects yet
                </h3>

                <p className="mt-2 text-sm text-[#77766F]">
                  Projects assigned to this client will appear here.
                </p>

                <Link
                  href="/dashboard/projects"
                  className="mt-5 inline-flex rounded-xl bg-[#34483B] px-5 py-3 text-sm font-medium text-white hover:bg-[#26382E]"
                >
                  Open projects
                </Link>
              </div>
            ) : (
              <>
                <div className="mt-6 flex items-center justify-between">
                  <p className="text-sm text-[#77766F]">
                    Showing {clientProjects.length} of {clientProjectCount} linked{" "}
                    {clientProjectCount === 1
                      ? "project"
                      : "projects"}
                  </p>

                  <Link
                    href="/dashboard/projects"
                    className="text-xs font-medium text-[#34483B] underline underline-offset-4"
                  >
                    View all projects
                  </Link>
                </div>

                <div className="mt-4 space-y-3">
                  {clientProjects.map((project) => (
                    <div
                      key={project.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-[#EAE6DE] p-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <h3 className="font-medium">
                          {project.name}
                        </h3>

                        <p className="mt-1 text-xs capitalize text-[#77766F]">
                          {formatEventType(project.event_type)}
                        </p>

                        <p className="mt-2 text-xs text-[#77766F]">
                          {formatDate(project.event_date)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-full bg-[#F5F2EC] px-3 py-1.5 text-xs capitalize text-[#34483B]">
                          {project.status}
                        </span>

                        <Link
                          href="/dashboard/projects"
                          className="text-xs font-medium text-[#34483B] underline underline-offset-4"
                        >
                          Open projects
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            {clientProjectsHaveMore && (
              <button
                type="button"
                onClick={() => void loadMoreClientProjects()}
                disabled={loadingMoreClientProjects}
                className="mt-5 rounded-xl border border-[#34483B] px-4 py-2 text-sm font-medium text-[#34483B] disabled:cursor-wait disabled:opacity-60"
              >
                {loadingMoreClientProjects ? "Loading..." : "Load more projects"}
              </button>
            )}
          </section>
        )}
      </div>

      {/* Create / Edit Client Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4">
          <div className="my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8A7964]">
                  CLIENT DETAILS
                </p>

                <h2 className="mt-2 text-2xl font-semibold">
                  {editingClient
                    ? "Edit client"
                    : "Add a client"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-3 py-2 text-xl text-[#77766F] hover:bg-[#F5F2EC]"
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                {FIELDS.map((field) => (
                  <label
                    key={field.name}
                    className="block"
                  >
                    <span className="mb-2 block text-sm font-medium">
                      {field.label}

                      {field.name === "full_name" && (
                        <span className="text-red-600">
                          {" "}*
                        </span>
                      )}
                    </span>

                    <input
                      type={field.type || "text"}
                      value={form[field.name]}
                      onChange={(event) =>
                        updateField(
                          field.name,
                          event.target.value
                        )
                      }
                      placeholder={field.placeholder}
                      required={field.name === "full_name"}
                      className="w-full rounded-xl border border-[#DED9CF] bg-[#FCFBF8] px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                    />
                  </label>
                ))}
              </div>

              <label className="mt-4 block">
                <span className="mb-2 block text-sm font-medium">
                  Notes
                </span>

                <textarea
                  value={form.notes}
                  onChange={(event) =>
                    updateField("notes", event.target.value)
                  }
                  rows={3}
                  placeholder="Additional client information..."
                  className="w-full resize-y rounded-xl border border-[#DED9CF] bg-[#FCFBF8] px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
                />
              </label>

              {error && (
                <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </p>
              )}

              <div className="mt-6 flex flex-col-reverse justify-end gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="rounded-xl border border-[#DED9CF] px-5 py-3 text-sm font-medium hover:bg-[#F5F2EC] disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#34483B] px-5 py-3 text-sm font-medium text-white hover:bg-[#26382E] disabled:opacity-60"
                >
                  {saving
                    ? "Saving..."
                    : editingClient
                      ? "Save changes"
                      : "Create client"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
