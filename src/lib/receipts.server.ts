// Server-only 3-channel Receipt Engine:
// 1. Genuine %PDF-1.4 receipt generator
// 2. HTML/Text transactional email sender (Resend / Webhook)
// 3. Discord Bot DM embed dispatcher for payment receipts & 24h delivery confirmations
// Never import this file from client components.

import { sendFreeCityDiscordDm, type DiscordDmEmbed } from "./freecity-bot.server";
import {
  DELIVERY_SLA_NOTICE,
  type DeliveryOrderRecord,
  type DiscordDmDeliveryStatus,
  type EmailDeliveryStatus,
  type PaymentReceiptRecord,
} from "./topup-system";
import { formatPriceMinor, type SupportedCurrency } from "./payments";

function toAsciiPdfCurrency(amountMinor: number, currency: SupportedCurrency): string {
  const major = amountMinor / 100;
  const formattedNum = major.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formattedNum}`;
}

function escapePdfText(raw: string): string {
  const ascii = raw
    .replaceAll("₦", "NGN ")
    .replaceAll("GH₵", "GHS ")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replace(/[^\x20-\x7e]/g, "?");
  return ascii.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars = 76): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function generateReceiptPdfBuffer(receipt: PaymentReceiptRecord): Buffer {
  const lines: Array<{ y: number; size: number; bold?: boolean; text: string }> = [];
  let y = 746;

  const pushLine = (text: string, size = 10, bold = false, gap = 16) => {
    lines.push({ y, size, bold, text });
    y -= gap;
  };

  pushLine("FREE CITY ORGANIZATION", 18, true, 22);
  pushLine("OFFICIAL VERIFIED PAYMENT RECEIPT", 12, true, 24);
  pushLine(
    "--------------------------------------------------------------------------",
    10,
    false,
    18,
  );

  const rows: Array<[string, string]> = [
    ["Receipt ID", receipt.receiptId],
    ["Transaction Reference", receipt.paymentReference],
    ["Delivery Order ID", receipt.orderId],
    ["Free City Player ID", receipt.freeCityPlayerId || "Discord not linked at purchase"],
    ["Discord User ID", receipt.discordUserId || "Not linked"],
    ["In-Game Account ID", receipt.inGameAccountId],
    ["Member Email", receipt.memberEmail],
    ["Item Purchased", receipt.itemPurchased],
    ["Amount Paid", toAsciiPdfCurrency(receipt.amountMinor, receipt.currency)],
    ["Payment Method", receipt.paymentMethodLabel],
    ["Payment Status", receipt.paymentStatus],
    ["Delivery Status", receipt.deliveryStatus],
    ["Verified Timestamp", receipt.verifiedAt || receipt.issuedAt],
    ["24h Delivery Deadline", receipt.deliveryDeadline || "Starts upon verification"],
    ...(receipt.deliveredAt
      ? ([["Delivered Timestamp", receipt.deliveredAt]] as Array<[string, string]>)
      : []),
  ];

  for (const [label, value] of rows) {
    const wrapped = wrapText(value, 54);
    pushLine(
      `${label.padEnd(23, " ")}: ${wrapped[0] ?? ""}`,
      10,
      label === "Transaction Reference" || label === "Free City Player ID",
      16,
    );
    for (const extra of wrapped.slice(1)) {
      pushLine(`${" ".repeat(25)}${extra}`, 10, false, 15);
    }
  }

  y -= 8;
  pushLine(
    "--------------------------------------------------------------------------",
    10,
    false,
    18,
  );
  pushLine("IN-GAME DELIVERY NOTICE", 11, true, 16);
  for (const noticeLine of wrapText(receipt.deliveryNotice || DELIVERY_SLA_NOTICE, 74)) {
    pushLine(noticeLine, 10, false, 15);
  }
  y -= 8;
  pushLine("Issued electronically by Free City Organization Portal.", 9, false, 14);
  pushLine("Do not share private account credentials with third parties.", 9, false, 14);

  const ops: string[] = ["0.04 0.05 0.09 rg", "36 706 540 58 re f", "1 1 1 rg"];

  for (const item of lines) {
    const font = item.bold ? "/F2" : "/F1";
    const isHeader = item.y >= 716;
    const color = isHeader ? "0.98 0.98 1 rg" : "0.10 0.12 0.18 rg";
    ops.push(color);
    ops.push(`BT ${font} ${item.size} Tf 48 ${item.y} Td (${escapePdfText(item.text)}) Tj ET`);
  }

  const streamContent = `${ops.join("\n")}\n`;
  const streamByteLen = Buffer.byteLength(streamContent, "utf8");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "binary")];
  const offsets: number[] = [0];
  let cursor = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(obj, "utf8");
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i < offsets.length; i += 1) {
    xrefLines.push(`${String(offsets[i]!).padStart(10, "0")} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join("") + trailer, "utf8"));

  return Buffer.concat(chunks);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildReceiptEmailContent(receipt: PaymentReceiptRecord): {
  subject: string;
  html: string;
  text: string;
} {
  const formattedAmount =
    receipt.formattedAmount || formatPriceMinor(receipt.amountMinor, receipt.currency);
  const subject = `Free City Receipt ${receipt.paymentReference} — ${receipt.itemPurchased}`;

  const text = [
    "FREE CITY ORGANIZATION — PAYMENT SUCCESSFUL",
    "",
    `Receipt ID: ${receipt.receiptId}`,
    `Transaction Reference: ${receipt.paymentReference}`,
    `Order ID: ${receipt.orderId}`,
    `Free City Player ID: ${receipt.freeCityPlayerId || "Not linked"}`,
    `Discord ID: ${receipt.discordUserId || "Not linked"}`,
    `In-Game Account ID: ${receipt.inGameAccountId}`,
    `Item Purchased: ${receipt.itemPurchased}`,
    `Amount Paid: ${formattedAmount}`,
    `Payment Method: ${receipt.paymentMethodLabel}`,
    `Payment Status: ${receipt.paymentStatus}`,
    `Delivery Status: ${receipt.deliveryStatus}`,
    `Verified At: ${receipt.verifiedAt || receipt.issuedAt}`,
    `24-Hour Delivery Deadline: ${receipt.deliveryDeadline || "Within 24 hours"}`,
    "",
    `IN-GAME DELIVERY NOTICE: ${receipt.deliveryNotice || DELIVERY_SLA_NOTICE}`,
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#07080f;color:#f4f5ff;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#101322;border:1px solid #2b3252;border-radius:16px;padding:24px;">
      <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#38bdf8;font-weight:700;">Free City Organization</p>
      <h1 style="margin:0 0 12px;font-size:22px;color:#ffffff;">Payment Verified Receipt</h1>
      <p style="margin:0 0 20px;font-size:14px;color:#cbd5e1;line-height:1.5;">
        Thank you for your Free City purchase. Keep this reference for support and delivery tracking.
      </p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <tr><td style="padding:8px 0;color:#94a3b8;">Transaction Ref</td><td style="padding:8px 0;color:#ffffff;font-weight:700;text-align:right;">${escapeHtml(receipt.paymentReference)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Free City Player ID</td><td style="padding:8px 0;color:#38bdf8;font-weight:700;text-align:right;">${escapeHtml(receipt.freeCityPlayerId || "Not linked")}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">In-Game Account ID</td><td style="padding:8px 0;color:#ffffff;text-align:right;">${escapeHtml(receipt.inGameAccountId)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Item Purchased</td><td style="padding:8px 0;color:#ffffff;font-weight:700;text-align:right;">${escapeHtml(receipt.itemPurchased)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Amount Paid</td><td style="padding:8px 0;color:#34d399;font-weight:700;text-align:right;">${escapeHtml(formattedAmount)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Payment Method</td><td style="padding:8px 0;color:#ffffff;text-align:right;">${escapeHtml(receipt.paymentMethodLabel)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Payment Status</td><td style="padding:8px 0;color:#34d399;font-weight:700;text-align:right;">${escapeHtml(receipt.paymentStatus)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Delivery Status</td><td style="padding:8px 0;color:#fbbf24;font-weight:700;text-align:right;">${escapeHtml(receipt.deliveryStatus)}</td></tr>
        <tr><td style="padding:8px 0;color:#94a3b8;">Verified Time</td><td style="padding:8px 0;color:#ffffff;text-align:right;">${escapeHtml(receipt.verifiedAt || receipt.issuedAt)}</td></tr>
      </table>
      <div style="margin-top:20px;padding:14px;border-radius:10px;background:#172038;border:1px solid #38bdf855;font-size:13px;color:#e0f2fe;">
        <strong>IN-GAME DELIVERY NOTICE:</strong> ${escapeHtml(receipt.deliveryNotice || DELIVERY_SLA_NOTICE)}
      </div>
    </div>
  </body>
</html>`;

  return { subject, html, text };
}

export async function sendReceiptEmail(
  receipt: PaymentReceiptRecord,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: EmailDeliveryStatus; error?: string }> {
  if (!receipt.memberEmail) {
    return { ok: false, status: "failed", error: "Member email address is missing." };
  }

  const { subject, html, text } = buildReceiptEmailContent(receipt);
  const fromAddress =
    (process.env["EMAIL_FROM"] ?? "").trim() || "Free City Receipts <receipts@freecity.org>";
  const resendApiKey = (process.env["RESEND_API_KEY"] ?? "").trim();

  if (resendApiKey) {
    try {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [receipt.memberEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        return { ok: true, status: "sent" };
      }
      const errBody = await res.text().catch(() => "");
      return {
        ok: false,
        status: "failed",
        error: `Email provider returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 160)}` : ""}`,
      };
    } catch (err) {
      return {
        ok: false,
        status: "failed",
        error: err instanceof Error ? err.message : "Email send request failed.",
      };
    }
  }

  const webhookUrl = (process.env["EMAIL_WEBHOOK_URL"] ?? "").trim();
  if (webhookUrl) {
    try {
      const webhookSecret = (process.env["EMAIL_WEBHOOK_SECRET"] ?? "").trim();
      const res = await fetchImpl(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(webhookSecret ? { Authorization: `Bearer ${webhookSecret}` } : {}),
        },
        body: JSON.stringify({
          from: fromAddress,
          to: receipt.memberEmail,
          subject,
          html,
          text,
          receipt,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return { ok: true, status: "sent" };
      }
      return {
        ok: false,
        status: "failed",
        error: `Email webhook returned HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        status: "failed",
        error: err instanceof Error ? err.message : "Email webhook request failed.",
      };
    }
  }

  return {
    ok: false,
    status: "pending_config",
    error: "Server email transport (RESEND_API_KEY or EMAIL_WEBHOOK_URL) is not configured yet.",
  };
}

export function buildPaymentReceiptDiscordEmbed(receipt: PaymentReceiptRecord): DiscordDmEmbed {
  return {
    title: "PAYMENT SUCCESSFUL!",
    description:
      "Your Free City Organization payment has been verified and queued for in-game fulfillment.",
    color: 0x10b981,
    fields: [
      {
        name: "Free City Player ID",
        value: receipt.freeCityPlayerId || "Discord ID Linked",
        inline: true,
      },
      {
        name: "Transaction Reference",
        value: receipt.paymentReference,
        inline: true,
      },
      {
        name: "In-Game Account",
        value: receipt.inGameAccountId,
        inline: true,
      },
      {
        name: "Item Purchased",
        value: receipt.itemPurchased,
        inline: true,
      },
      {
        name: "Amount Paid",
        value: receipt.formattedAmount,
        inline: true,
      },
      {
        name: "Payment Method",
        value: receipt.paymentMethodLabel,
        inline: true,
      },
      {
        name: "Timestamp",
        value: receipt.verifiedAt || receipt.issuedAt,
        inline: true,
      },
      {
        name: "Payment Status",
        value: receipt.paymentStatus,
        inline: true,
      },
      {
        name: "IN-GAME DELIVERY NOTICE",
        value: receipt.deliveryNotice || DELIVERY_SLA_NOTICE,
        inline: false,
      },
    ],
    footer: { text: `Free City Receipt ${receipt.receiptId} • Order ${receipt.orderId}` },
    timestamp: receipt.verifiedAt || receipt.issuedAt,
  };
}

export function buildOrderDeliveredDiscordEmbed(order: DeliveryOrderRecord): DiscordDmEmbed {
  return {
    title: "YOUR IN-GAME ORDER HAS BEEN DELIVERED!",
    description:
      "Our Free City administration team has completed in-game delivery for your verified order.",
    color: 0x22c55e,
    fields: [
      {
        name: "Transaction Reference",
        value: order.paymentReference,
        inline: true,
      },
      {
        name: "Free City Player ID",
        value: order.freeCityPlayerId || "Linked Account",
        inline: true,
      },
      {
        name: "In-Game Account",
        value: order.inGameAccountId,
        inline: true,
      },
      {
        name: "Purchased Items",
        value: order.purchasedItems,
        inline: true,
      },
      {
        name: "Delivery Status",
        value: "COMPLETED",
        inline: true,
      },
      {
        name: "Delivered Timestamp",
        value: order.deliveredAt || new Date().toISOString(),
        inline: true,
      },
      ...(order.deliveryEvidence
        ? [{ name: "Fulfillment Note", value: order.deliveryEvidence, inline: false }]
        : []),
    ],
    footer: { text: `Free City Order ${order.orderId}` },
    timestamp: order.deliveredAt || new Date().toISOString(),
  };
}

export async function sendPaymentReceiptDiscordDm(
  receipt: PaymentReceiptRecord,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: DiscordDmDeliveryStatus; error?: string }> {
  if (!receipt.discordUserId) {
    return {
      ok: false,
      status: "not_linked",
      error: "No Discord account was linked to this purchase.",
    };
  }

  const res = await sendFreeCityDiscordDm(
    {
      discordUserId: receipt.discordUserId,
      embeds: [buildPaymentReceiptDiscordEmbed(receipt)],
    },
    fetchImpl,
  );

  if (res.ok) {
    return { ok: true, status: "sent" };
  }
  return {
    ok: false,
    status:
      res.status === "dm_disabled"
        ? "dm_disabled"
        : res.status === "not_configured"
          ? "not_configured"
          : "failed",
    error: res.message,
  };
}

export async function sendOrderDeliveredDiscordDm(
  order: DeliveryOrderRecord,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: DiscordDmDeliveryStatus; error?: string }> {
  if (!order.discordUserId) {
    return {
      ok: false,
      status: "not_linked",
      error: "No Discord account is linked to this order.",
    };
  }

  const res = await sendFreeCityDiscordDm(
    {
      discordUserId: order.discordUserId,
      embeds: [buildOrderDeliveredDiscordEmbed(order)],
    },
    fetchImpl,
  );

  if (res.ok) {
    return { ok: true, status: "sent" };
  }
  return {
    ok: false,
    status:
      res.status === "dm_disabled"
        ? "dm_disabled"
        : res.status === "not_configured"
          ? "not_configured"
          : "failed",
    error: res.message,
  };
}
