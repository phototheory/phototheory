
"use client";

import { useCallback, useEffect, useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

type Client = {
  shareId: string;
  recipientName: string | null;
  recipientEmail: string | null;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  lastAccessedAt: string | null;
  permissions: {
    allowDownload: boolean;
    allowFavorites: boolean;
    allowComments: boolean;
  };
  engagement: {
    galleryViews: number;
    photoViews: number;
    favorites: number;
    comments: number;
    downloads: number;
    uniqueVisitors: number;
    totalInteractions: number;
    lastActivityAt: string | null;
  };
};

type ReportResponse = {
  success: boolean;
  error?: string;
  period?: number;
  totals?: {
    totalClients: number;
    galleryViews: number;
    photoViews: number;
    favorites: number;
    comments: number;
    downloads: number;
    totalInteractions: number;
  };
  clients?: Client[];
};

type Props = {
  galleryId: string;
};

const emptyTotals = {
  totalClients: 0,
  galleryViews: 0,
  photoViews: 0,
  favorites: 0,
  comments: 0,
  downloads: 0,
  totalInteractions: 0,
};

function formatDate(value: string | null) {
  if (!value) return "No activity yet";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function statusLabel(status: string) {
  switch (status) {
    case "active":
      return "Active";
    case "revoked":
      return "Revoked";
    case "expired":
      return "Expired";
    default:
      return status;
  }
}

function escapeCSV(value: unknown) {
  let text = String(value ?? "");

  // Prevent spreadsheet formula injection.
  if (/^[\s]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function formatFileDate() {
  return new Date().toISOString().slice(0, 10);
}

export default function ClientEngagementReport({
  galleryId,
}: Props) {
  const [days, setDays] = useState(30);
  const [clients, setClients] = useState<Client[]>([]);
  const [totals, setTotals] = useState(emptyTotals);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/galleries/${encodeURIComponent(galleryId)}/clients?days=${days}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

      const result: ReportResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to load client engagement."
        );
      }

      setClients(result.clients ?? []);
      setTotals(result.totals ?? emptyTotals);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load client engagement."
      );
    } finally {
      setLoading(false);
    }
  }, [galleryId, days]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const exportCSV = () => {
    if (loading || clients.length === 0) return;

    const headers = [
      "Recipient Name",
      "Recipient Email",
      "Share Status",
      "Gallery Views",
      "Photo Views",
      "Favorites",
      "Comments",
      "Downloads",
      "Unique Visitors",
      "Total Interactions",
      "Last Activity",
      "Last Accessed",
      "Share Created",
      "Expiry",
      "Downloads Allowed",
      "Favorites Allowed",
      "Comments Allowed",
    ];

    const rows = clients.map((client) => [
      client.recipientName || "Unnamed recipient",
      client.recipientEmail || "",
      statusLabel(client.status),
      client.engagement.galleryViews,
      client.engagement.photoViews,
      client.engagement.favorites,
      client.engagement.comments,
      client.engagement.downloads,
      client.engagement.uniqueVisitors,
      client.engagement.totalInteractions,
      formatDate(client.engagement.lastActivityAt),
      formatDate(client.lastAccessedAt),
      formatDate(client.createdAt),
      client.expiresAt ? formatDate(client.expiresAt) : "No expiry",
      client.permissions.allowDownload ? "Yes" : "No",
      client.permissions.allowFavorites ? "Yes" : "No",
      client.permissions.allowComments ? "Yes" : "No",
    ]);

    const csvContent = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) => row.map(escapeCSV).join(",")),
    ].join("\r\n");

    const blob = new Blob(
      ["\uFEFF", csvContent],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `phototheory-client-engagement-${days}-days-${formatFileDate()}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportPDF = () => {
    if (loading || clients.length === 0) return;

    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
    });

    const pageWidth = doc.internal.pageSize.getWidth();

    // Header
    doc.setFillColor(23, 23, 23);
    doc.rect(0, 0, pageWidth, 35, "F");

    doc.setTextColor(245, 242, 236);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);
    doc.text("PHOTOTHEORY", 14, 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(
      "PHOTOGRAPHY, INTELLIGENTLY CONNECTED.",
      14,
      23
    );

    doc.setTextColor(185, 164, 134);
    doc.setFontSize(9);
    doc.text("CLIENT ENGAGEMENT REPORT", pageWidth - 14, 16, {
      align: "right",
    });

    doc.setTextColor(245, 242, 236);
    doc.setFontSize(8);
    doc.text(
      `Reporting period: ${days} days`,
      pageWidth - 14,
      23,
      { align: "right" }
    );

    // Report information
    doc.setTextColor(23, 23, 23);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Engagement overview", 14, 47);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(119, 118, 111);

    doc.text(
      `Generated: ${new Date().toLocaleString()}`,
      14,
      54
    );

    const summaryRows = [
      ["Shared with", totals.totalClients.toString()],
      ["Gallery views", totals.galleryViews.toString()],
      ["Photo views", totals.photoViews.toString()],
      ["Favorites", totals.favorites.toString()],
      ["Comments", totals.comments.toString()],
      ["Downloads", totals.downloads.toString()],
      ["Total interactions", totals.totalInteractions.toString()],
    ];

    autoTable(doc, {
      startY: 60,
      head: [["Metric", "Recorded value"]],
      body: summaryRows,
      theme: "grid",
      margin: { left: 14, right: 14 },
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 3,
        textColor: [50, 50, 50],
        lineColor: [225, 222, 216],
      },
      headStyles: {
        fillColor: [52, 72, 59],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      columnStyles: {
        0: { cellWidth: 75 },
        1: { cellWidth: 45 },
      },
    });

    const tableStartY =
      (doc as jsPDF & {
        lastAutoTable?: { finalY: number };
      }).lastAutoTable?.finalY ?? 100;

    doc.setTextColor(23, 23, 23);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Shared gallery recipients", 14, tableStartY + 13);

    const recipientRows = clients.map((client) => [
      client.recipientName?.trim() || "Unnamed recipient",
      client.recipientEmail || "No email",
      statusLabel(client.status),
      client.engagement.galleryViews.toString(),
      client.engagement.photoViews.toString(),
      client.engagement.favorites.toString(),
      client.engagement.comments.toString(),
      client.engagement.downloads.toString(),
      client.engagement.uniqueVisitors.toString(),
      client.engagement.totalInteractions.toString(),
      formatDate(client.engagement.lastActivityAt),
      client.expiresAt ? formatDate(client.expiresAt) : "No expiry",
    ]);

    autoTable(doc, {
      startY: tableStartY + 19,
      head: [[
        "Recipient",
        "Email",
        "Status",
        "Gallery",
        "Photos",
        "Favorites",
        "Comments",
        "Downloads",
        "Visitors",
        "Interactions",
        "Last activity",
        "Expiry",
      ]],
      body: recipientRows,
      theme: "grid",
      margin: {
        left: 10,
        right: 10,
        bottom: 18,
      },
      styles: {
        font: "helvetica",
        fontSize: 6.5,
        cellPadding: 2.5,
        overflow: "linebreak",
        textColor: [50, 50, 50],
        lineColor: [225, 222, 216],
      },
      headStyles: {
        fillColor: [52, 72, 59],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: [248, 246, 242],
      },
      didDrawPage: () => {
        const pageHeight = doc.internal.pageSize.getHeight();

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(140, 135, 125);

        doc.text(
          "PHOTOTHEORY | Confidential client engagement report",
          14,
          pageHeight - 8
        );

        doc.text(
          `Page ${doc.getCurrentPageInfo().pageNumber}`,
          pageWidth - 14,
          pageHeight - 8,
          { align: "right" }
        );
      },
    });

    // Anonymous visitor disclosure
    const finalY =
      (doc as jsPDF & {
        lastAutoTable?: { finalY: number };
      }).lastAutoTable?.finalY ?? 180;

    if (finalY + 15 < doc.internal.pageSize.getHeight() - 15) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7);
      doc.setTextColor(140, 135, 125);

      doc.text(
        "Visitor counts use anonymous browser identifiers and do not verify individual identities. Metrics represent recorded events during the selected reporting period.",
        14,
        finalY + 10,
        { maxWidth: pageWidth - 28 }
      );
    }

    doc.save(
      `phototheory-client-engagement-${days}-days-${formatFileDate()}.pdf`
    );
  };

  const summaryCards = [
    {
      label: "SHARED WITH",
      value: totals.totalClients,
      description: "Gallery share links",
    },
    {
      label: "GALLERY VIEWS",
      value: totals.galleryViews,
      description: "Gallery openings",
    },
    {
      label: "PHOTO VIEWS",
      value: totals.photoViews,
      description: "Photographs opened",
    },
    {
      label: "FAVORITES",
      value: totals.favorites,
      description: "Favorites added",
    },
    {
      label: "COMMENTS",
      value: totals.comments,
      description: "Comments submitted",
    },
    {
      label: "DOWNLOADS",
      value: totals.downloads,
      description: "Download requests",
    },
  ];

  return (
    <section className="mt-10 border-t border-black/10 pt-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-[10px] tracking-[0.25em] text-[#B9A486]">
            CLIENT INSIGHTS
          </p>

          <h2 className="mt-3 text-2xl font-medium text-[#171717]">
            Client engagement
          </h2>

          <p className="mt-2 text-sm text-[#77766F]">
            Understand how recipients interact with their shared gallery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setDays(value)}
              aria-pressed={days === value}
              className={`border px-4 py-2 text-[10px] tracking-wider transition ${
                days === value
                  ? "border-[#171717] bg-[#171717] text-white"
                  : "border-black/15 bg-white text-[#77766F] hover:border-black"
              }`}
            >
              {value} DAYS
            </button>
          ))}

          <button
            type="button"
            onClick={exportCSV}
            disabled={loading || clients.length === 0}
            className="border border-[#34483B] px-4 py-2 text-[10px] tracking-wider text-[#34483B] transition hover:bg-[#34483B] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            EXPORT CSV
          </button>

          <button
            type="button"
            onClick={exportPDF}
            disabled={loading || clients.length === 0}
            className="border border-[#B9A486] bg-[#B9A486] px-4 py-2 text-[10px] tracking-wider text-white transition hover:bg-[#9F896C] disabled:cursor-not-allowed disabled:opacity-40"
          >
            DOWNLOAD PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-8 border border-red-200 bg-white p-5">
          <p className="text-sm text-red-700">{error}</p>

          <button
            type="button"
            onClick={() => void loadReport()}
            className="mt-3 text-xs underline"
          >
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <div className="mt-8 flex min-h-40 items-center justify-center border border-black/10 bg-white">
          <p className="text-xs tracking-[0.2em] text-[#77766F]">
            LOADING CLIENT REPORT...
          </p>
        </div>
      ) : !error ? (
        <>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {summaryCards.map((card) => (
              <div
                key={card.label}
                className="border border-black/10 bg-white p-6"
              >
                <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
                  {card.label}
                </p>

                <p className="mt-4 text-3xl font-medium tabular-nums text-[#171717]">
                  {card.value.toLocaleString()}
                </p>

                <p className="mt-2 text-xs text-[#99958C]">
                  {card.description}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 border border-black/10 bg-white p-6">
            <p className="text-[10px] tracking-[0.18em] text-[#77766F]">
              TOTAL CLIENT INTERACTIONS
            </p>

            <p className="mt-4 text-3xl font-medium tabular-nums text-[#171717]">
              {totals.totalInteractions.toLocaleString()}
            </p>

            <p className="mt-2 text-xs text-[#99958C]">
              Recorded interactions across all share links in this period
            </p>
          </div>

          <div className="mt-10 border border-black/10 bg-white">
            <div className="border-b border-black/10 px-6 py-5">
              <h3 className="text-lg font-medium text-[#171717]">
                Shared gallery recipients
              </h3>

              <p className="mt-1 text-xs text-[#77766F]">
                Engagement grouped by individual share link.
              </p>
            </div>

            {clients.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm text-[#77766F]">
                  No gallery shares have been created yet.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/5">
                {clients.map((client) => (
                  <article
                    key={client.shareId}
                    className="px-6 py-7"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h4 className="truncate text-base font-medium text-[#171717]">
                          {client.recipientName?.trim() ||
                            "Unnamed recipient"}
                        </h4>

                        <p className="mt-1 break-all text-xs text-[#77766F]">
                          {client.recipientEmail || "No email provided"}
                        </p>
                      </div>

                      <span
                        className={`border px-3 py-1 text-[9px] tracking-wider ${
                          client.status === "active"
                            ? "border-[#34483B]/30 text-[#34483B]"
                            : "border-black/15 text-[#77766F]"
                        }`}
                      >
                        {statusLabel(client.status).toUpperCase()}
                      </span>
                    </div>

                    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
                      {[
                        {
                          label: "GALLERY VIEWS",
                          value: client.engagement.galleryViews,
                        },
                        {
                          label: "PHOTO VIEWS",
                          value: client.engagement.photoViews,
                        },
                        {
                          label: "FAVORITES",
                          value: client.engagement.favorites,
                        },
                        {
                          label: "COMMENTS",
                          value: client.engagement.comments,
                        },
                        {
                          label: "DOWNLOADS",
                          value: client.engagement.downloads,
                        },
                        {
                          label: "VISITORS",
                          value: client.engagement.uniqueVisitors,
                        },
                        {
                          label: "INTERACTIONS",
                          value: client.engagement.totalInteractions,
                        },
                      ].map((metric) => (
                        <div key={metric.label}>
                          <p className="text-[9px] tracking-wider text-[#99958C]">
                            {metric.label}
                          </p>

                          <p className="mt-2 text-xl font-medium tabular-nums text-[#171717]">
                            {metric.value.toLocaleString()}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3 border-t border-black/5 pt-5">
                      <div>
                        <p className="text-[9px] tracking-wider text-[#99958C]">
                          LAST ACTIVITY
                        </p>

                        <p className="mt-1 text-xs text-[#77766F]">
                          {formatDate(client.engagement.lastActivityAt)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[9px] tracking-wider text-[#99958C]">
                          LAST ACCESSED
                        </p>

                        <p className="mt-1 text-xs text-[#77766F]">
                          {formatDate(client.lastAccessedAt)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[9px] tracking-wider text-[#99958C]">
                          SHARE CREATED
                        </p>

                        <p className="mt-1 text-xs text-[#77766F]">
                          {formatDate(client.createdAt)}
                        </p>
                      </div>

                      <div>
                        <p className="text-[9px] tracking-wider text-[#99958C]">
                          EXPIRY
                        </p>

                        <p className="mt-1 text-xs text-[#77766F]">
                          {client.expiresAt
                            ? formatDate(client.expiresAt)
                            : "No expiry"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap gap-4 border-t border-black/5 pt-4">
                      <span className="text-[10px] text-[#77766F]">
                        Downloads: {client.permissions.allowDownload ? "Allowed" : "Disabled"}
                      </span>

                      <span className="text-[10px] text-[#77766F]">
                        Favorites: {client.permissions.allowFavorites ? "Allowed" : "Disabled"}
                      </span>

                      <span className="text-[10px] text-[#77766F]">
                        Comments: {client.permissions.allowComments ? "Allowed" : "Disabled"}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          <p className="mt-4 text-[10px] leading-5 text-[#99958C]">
            Visitor counts are based on anonymous browser identifiers.
            They do not verify individual identities. Engagement metrics
            represent recorded events during the selected reporting period.
          </p>
        </>
      ) : null}
    </section>
  );
}
