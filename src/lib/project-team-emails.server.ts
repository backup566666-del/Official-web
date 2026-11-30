// Server-only automatic email dispatch & idempotent delivery logs for Free City Project Team Control Center.
import { createHash } from "node:crypto";
import { resolveEmailCredentialsAndStatus } from "./admin.server";
import {
  firestoreGetDoc,
  firestoreListDocs,
  firestoreSetDoc,
  isFirestoreAdminConfigured,
} from "./firebase-admin.server";
import type { EmailDeliveryRecord } from "./project-team";
import { sendOfficialEmail } from "./receipts.server";

const COLLECTION_EMAIL_LOGS = "emailDeliveryLogs";
const memEmailLogs = new Map<string, EmailDeliveryRecord>();

export function resetProjectTeamEmailLogsForTests(): void {
  memEmailLogs.clear();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function makeDedupeDocId(dedupeKey: string): string {
  return `eml_${createHash("sha256").update(dedupeKey).digest("hex").slice(0, 28)}`;
}

async function readDeliveryLog(
  logId: string,
  adminReady: boolean,
): Promise<EmailDeliveryRecord | null> {
  const mem = memEmailLogs.get(logId);
  if (mem) return structuredClone(mem);
  if (adminReady) {
    return firestoreGetDoc<EmailDeliveryRecord>(COLLECTION_EMAIL_LOGS, logId).catch(() => null);
  }
  return null;
}

async function writeDeliveryLog(record: EmailDeliveryRecord, adminReady: boolean): Promise<void> {
  memEmailLogs.set(record.logId, structuredClone(record));
  if (adminReady) {
    await firestoreSetDoc(COLLECTION_EMAIL_LOGS, record.logId, record).catch(() => {});
  }
}

export async function listEmailDeliveryLogs(limit = 100): Promise<EmailDeliveryRecord[]> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbRows: EmailDeliveryRecord[] = [];
  if (adminReady) {
    dbRows = await firestoreListDocs<EmailDeliveryRecord>(COLLECTION_EMAIL_LOGS, limit).catch(
      () => [],
    );
  }
  const byId = new Map<string, EmailDeliveryRecord>();
  for (const row of dbRows) {
    if (row.logId) byId.set(row.logId, row);
  }
  for (const [id, mem] of memEmailLogs.entries()) {
    byId.set(id, structuredClone(mem));
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .slice(0, limit);
}

async function dispatchIdempotentAutomatedEmail(params: {
  dedupeKey: string;
  eventType: string;
  recipientEmail: string;
  subject: string;
  html: string;
  text: string;
  sentByUid: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; deduplicated: boolean; record: EmailDeliveryRecord }> {
  const adminReady = await isFirestoreAdminConfigured();
  const logId = makeDedupeDocId(params.dedupeKey);
  const existing = await readDeliveryLog(logId, adminReady);
  if (existing && existing.status === "sent") {
    return { ok: true, deduplicated: true, record: existing };
  }

  const nowIso = new Date().toISOString();
  const { credentials } = await resolveEmailCredentialsAndStatus();
  const res = await sendOfficialEmail({
    to: params.recipientEmail,
    subject: params.subject,
    html: params.html,
    text: params.text,
    credentials,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });

  const record: EmailDeliveryRecord = {
    logId,
    dedupeKey: params.dedupeKey,
    eventType: params.eventType,
    recipientEmail: params.recipientEmail.trim(),
    subject: params.subject,
    transport: res.transport,
    status:
      res.status === "sent"
        ? "sent"
        : res.status === "pending_config"
          ? "pending_config"
          : "failed",
    ...(res.error ? { error: res.error } : {}),
    sentByUid: params.sentByUid,
    sentAt: nowIso,
  };
  await writeDeliveryLog(record, adminReady);
  return { ok: res.ok, deduplicated: false, record };
}

function buildOfficialBrandEmailHtml(params: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string {
  const ctaBlock =
    params.ctaLabel && params.ctaUrl
      ? `<p style="margin:24px 0;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#7c3aed;color:#ffffff;font-weight:700;text-decoration:none;">${escapeHtml(params.ctaLabel)}</a></p>`
      : "";
  return [
    `<div style="background:#09090b;color:#f4f4f5;padding:32px;font-family:Inter,Arial,sans-serif;line-height:1.6;">`,
    `<div style="max-width:600px;margin:0 auto;background:#111116;border:1px solid #27272a;border-radius:16px;padding:28px;">`,
    `<p style="margin:0 0 8px;font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#eab308;font-weight:700;">${escapeHtml(params.eyebrow)}</p>`,
    `<h1 style="margin:0 0 16px;font-size:24px;color:#ffffff;">${escapeHtml(params.heading)}</h1>`,
    `<div style="font-size:14px;color:#d4d4d8;">${params.bodyHtml}</div>`,
    ctaBlock,
    `<hr style="border:none;border-top:1px solid #27272a;margin:24px 0 16px;"/>`,
    `<p style="margin:0;font-size:12px;color:#71717a;">Free City Organization Official Notification · Do not share your login credentials or session tokens.</p>`,
    `</div></div>`,
  ].join("");
}

export async function sendRegistrationWelcomeEmail(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  websiteOrigin: string;
  fetchImpl?: typeof fetch;
}) {
  const name = params.displayName?.trim() || params.email.split("@")[0] || "Citizen";
  const portalUrl = `${params.websiteOrigin.replace(/\/+$/, "")}/dashboard`;
  const subject = "Welcome to Free City!";
  const text = [
    `Welcome to Free City, ${name}!`,
    "",
    `Your official Free City Organization account has been created and registered under ${params.email}.`,
    "",
    "You can now access your Citizen Member Portal to:",
    "- Complete your citizen profile & link your Discord account",
    "- Read the 30 official Free City Server Rules",
    "- Submit a character whitelist application",
    "- Explore VIP Titans memberships & official FC bundles",
    "",
    `Open the Official Free City Portal: ${portalUrl}`,
    "",
    "Free City Organization",
  ].join("\n");

  const html = buildOfficialBrandEmailHtml({
    eyebrow: "Free City Organization",
    heading: "Welcome to Free City!",
    bodyHtml: `<p>Hello <strong>${escapeHtml(name)}</strong>,</p><p>Your official Free City Organization account has been registered with <strong>${escapeHtml(params.email)}</strong>.</p><p>Sign in to the citizen portal anytime to link Discord, submit your character whitelist application, and track your Free City identity.</p>`,
    ctaLabel: "Open Free City Portal",
    ctaUrl: portalUrl,
  });

  return dispatchIdempotentAutomatedEmail({
    dedupeKey: `welcome:${params.uid}`,
    eventType: "registration_welcome",
    recipientEmail: params.email,
    subject,
    html,
    text,
    sentByUid: "system",
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
}

export async function sendProjectTeamAppointmentEmail(params: {
  uid: string;
  email: string;
  recipientName: string;
  roleLabel: string;
  departmentName: string;
  appointedByEmail: string;
  websiteOrigin: string;
  appointmentKey: string;
  fetchImpl?: typeof fetch;
}) {
  const workspaceUrl = `${params.websiteOrigin.replace(/\/+$/, "")}/project-team`;
  const subject = "Welcome to the Free City Project Team.";
  const text = [
    "Welcome to the Free City Project Team.",
    "",
    `Hello ${params.recipientName},`,
    "",
    "You have been officially appointed to join the Free City Project Team.",
    "",
    `Assigned Role: ${params.roleLabel}`,
    `Assigned Department: ${params.departmentName}`,
    `Appointed By: ${params.appointedByEmail}`,
    `Official Project Team Control Center: ${workspaceUrl}`,
    "",
    "Your account now signs directly into the private Free City Project Team Control Center.",
  ].join("\n");

  const html = buildOfficialBrandEmailHtml({
    eyebrow: "Official Free City Appointment",
    heading: "Welcome to the Free City Project Team.",
    bodyHtml: [
      `<p>Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p>`,
      `<p>You have been officially appointed to join the Free City Project Team.</p>`,
      `<table style="width:100%;border-collapse:collapse;margin:16px 0;background:#09090b;border:1px solid #27272a;border-radius:8px;">`,
      `<tr><td style="padding:10px 14px;color:#a1a1aa;font-size:12px;">Assigned Role</td><td style="padding:10px 14px;color:#ffffff;font-weight:700;">${escapeHtml(params.roleLabel)}</td></tr>`,
      `<tr><td style="padding:10px 14px;color:#a1a1aa;font-size:12px;">Assigned Department</td><td style="padding:10px 14px;color:#ffffff;font-weight:700;">${escapeHtml(params.departmentName)}</td></tr>`,
      `<tr><td style="padding:10px 14px;color:#a1a1aa;font-size:12px;">Appointed By</td><td style="padding:10px 14px;color:#ffffff;">${escapeHtml(params.appointedByEmail)}</td></tr>`,
      `</table>`,
      `<p>Your account will now route directly into the private Project Team Control Center with permissions scoped to your role and department.</p>`,
    ].join(""),
    ctaLabel: "Open Project Team Control Center",
    ctaUrl: workspaceUrl,
  });

  return dispatchIdempotentAutomatedEmail({
    dedupeKey: `pt_appointment:${params.uid}:${params.appointmentKey}`,
    eventType: "project_team_appointment",
    recipientEmail: params.email,
    subject,
    html,
    text,
    sentByUid: params.appointedByEmail,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
}

export async function sendAdminAppointmentEmail(params: {
  uid: string;
  email: string;
  recipientName: string;
  roleLabel: string;
  appointedByEmail: string;
  websiteOrigin: string;
  appointmentKey: string;
  fetchImpl?: typeof fetch;
}) {
  const adminUrl = `${params.websiteOrigin.replace(/\/+$/, "")}/admin`;
  const subject = `Free City Administration Appointment — ${params.roleLabel}`;
  const text = [
    `Hello ${params.recipientName},`,
    "",
    `You have been appointed as ${params.roleLabel} in Free City Organization by ${params.appointedByEmail}.`,
    "You retain your normal Free City Member Portal and now have access to the Administrator Panel in your sidebar.",
    `Administrator Panel: ${adminUrl}`,
  ].join("\n");

  const html = buildOfficialBrandEmailHtml({
    eyebrow: "Free City Administration",
    heading: `Appointed as ${params.roleLabel}`,
    bodyHtml: `<p>Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p><p>You have been appointed to <strong>${escapeHtml(params.roleLabel)}</strong> by ${escapeHtml(params.appointedByEmail)}.</p><p>Open your Member Portal to access your new <strong>Administrator Panel</strong> sidebar destination.</p>`,
    ctaLabel: "Open Administrator Panel",
    ctaUrl: adminUrl,
  });

  return dispatchIdempotentAutomatedEmail({
    dedupeKey: `admin_appointment:${params.uid}:${params.appointmentKey}`,
    eventType: "admin_appointment",
    recipientEmail: params.email,
    subject,
    html,
    text,
    sentByUid: params.appointedByEmail,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
}

export async function sendRoleStatusChangeEmail(params: {
  uid: string;
  email: string;
  recipientName: string;
  action: "removed" | "suspended" | "restored" | "role_updated";
  roleLabel: string;
  reason?: string;
  actorEmail: string;
  websiteOrigin: string;
  eventKey: string;
  fetchImpl?: typeof fetch;
}) {
  const subjectMap = {
    removed: "Free City Project Team — Role Revoked",
    suspended: "Free City Staff Notice — Access Suspended",
    restored: "Free City Staff Notice — Access Restored",
    role_updated: `Free City Project Team — Role Updated to ${params.roleLabel}`,
  };
  const bodyMap = {
    removed: `Your Project Team appointment (${params.roleLabel}) has been revoked by ${params.actorEmail}. Your original Free City citizen account, Player ID, and transaction records remain intact.`,
    suspended: `Your staff access (${params.roleLabel}) has been temporarily suspended by ${params.actorEmail}.`,
    restored: `Your Project Team access (${params.roleLabel}) has been restored by ${params.actorEmail}.`,
    role_updated: `Your Free City organizational role has been updated to ${params.roleLabel} by ${params.actorEmail}.`,
  };
  const text = `${bodyMap[params.action]}${params.reason ? `\n\nNotes: ${params.reason}` : ""}`;
  const html = buildOfficialBrandEmailHtml({
    eyebrow: "Free City Governance Notice",
    heading: subjectMap[params.action],
    bodyHtml: `<p>Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p><p>${escapeHtml(bodyMap[params.action])}</p>${params.reason ? `<p><strong>Notes:</strong> ${escapeHtml(params.reason)}</p>` : ""}`,
  });

  return dispatchIdempotentAutomatedEmail({
    dedupeKey: `role_change:${params.uid}:${params.action}:${params.eventKey}`,
    eventType: `role_${params.action}`,
    recipientEmail: params.email,
    subject: subjectMap[params.action],
    html,
    text,
    sentByUid: params.actorEmail,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
}

export async function sendFinancialEventEmail(params: {
  dedupeKey: string;
  eventType:
    "refund_confirmation" | "withdrawal_approved" | "withdrawal_completed" | "security_alert";
  recipientEmail: string;
  subject: string;
  heading: string;
  summary: string;
  actorEmail: string;
  fetchImpl?: typeof fetch;
}) {
  const html = buildOfficialBrandEmailHtml({
    eyebrow: "Free City Bank & Financial Controls",
    heading: params.heading,
    bodyHtml: `<p>${escapeHtml(params.summary)}</p><p style="color:#a1a1aa;font-size:12px;">Authorized by: ${escapeHtml(params.actorEmail)}</p>`,
  });
  return dispatchIdempotentAutomatedEmail({
    dedupeKey: params.dedupeKey,
    eventType: params.eventType,
    recipientEmail: params.recipientEmail,
    subject: params.subject,
    html,
    text: `${params.heading}\n\n${params.summary}\n\nAuthorized by: ${params.actorEmail}`,
    sentByUid: params.actorEmail,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
}
