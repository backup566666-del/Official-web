// Server-side HTTP API handler for Free City Project Team Control Center (/api/project-team/*),
// authoritative workspace session resolution (/api/workspace/session),
// automatic registration welcome email (/api/auth/welcome-email),
// and public site customization read (/api/site-customization).
// Mounted in src/server.ts before SSR fallback.

import type {
  AdminAccountStatus,
  AdminCallerContext,
  AdminPermissionKey,
  AdminRoleKey,
  CitizenStatus,
  CommunicationTemplate,
  MemberAccountStatus,
  MemberCategory,
  ModerationQueueStatus,
} from "./admin";
import { isValidAdminRoleKey } from "./admin";
import {
  isFirestoreAdminConfigured,
  verifyFirebaseIdToken,
  verifyFirebaseIdTokenAllowUnverified,
} from "./firebase-admin.server";
import {
  backfillVerifiedTransactionsIntoLedger,
  buildFinancialAnalyticsReport,
  computeFreeCityBankSummary,
  createBankExpenseRecord,
  createWithdrawalRequest,
  processBankPaystackRefund,
  reviewBankExpenseRecord,
  transitionWithdrawalRequest,
} from "./free-city-bank.server";
import { normalizeCurrency, type SupportedCurrency } from "./payments";
import {
  ALL_PROJECT_TEAM_PERMISSIONS,
  PROJECT_TEAM_PERMISSION_META,
  isValidFinanceAccessLevel,
  isValidProjectTeamPermission,
  isValidProjectTeamRole,
  type FinanceAccessLevel,
  type ProjectTeamCallerContext,
  type ProjectTeamPermissionKey,
  type ProjectTeamRoleKey,
  type RoadmapPriority,
  type RoadmapStatus,
  type WebsiteActivityCategory,
} from "./project-team";
import { sendRegistrationWelcomeEmail } from "./project-team-emails.server";
import {
  actOnModerationReport,
  appendWebsiteActivityLog,
  appointMemberToRole,
  assertProjectTeamPermission,
  assignAdminDeliveryOrder,
  createOrUpdateCommunityEvent,
  deleteProjectDocument,
  deleteRoadmapTask,
  getCommunicationsHub,
  getCommunityOperationsData,
  getCustomerSupportData,
  getGameOperationsData,
  getGlobalAccountDossier,
  getProjectOverviewDashboard,
  getPublishedWebsiteCustomization,
  getWebsiteCustomizationStudioState,
  getWorkspaceSettings,
  listAllAdminPaymentTransactions,
  listEmailDeliveryLogs,
  listGlobalAccountRecords,
  listProductsAndSalesCatalog,
  listProjectCustomRoles,
  listProjectDepartments,
  listProjectDocuments,
  listProjectRoadmap,
  listProjectTeamRosterAndHistory,
  listWebsiteActivityLogs,
  publishWebsiteCustomization,
  resolveAdminRequest,
  resolveWorkspaceSession,
  rollbackWebsiteCustomization,
  saveWebsiteCustomizationDraft,
  sendAdminOfficialEmail,
  updateAdminOrderStatus,
  updateAdminRosterMember,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
  updateProjectTeamMemberRecord,
  updateWorkspaceSettings,
  upsertCommunicationTemplate,
  upsertProductCatalogOverride,
  upsertProjectCustomRole,
  upsertProjectDepartment,
  upsertProjectDocument,
  upsertRoadmapPhase,
  upsertRoadmapTask,
  addRoadmapTaskComment,
} from "./project-team.server";
import type { OrderDeliveryStatus } from "./topup-system";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function resolveRequestOrigin(request: Request, url: URL): string {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (fwdHost && /^[a-zA-Z0-9.:-]+$/.test(fwdHost)) {
    return `${fwdProto === "http" ? "http" : "https"}://${fwdHost}`;
  }
  const host = request.headers.get("host")?.trim();
  if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
    const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${host}`;
  }
  return url.origin;
}

function toBridgedAdminCaller(caller: ProjectTeamCallerContext): AdminCallerContext {
  return {
    uid: caller.uid,
    email: caller.email,
    username: caller.displayName,
    displayName: caller.displayName,
    avatarUrl: caller.avatarUrl,
    isDesignatedOwner: caller.isDesignatedOwner,
    isAuthorizedAdmin: true,
    role: caller.isDesignatedOwner ? "founder" : "head_administrator",
    roleLabel: caller.roleLabel,
    status: "active",
    presenceStatus: "online",
    permissions: [],
    visibleSections: [],
    appointedAt: caller.appointedAt,
    lastLoginAt: null,
  };
}

const VALID_ROADMAP_STATUS = new Set<RoadmapStatus>([
  "pending",
  "in_progress",
  "delayed",
  "completed",
]);
const VALID_ROADMAP_PRIORITY = new Set<RoadmapPriority>(["low", "medium", "high", "critical"]);
const VALID_MOD_QUEUE = new Set<ModerationQueueStatus>([
  "new",
  "under_review",
  "action_taken",
  "resolved",
  "appealed",
]);
const VALID_CITIZEN_STATUS = new Set<CitizenStatus>([
  "none",
  "pending",
  "verified_citizen",
  "revoked",
]);
const VALID_MEMBER_CATEGORY = new Set<MemberCategory>([
  "website_member",
  "verified_citizen",
  "vip_supporter",
  "staff",
]);
const VALID_ACCOUNT_STATUS = new Set<MemberAccountStatus>([
  "active",
  "restricted",
  "suspended",
  "banned",
]);
const VALID_ORDER_STATUS = new Set<OrderDeliveryStatus>([
  "Awaiting Payment",
  "Awaiting Delivery",
  "Processing",
  "Delivered",
  "Failed",
  "Refunded",
]);
const VALID_DOC_ACCESS = new Set<
  "all_project_team" | "department_heads" | "finance_only" | "founder_only"
>(["all_project_team", "department_heads", "finance_only", "founder_only"]);
const VALID_DOC_CATEGORY = new Set<
  "policy" | "proposal" | "financial_statement" | "operations_sop" | "meeting_notes"
>(["policy", "proposal", "financial_statement", "operations_sop", "meeting_notes"]);

export async function handleProjectTeamApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const origin = resolveRequestOrigin(request, url);

  // 1. Public Published Website Customization config
  if (path === "/api/site-customization" && method === "GET") {
    const customization = await getPublishedWebsiteCustomization();
    return jsonResponse({ ok: true, customization });
  }

  // 2. Authoritative Workspace Session Resolution (handles 4 account experiences)
  if (path === "/api/workspace/session" && method === "GET") {
    const authUser = await verifyFirebaseIdTokenAllowUnverified(
      request.headers.get("authorization"),
    );
    if (!authUser) {
      return jsonResponse({ error: "Authentication required." }, 401);
    }
    if (!authUser.emailVerified) {
      return jsonResponse({
        ok: true,
        session: {
          uid: authUser.uid,
          email: authUser.email,
          emailVerified: false,
          displayName: authUser.email.split("@")[0] || "Member",
          experience: "member",
          primaryPath: "/dashboard",
          canAccessProjectTeam: false,
          canAccessAdminPanel: false,
          canAccessCitizenPortal: true,
          projectTeamCaller: null,
          adminCaller: null,
        },
      });
    }

    const session = await resolveWorkspaceSession(authUser);
    if (url.searchParams.get("trackLogin") === "1") {
      await appendWebsiteActivityLog({
        category: "auth",
        action: "user_signed_in",
        actorUid: authUser.uid,
        actorEmail: authUser.email,
        actorRole:
          session.projectTeamCaller?.roleLabel || session.adminCaller?.roleLabel || "Member",
        summary: `Authenticated into ${session.experience} workspace (${session.primaryPath}).`,
      }).catch(() => {});
    }
    return jsonResponse({ ok: true, session });
  }

  // 3. Automatic Welcome Email on Registration (idempotent per UID)
  if (path === "/api/auth/welcome-email" && method === "POST") {
    const authUser = await verifyFirebaseIdTokenAllowUnverified(
      request.headers.get("authorization"),
    );
    if (!authUser || !authUser.email) {
      return jsonResponse({ error: "Authenticated account with email required." }, 401);
    }
    const body = (await readJsonBody(request)) ?? {};
    const recipientName =
      typeof body["displayName"] === "string" && body["displayName"].trim()
        ? body["displayName"].trim().slice(0, 80)
        : authUser.email.split("@")[0] || "Citizen";

    const settings = await getWorkspaceSettings();
    let emailStatus = "disabled";
    let deduplicated = false;
    if (settings.autoSendWelcomeEmail) {
      const emailRes = await sendRegistrationWelcomeEmail({
        uid: authUser.uid,
        email: authUser.email,
        displayName: recipientName,
        websiteOrigin: origin,
      });
      emailStatus = emailRes.record.status;
      deduplicated = emailRes.deduplicated;
    }

    if (!deduplicated) {
      await appendWebsiteActivityLog({
        category: "auth",
        action: "user_registered",
        actorUid: authUser.uid,
        actorEmail: authUser.email,
        actorRole: "Member",
        summary: `New Free City account registered (${authUser.email}). Welcome email status: ${emailStatus}.`,
      }).catch(() => {});
    }

    return jsonResponse({ ok: true, emailStatus, deduplicated });
  }

  // 4. Authenticated Non-Sensitive Lifecycle Activity Logging (profile/discord)
  if (path === "/api/workspace/activity" && method === "POST") {
    const authUser = await verifyFirebaseIdTokenAllowUnverified(
      request.headers.get("authorization"),
    );
    if (!authUser) {
      return jsonResponse({ error: "Authentication required." }, 401);
    }
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON payload." }, 400);
    const action = typeof body["action"] === "string" ? body["action"].trim() : "";
    const summary = typeof body["summary"] === "string" ? body["summary"].trim().slice(0, 300) : "";
    const allowedActions = new Set(["profile_updated", "discord_linked", "discord_unlinked"]);
    if (!allowedActions.has(action) || !summary) {
      return jsonResponse({ error: "Unsupported activity action." }, 400);
    }
    const category: WebsiteActivityCategory = action.startsWith("discord") ? "discord" : "profile";
    await appendWebsiteActivityLog({
      category,
      action,
      actorUid: authUser.uid,
      actorEmail: authUser.email || authUser.uid,
      actorRole: "Member",
      summary,
    });
    return jsonResponse({ ok: true });
  }

  // All remaining routes require /api/project-team/*
  if (!path.startsWith("/api/project-team")) {
    return null;
  }

  const verifiedUser = await verifyFirebaseIdToken(request.headers.get("authorization"));
  if (!verifiedUser) {
    return jsonResponse(
      { error: "Verified Firebase authentication required for Project Team Control Center." },
      401,
    );
  }

  const session = await resolveWorkspaceSession(verifiedUser);
  if (!session.canAccessProjectTeam || !session.projectTeamCaller) {
    return jsonResponse(
      {
        error:
          "Access denied. The Project Team Control Center is restricted to the Founder/Owner and officially appointed active Project Team members.",
      },
      403,
    );
  }

  const caller = session.projectTeamCaller;
  const sub = path.slice("/api/project-team".length) || "/";

  // GET /api/project-team/me
  if (sub === "/me" && method === "GET") {
    const firestoreAdminConfigured = await isFirestoreAdminConfigured();
    return jsonResponse({
      ok: true,
      caller,
      firestoreAdminConfigured,
      permissionCatalog: ALL_PROJECT_TEAM_PERMISSIONS.map((key) => ({
        key,
        label: PROJECT_TEAM_PERMISSION_META[key].label,
      })),
    });
  }

  // GET /api/project-team/overview
  if (sub === "/overview" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.overview.view");
    if (denied) return denied;
    const overview = await getProjectOverviewDashboard(caller);
    return jsonResponse({ ok: true, ...overview });
  }

  // Free City Bank endpoints
  if (sub === "/bank" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.view");
    if (denied) return denied;
    const probePaystack = url.searchParams.get("probePaystack") === "1";
    const bank = await computeFreeCityBankSummary({ probePaystack });
    const rosterData = await listProjectTeamRosterAndHistory();
    return jsonResponse({
      ok: true,
      ...bank,
      financialAccessRoster: rosterData.roster.map((m) => ({
        uid: m.uid,
        email: m.email,
        displayName: m.displayName,
        roleLabel: m.roleLabel,
        departmentId: m.departmentId,
        financeLevel: m.financeLevel,
        status: m.status,
      })),
    });
  }

  if (sub === "/bank/sync" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.paystack.sync");
    if (denied) return denied;
    const syncedTransactions = await backfillVerifiedTransactionsIntoLedger();
    const syncedCount = syncedTransactions.length;
    const bank = await computeFreeCityBankSummary({ probePaystack: true });
    await appendWebsiteActivityLog({
      category: "payments",
      action: "bank_ledger_synced",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      summary: `Synced ${syncedCount} Paystack transactions into Free City Bank ledger and probed live Paystack status.`,
    });
    return jsonResponse({ ok: true, syncedCount, ...bank });
  }

  if (sub === "/bank/withdrawals" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.withdrawals.request");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const settings = await getWorkspaceSettings();
    const result = await createWithdrawalRequest({
      caller,
      amountMinor: Number(body["amountMinor"]),
      currency: normalizeCurrency(String(body["currency"] ?? "NGN")) as SupportedCurrency,
      destinationLabel: String(body["destinationLabel"] ?? ""),
      accountNote: String(body["accountNote"] ?? ""),
      reason: String(body["reason"] ?? ""),
      dualApprovalThresholdMinor: settings.dualApprovalThresholdMinor,
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "payments",
      action: "bank_withdrawal_requested",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: result.withdrawal.withdrawalId,
      summary: `Requested withdrawal ${result.withdrawal.withdrawalId} (${result.withdrawal.amountMinor} ${result.withdrawal.currency}) to ${result.withdrawal.destinationLabel}.`,
    });
    return jsonResponse({ ok: true, withdrawal: result.withdrawal });
  }

  if (sub.startsWith("/bank/withdrawals/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.withdrawals.approve");
    if (denied) return denied;
    const withdrawalId = decodeURIComponent(sub.slice("/bank/withdrawals/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const action = String(body["action"] ?? "");
    const allowedActions = new Set([
      "approve",
      "second_approve",
      "mark_processing",
      "complete",
      "reject",
    ]);
    if (!allowedActions.has(action)) {
      return jsonResponse({ error: "Unsupported withdrawal transition action." }, 400);
    }
    const result = await transitionWithdrawalRequest({
      caller,
      withdrawalId,
      action: action as "approve" | "second_approve" | "mark_processing" | "complete" | "reject",
      ...(typeof body["payoutReference"] === "string"
        ? { payoutReference: body["payoutReference"] }
        : {}),
      ...(typeof body["decisionNote"] === "string" ? { decisionNote: body["decisionNote"] } : {}),
      financeLevel: caller.financeLevel,
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "payments",
      action: `bank_withdrawal_${action}`,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: withdrawalId,
      summary: `Withdrawal ${withdrawalId} transitioned via "${action}" -> ${result.withdrawal.status}.`,
    });
    return jsonResponse({ ok: true, withdrawal: result.withdrawal });
  }

  if (sub === "/bank/expenses" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.expenses.create");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await createBankExpenseRecord({
      caller,
      title: String(body["title"] ?? ""),
      category: String(body["category"] ?? "Operations"),
      departmentId: String(body["departmentId"] ?? caller.departmentId),
      vendorName: String(body["vendorName"] ?? ""),
      amountMinor: Number(body["amountMinor"]),
      currency: normalizeCurrency(String(body["currency"] ?? "NGN")) as SupportedCurrency,
      ...(typeof body["receiptUrl"] === "string" ? { receiptUrl: body["receiptUrl"] } : {}),
      ...(typeof body["receiptFileName"] === "string"
        ? { receiptFileName: body["receiptFileName"] }
        : {}),
      ...(typeof body["notes"] === "string" ? { notes: body["notes"] } : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "payments",
      action: "bank_expense_logged",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: result.expense.expenseId,
      summary: `Logged expense "${result.expense.title}" (${result.expense.amountMinor} ${result.expense.currency}).`,
    });
    return jsonResponse({ ok: true, expense: result.expense });
  }

  if (sub.startsWith("/bank/expenses/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.expenses.approve");
    if (denied) return denied;
    if (
      !caller.isDesignatedOwner &&
      caller.financeLevel !== "financial_approver" &&
      caller.financeLevel !== "finance_manager"
    ) {
      return jsonResponse(
        { error: "Finance Manager or Financial Approver level is required to approve expenses." },
        403,
      );
    }
    const expenseId = decodeURIComponent(sub.slice("/bank/expenses/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const decision =
      body["decision"] === "approved"
        ? "approved"
        : body["decision"] === "rejected"
          ? "rejected"
          : null;
    if (!decision) return jsonResponse({ error: "Decision must be approved or rejected." }, 400);
    const result = await reviewBankExpenseRecord({
      caller,
      expenseId,
      decision,
      ...(typeof body["decisionNote"] === "string" ? { decisionNote: body["decisionNote"] } : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "payments",
      action: `bank_expense_${decision}`,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: expenseId,
      summary: `${decision.toUpperCase()} expense ${expenseId} (${result.expense.title}).`,
    });
    return jsonResponse({ ok: true, expense: result.expense });
  }

  if (sub === "/bank/refund" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.bank.refunds.process");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const amountMinor =
      typeof body["amountMinor"] === "number" && Number.isFinite(body["amountMinor"])
        ? Number(body["amountMinor"])
        : undefined;
    const result = await processBankPaystackRefund({
      caller,
      paymentReference: String(body["paymentReference"] ?? ""),
      ...(typeof amountMinor === "number" ? { amountMinor } : {}),
      reason: String(body["reason"] ?? ""),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ...result });
  }

  // Financial Reports & Analytics
  if (sub === "/reports" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.reports.view");
    if (denied) return denied;
    const rawPeriod = url.searchParams.get("period") ?? "monthly";
    const period =
      rawPeriod === "daily" || rawPeriod === "weekly" || rawPeriod === "annual"
        ? rawPeriod
        : "monthly";
    const report = await buildFinancialAnalyticsReport({ period });
    if (url.searchParams.get("format") === "csv") {
      return new Response(report.csvText, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="free-city-financial-report-${period}.csv"`,
          "cache-control": "no-store",
        },
      });
    }
    return jsonResponse({ ok: true, report });
  }

  // Project Roadmap
  if (sub === "/roadmap" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.roadmap.view");
    if (denied) return denied;
    const [roadmap, roster] = await Promise.all([
      listProjectRoadmap(),
      listProjectTeamRosterAndHistory(),
    ]);
    return jsonResponse({
      ok: true,
      ...roadmap,
      departments: roster.departments,
      assignees: roster.roster.filter((r) => r.status === "active"),
    });
  }

  if (sub === "/roadmap/phases" && (method === "POST" || method === "PATCH")) {
    const denied = assertProjectTeamPermission(caller, "pt.roadmap.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const status = VALID_ROADMAP_STATUS.has(body["status"] as RoadmapStatus)
      ? (body["status"] as RoadmapStatus)
      : "in_progress";
    const result = await upsertRoadmapPhase({
      caller,
      ...(typeof body["phaseId"] === "string" ? { phaseId: body["phaseId"] } : {}),
      ...(typeof body["order"] === "number" ? { order: body["order"] } : {}),
      title: String(body["title"] ?? ""),
      summary: String(body["summary"] ?? ""),
      status,
      targetWindow: String(body["targetWindow"] ?? "Active Milestone"),
      progressPercent: Number(body["progressPercent"] ?? 0),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, phase: result.phase });
  }

  if (sub === "/roadmap/tasks" && (method === "POST" || method === "PATCH")) {
    const denied = assertProjectTeamPermission(caller, "pt.roadmap.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const status = VALID_ROADMAP_STATUS.has(body["status"] as RoadmapStatus)
      ? (body["status"] as RoadmapStatus)
      : "pending";
    const priority = VALID_ROADMAP_PRIORITY.has(body["priority"] as RoadmapPriority)
      ? (body["priority"] as RoadmapPriority)
      : "medium";
    const result = await upsertRoadmapTask({
      caller,
      ...(typeof body["taskId"] === "string" ? { taskId: body["taskId"] } : {}),
      phaseId: String(body["phaseId"] ?? "phase_3"),
      title: String(body["title"] ?? ""),
      description: String(body["description"] ?? ""),
      departmentId: String(body["departmentId"] ?? caller.departmentId),
      ...(body["assigneeUid"] !== undefined
        ? { assigneeUid: body["assigneeUid"] ? String(body["assigneeUid"]) : null }
        : {}),
      ...(body["assigneeName"] !== undefined
        ? { assigneeName: body["assigneeName"] ? String(body["assigneeName"]) : null }
        : {}),
      priority,
      status,
      ...(body["dueDate"] !== undefined
        ? { dueDate: body["dueDate"] ? String(body["dueDate"]) : null }
        : {}),
      ...(typeof body["attachmentLabel"] === "string"
        ? { attachmentLabel: body["attachmentLabel"] }
        : {}),
      ...(typeof body["attachmentUrl"] === "string"
        ? { attachmentUrl: body["attachmentUrl"] }
        : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, task: result.task });
  }

  if (sub.startsWith("/roadmap/tasks/") && sub.endsWith("/comments") && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.roadmap.view");
    if (denied) return denied;
    const taskId = decodeURIComponent(sub.slice("/roadmap/tasks/".length, -"/comments".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await addRoadmapTaskComment({
      caller,
      taskId,
      body: String(body["body"] ?? ""),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, task: result.task });
  }

  if (sub.startsWith("/roadmap/tasks/") && method === "DELETE") {
    const denied = assertProjectTeamPermission(caller, "pt.roadmap.manage");
    if (denied) return denied;
    const taskId = decodeURIComponent(sub.slice("/roadmap/tasks/".length));
    await deleteRoadmapTask({ caller, taskId });
    return jsonResponse({ ok: true });
  }

  // Website Customization Studio
  if (sub === "/customization" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.customization.view");
    if (denied) return denied;
    const state = await getWebsiteCustomizationStudioState();
    return jsonResponse({ ok: true, ...state });
  }

  if (sub === "/customization/draft" && method === "PUT") {
    const denied = assertProjectTeamPermission(caller, "pt.customization.edit");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const draft = await saveWebsiteCustomizationDraft({
      caller,
      config: body["config"] ?? body,
    });
    return jsonResponse({ ok: true, draft });
  }

  if (sub === "/customization/publish" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.customization.publish");
    if (denied) return denied;
    const body = (await readJsonBody(request)) ?? {};
    const result = await publishWebsiteCustomization({
      caller,
      ...(typeof body["summary"] === "string" ? { summary: body["summary"] } : {}),
    });
    return jsonResponse({ ok: true, ...result });
  }

  if (sub === "/customization/rollback" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.customization.publish");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body || typeof body["historyDocId"] !== "string") {
      return jsonResponse({ error: "historyDocId is required." }, 400);
    }
    const result = await rollbackWebsiteCustomization({
      caller,
      historyDocId: body["historyDocId"],
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, published: result.published });
  }

  // Project Team Management, Departments & Role Appointments
  if (sub === "/team" && method === "GET") {
    const denied =
      assertProjectTeamPermission(caller, "pt.team.view") &&
      assertProjectTeamPermission(caller, "pt.roles.view");
    if (denied) return denied;
    const [teamData, accounts] = await Promise.all([
      listProjectTeamRosterAndHistory(),
      listGlobalAccountRecords(),
    ]);
    return jsonResponse({
      ok: true,
      ...teamData,
      registeredMembers: accounts.accounts.slice(0, 120),
    });
  }

  if (sub === "/team/departments" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.departments.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await upsertProjectDepartment({
      caller,
      ...(typeof body["departmentId"] === "string" ? { departmentId: body["departmentId"] } : {}),
      name: String(body["name"] ?? ""),
      description: String(body["description"] ?? ""),
      ...(body["leadUid"] !== undefined
        ? { leadUid: body["leadUid"] ? String(body["leadUid"]) : null }
        : {}),
      ...(body["leadName"] !== undefined
        ? { leadName: body["leadName"] ? String(body["leadName"]) : null }
        : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, department: result.department });
  }

  if (sub === "/team/appoint" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.roles.appoint");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const targetWorkspace =
      body["targetWorkspace"] === "admin_panel" ? "admin_panel" : "project_team";
    const allow = Array.isArray(body["customAllowPermissions"])
      ? body["customAllowPermissions"].filter(isValidProjectTeamPermission)
      : undefined;
    const deny = Array.isArray(body["customDenyPermissions"])
      ? body["customDenyPermissions"].filter(isValidProjectTeamPermission)
      : undefined;

    const result = await appointMemberToRole({
      caller,
      targetIdentifier: String(body["targetIdentifier"] ?? ""),
      targetWorkspace,
      role: String(body["role"] ?? "project_team_member"),
      ...(typeof body["customRoleId"] === "string" ? { customRoleId: body["customRoleId"] } : {}),
      ...(typeof body["departmentId"] === "string" ? { departmentId: body["departmentId"] } : {}),
      ...(typeof body["positionTitle"] === "string"
        ? { positionTitle: body["positionTitle"] }
        : {}),
      ...(typeof body["responsibilities"] === "string"
        ? { responsibilities: body["responsibilities"] }
        : {}),
      ...(typeof body["financeLevel"] === "string" &&
      isValidFinanceAccessLevel(body["financeLevel"])
        ? { financeLevel: body["financeLevel"] as FinanceAccessLevel }
        : {}),
      ...(allow ? { customAllowPermissions: allow } : {}),
      ...(deny ? { customDenyPermissions: deny } : {}),
      websiteOrigin: origin,
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ...result });
  }

  if (sub.startsWith("/team/members/") && method === "PATCH") {
    const denied =
      assertProjectTeamPermission(caller, "pt.team.manage") &&
      assertProjectTeamPermission(caller, "pt.roles.appoint");
    if (denied) return denied;
    const targetUid = decodeURIComponent(sub.slice("/team/members/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);

    // Support updating either Project Team member or Admin Panel member
    if (body["targetWorkspace"] === "admin_panel") {
      const adminRole =
        typeof body["role"] === "string" && isValidAdminRoleKey(body["role"])
          ? (body["role"] as AdminRoleKey)
          : undefined;
      const adminStatus =
        body["status"] === "active" ||
        body["status"] === "suspended" ||
        body["status"] === "removed"
          ? (body["status"] as AdminAccountStatus)
          : undefined;
      const result = await updateAdminRosterMember({
        caller: toBridgedAdminCaller(caller),
        targetUid,
        ...(adminRole ? { role: adminRole } : {}),
        ...(adminStatus ? { status: adminStatus } : {}),
        ...(Array.isArray(body["customAllowPermissions"])
          ? {
              customAllowPermissions: body["customAllowPermissions"].filter(
                (x): x is AdminPermissionKey => typeof x === "string",
              ),
            }
          : {}),
        ...(Array.isArray(body["customDenyPermissions"])
          ? {
              customDenyPermissions: body["customDenyPermissions"].filter(
                (x): x is AdminPermissionKey => typeof x === "string",
              ),
            }
          : {}),
        ...(typeof body["notes"] === "string" ? { notes: body["notes"] } : {}),
      });
      if (!result.ok) return jsonResponse({ error: result.message }, result.status);
      return jsonResponse({ ok: true, adminRecord: result.record });
    }

    const ptRole =
      typeof body["role"] === "string" && isValidProjectTeamRole(body["role"])
        ? (body["role"] as ProjectTeamRoleKey)
        : undefined;
    const ptStatus =
      body["status"] === "active" || body["status"] === "suspended" || body["status"] === "removed"
        ? body["status"]
        : undefined;
    const result = await updateProjectTeamMemberRecord({
      caller,
      targetUid,
      ...(ptRole ? { role: ptRole } : {}),
      ...(body["customRoleId"] !== undefined
        ? { customRoleId: body["customRoleId"] ? String(body["customRoleId"]) : null }
        : {}),
      ...(typeof body["departmentId"] === "string" ? { departmentId: body["departmentId"] } : {}),
      ...(typeof body["positionTitle"] === "string"
        ? { positionTitle: body["positionTitle"] }
        : {}),
      ...(typeof body["responsibilities"] === "string"
        ? { responsibilities: body["responsibilities"] }
        : {}),
      ...(typeof body["financeLevel"] === "string" &&
      isValidFinanceAccessLevel(body["financeLevel"])
        ? { financeLevel: body["financeLevel"] as FinanceAccessLevel }
        : {}),
      ...(ptStatus ? { status: ptStatus } : {}),
      ...(Array.isArray(body["customAllowPermissions"])
        ? {
            customAllowPermissions: body["customAllowPermissions"].filter(
              isValidProjectTeamPermission,
            ),
          }
        : {}),
      ...(Array.isArray(body["customDenyPermissions"])
        ? {
            customDenyPermissions: body["customDenyPermissions"].filter(
              isValidProjectTeamPermission,
            ),
          }
        : {}),
      ...(typeof body["reason"] === "string" ? { reason: body["reason"] } : {}),
      websiteOrigin: origin,
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, member: result.member });
  }

  if (sub === "/roles/custom" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.roles.customize");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const permissions = Array.isArray(body["permissions"])
      ? body["permissions"].filter(isValidProjectTeamPermission)
      : [];
    const result = await upsertProjectCustomRole({
      caller,
      ...(typeof body["roleId"] === "string" ? { roleId: body["roleId"] } : {}),
      label: String(body["label"] ?? ""),
      description: String(body["description"] ?? ""),
      workspaceTarget: body["workspaceTarget"] === "admin_panel" ? "admin_panel" : "project_team",
      financeLevel:
        typeof body["financeLevel"] === "string" && isValidFinanceAccessLevel(body["financeLevel"])
          ? (body["financeLevel"] as FinanceAccessLevel)
          : "none",
      permissions,
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, role: result.role });
  }

  // Products & Sales
  if (sub === "/products" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.products.view");
    if (denied) return denied;
    const [catalog, txData] = await Promise.all([
      listProductsAndSalesCatalog(),
      listAllAdminPaymentTransactions(120),
    ]);
    return jsonResponse({
      ok: true,
      ...catalog,
      recentTransactions: txData.transactions.slice(0, 30),
    });
  }

  if (sub === "/products" && method === "PUT") {
    const denied = assertProjectTeamPermission(caller, "pt.products.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await upsertProductCatalogOverride({
      caller,
      ...(typeof body["productId"] === "string" ? { productId: body["productId"] } : {}),
      ...(body["catalogType"] === "fc_topup" ||
      body["catalogType"] === "vip_subscription" ||
      body["catalogType"] === "custom"
        ? { catalogType: body["catalogType"] }
        : {}),
      name: String(body["name"] ?? ""),
      ...(typeof body["summary"] === "string" ? { summary: body["summary"] } : {}),
      ...(typeof body["badge"] === "string" ? { badge: body["badge"] } : {}),
      ...(typeof body["enabled"] === "boolean" ? { enabled: body["enabled"] } : {}),
      ...(typeof body["discountPercent"] === "number"
        ? { discountPercent: body["discountPercent"] }
        : {}),
      ...(body["overridePricesMinor"] && typeof body["overridePricesMinor"] === "object"
        ? {
            overridePricesMinor: body["overridePricesMinor"] as Partial<
              Record<SupportedCurrency, number>
            >,
          }
        : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, override: result.override });
  }

  // Community Management
  if (sub === "/community" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.community.view");
    if (denied) return denied;
    const data = await getCommunityOperationsData();
    return jsonResponse({ ok: true, ...data });
  }

  if (sub === "/community/events" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.community.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await createOrUpdateCommunityEvent({
      caller,
      ...(typeof body["id"] === "string" ? { id: body["id"] } : {}),
      title: String(body["title"] ?? ""),
      startsAt: String(body["startsAt"] ?? ""),
      ...(typeof body["location"] === "string" ? { location: body["location"] } : {}),
      description: String(body["description"] ?? ""),
      ...(typeof body["published"] === "boolean" ? { published: body["published"] } : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, event: result.event });
  }

  // Game Operations
  if (sub === "/game-ops" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.game_ops.view");
    if (denied) return denied;
    const data = await getGameOperationsData();
    return jsonResponse({ ok: true, ...data });
  }

  if (sub.startsWith("/game-ops/orders/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.game_ops.manage");
    if (denied) return denied;
    const orderId = decodeURIComponent(sub.slice("/game-ops/orders/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    if (body["action"] === "assign") {
      const result = await assignAdminDeliveryOrder({
        orderId,
        adminUid: caller.uid,
        adminEmail: caller.email,
        ...(typeof body["assigneeUid"] === "string" ? { assigneeUid: body["assigneeUid"] } : {}),
        ...(typeof body["assigneeEmail"] === "string"
          ? { assigneeEmail: body["assigneeEmail"] }
          : {}),
      });
      if (!result.ok) return jsonResponse({ error: result.message }, result.status);
      return jsonResponse({ ok: true, order: result.order });
    }
    const nextStatus = String(body["nextStatus"] ?? "") as OrderDeliveryStatus;
    if (!VALID_ORDER_STATUS.has(nextStatus)) {
      return jsonResponse({ error: "Invalid order delivery status." }, 400);
    }
    const result = await updateAdminOrderStatus({
      orderId,
      nextStatus,
      adminUid: caller.uid,
      adminEmail: caller.email,
      ...(typeof body["deliveryEvidence"] === "string"
        ? { deliveryEvidence: body["deliveryEvidence"] }
        : {}),
      ...(typeof body["adminNotes"] === "string" ? { adminNotes: body["adminNotes"] } : {}),
      ...(typeof body["reason"] === "string" ? { reason: body["reason"] } : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "payments",
      action: "game_ops_order_updated",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: orderId,
      summary: `Game Operations updated order ${orderId} -> ${nextStatus}.`,
    });
    return jsonResponse({ ...result });
  }

  // Customer Support
  if (sub === "/support" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.support.view");
    if (denied) return denied;
    const data = await getCustomerSupportData();
    return jsonResponse({ ok: true, ...data });
  }

  if (sub.startsWith("/support/requests/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.support.resolve");
    if (denied) return denied;
    const requestId = decodeURIComponent(sub.slice("/support/requests/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const status = body["status"];
    if (status !== "under_review" && status !== "approved" && status !== "rejected") {
      return jsonResponse({ error: "Status must be under_review, approved, or rejected." }, 400);
    }
    const result = await resolveAdminRequest({
      caller: toBridgedAdminCaller(caller),
      requestId,
      status,
      decisionNote: String(body["decisionNote"] ?? ""),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    await appendWebsiteActivityLog({
      category: "support",
      action: "support_request_resolved",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: requestId,
      summary: `Resolved support request/appeal ${requestId} as ${status}.`,
    });
    return jsonResponse({ ok: true, item: result.item });
  }

  if (sub.startsWith("/support/reports/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.support.resolve");
    if (denied) return denied;
    const reportId = decodeURIComponent(sub.slice("/support/reports/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const queueStatus = String(body["queueStatus"] ?? "") as ModerationQueueStatus;
    if (!VALID_MOD_QUEUE.has(queueStatus)) {
      return jsonResponse({ error: "Invalid moderation queue status." }, 400);
    }
    const result = await actOnModerationReport({
      caller: toBridgedAdminCaller(caller),
      reportId,
      queueStatus,
      ...(typeof body["actionSummary"] === "string"
        ? { actionSummary: body["actionSummary"] }
        : {}),
      ...(typeof body["responseToReporter"] === "string"
        ? { responseToReporter: body["responseToReporter"] }
        : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, report: result.report });
  }

  // Official Communications
  if (sub === "/communications" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.communications.view");
    if (denied) return denied;
    const [hub, emailLogs] = await Promise.all([
      getCommunicationsHub(),
      listEmailDeliveryLogs(100),
    ]);
    return jsonResponse({ ok: true, ...hub, automaticEmailLogs: emailLogs });
  }

  if (sub === "/communications/send" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.communications.send");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const result = await sendAdminOfficialEmail({
      caller: toBridgedAdminCaller(caller),
      toEmail: String(body["toEmail"] ?? ""),
      ...(typeof body["recipientUid"] === "string" ? { recipientUid: body["recipientUid"] } : {}),
      subject: String(body["subject"] ?? ""),
      bodyText: String(body["bodyText"] ?? ""),
      category: String(body["category"] ?? "Project Team Notice"),
    });
    await appendWebsiteActivityLog({
      category: "support",
      action: "official_communication_sent",
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: caller.roleLabel,
      targetLabel: String(body["toEmail"] ?? ""),
      summary: `Dispatched official email "${String(body["subject"] ?? "")}" to ${String(body["toEmail"] ?? "")} (${result.ok ? "sent" : "logged"}).`,
    });
    return jsonResponse(result, result.ok ? 200 : 400);
  }

  if (sub === "/communications/templates" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.communications.send");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const rawCat = String(body["category"] ?? "announcement");
    const category: CommunicationTemplate["category"] =
      rawCat === "disciplinary" ||
      rawCat === "receipt" ||
      rawCat === "appeal" ||
      rawCat === "citizen" ||
      rawCat === "announcement"
        ? rawCat
        : "announcement";
    const template = await upsertCommunicationTemplate({
      caller: toBridgedAdminCaller(caller),
      ...(typeof body["templateId"] === "string" ? { templateId: body["templateId"] } : {}),
      name: String(body["name"] ?? ""),
      category,
      subject: String(body["subject"] ?? ""),
      bodyText: String(body["bodyText"] ?? ""),
    });
    return jsonResponse({ ok: true, template });
  }

  // Global Account Records
  if (sub === "/accounts" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.accounts.view");
    if (denied) return denied;
    const data = await listGlobalAccountRecords({
      search: url.searchParams.get("search") ?? "",
      filter: url.searchParams.get("filter") ?? "all",
    });
    return jsonResponse({ ok: true, ...data });
  }

  if (sub.startsWith("/accounts/") && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.accounts.view");
    if (denied) return denied;
    const targetUid = decodeURIComponent(sub.slice("/accounts/".length));
    const dossierData = await getGlobalAccountDossier(targetUid);
    if (!dossierData.dossier) {
      return jsonResponse({ error: "Account dossier not found." }, 404);
    }
    return jsonResponse({ ok: true, ...dossierData });
  }

  if (sub.startsWith("/accounts/") && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.accounts.manage");
    if (denied) return denied;
    const targetUid = decodeURIComponent(sub.slice("/accounts/".length));
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);

    if (typeof body["accountStatus"] === "string") {
      const accountStatus = body["accountStatus"] as MemberAccountStatus;
      if (!VALID_ACCOUNT_STATUS.has(accountStatus)) {
        return jsonResponse({ error: "Invalid member account status." }, 400);
      }
      const res = await updateMemberRestrictionOrSuspension({
        caller: toBridgedAdminCaller(caller),
        targetUid,
        accountStatus,
        reason: String(body["reason"] ?? "Updated from Project Team Global Account Records"),
      });
      if (!res.ok) return jsonResponse({ error: res.message }, res.status);
      await appendWebsiteActivityLog({
        category: "profile",
        action: `account_status_${accountStatus}`,
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: caller.roleLabel,
        targetUid,
        summary: `Updated account ${targetUid} status to ${accountStatus}.`,
      });
      return jsonResponse({ ok: true, governance: res.governance });
    }

    const res = await updateMemberGovernance({
      caller: toBridgedAdminCaller(caller),
      targetUid,
      ...(typeof body["username"] === "string" ? { username: body["username"] } : {}),
      ...(typeof body["inGameId"] === "string" ? { inGameId: body["inGameId"] } : {}),
      ...(typeof body["factionOrDepartment"] === "string"
        ? { factionOrDepartment: body["factionOrDepartment"] }
        : {}),
      ...(typeof body["citizenStatus"] === "string" &&
      VALID_CITIZEN_STATUS.has(body["citizenStatus"] as CitizenStatus)
        ? { citizenStatus: body["citizenStatus"] as CitizenStatus }
        : {}),
      ...(typeof body["memberCategory"] === "string" &&
      VALID_MEMBER_CATEGORY.has(body["memberCategory"] as MemberCategory)
        ? { memberCategory: body["memberCategory"] as MemberCategory }
        : {}),
    });
    if (!res.ok) return jsonResponse({ error: res.message }, res.status);
    return jsonResponse({ ok: true, governance: res.governance });
  }

  // Project Team History
  if (sub === "/history" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.history.view");
    if (denied) return denied;
    const [rosterData, roleLogs] = await Promise.all([
      listProjectTeamRosterAndHistory(),
      listWebsiteActivityLogs({ category: "roles", limit: 200 }),
    ]);
    return jsonResponse({
      ok: true,
      roster: rosterData.roster,
      departments: rosterData.departments,
      historyLogs: roleLogs.logs,
    });
  }

  // Security & Website Activity Logs
  if (sub === "/activity-logs" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.security_logs.view");
    if (denied) return denied;
    const result = await listWebsiteActivityLogs({
      category: url.searchParams.get("category") ?? "all",
      search: url.searchParams.get("search") ?? "",
      dateFrom: url.searchParams.get("dateFrom") ?? "",
      dateTo: url.searchParams.get("dateTo") ?? "",
      limit: 250,
    });
    if (url.searchParams.get("format") === "csv") {
      return new Response(result.csvText, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="free-city-activity-logs.csv"',
          "cache-control": "no-store",
        },
      });
    }
    return jsonResponse({ ok: true, logs: result.logs });
  }

  // Documents & Resources Repository
  if (sub === "/documents" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.documents.view");
    if (denied) return denied;
    const documents = await listProjectDocuments(caller, url.searchParams.get("folder") ?? "all");
    return jsonResponse({ ok: true, documents });
  }

  if (sub === "/documents" && method === "POST") {
    const denied = assertProjectTeamPermission(caller, "pt.documents.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const accessLevel = VALID_DOC_ACCESS.has(
      body["accessLevel"] as
        "all_project_team" | "department_heads" | "finance_only" | "founder_only",
    )
      ? (body["accessLevel"] as
          "all_project_team" | "department_heads" | "finance_only" | "founder_only")
      : "all_project_team";
    const category = VALID_DOC_CATEGORY.has(
      body["category"] as
        "policy" | "proposal" | "financial_statement" | "operations_sop" | "meeting_notes",
    )
      ? (body["category"] as
          "policy" | "proposal" | "financial_statement" | "operations_sop" | "meeting_notes")
      : "policy";

    const result = await upsertProjectDocument({
      caller,
      ...(typeof body["docId"] === "string" ? { docId: body["docId"] } : {}),
      title: String(body["title"] ?? ""),
      folder: String(body["folder"] ?? "General Policies"),
      category,
      content: String(body["content"] ?? ""),
      accessLevel,
      ...(typeof body["attachmentName"] === "string"
        ? { attachmentName: body["attachmentName"] }
        : {}),
      ...(typeof body["attachmentUrl"] === "string"
        ? { attachmentUrl: body["attachmentUrl"] }
        : {}),
      ...(typeof body["revisionNote"] === "string" ? { revisionNote: body["revisionNote"] } : {}),
    });
    if (!result.ok) return jsonResponse({ error: result.message }, result.status);
    return jsonResponse({ ok: true, document: result.document });
  }

  if (sub.startsWith("/documents/") && method === "DELETE") {
    const denied = assertProjectTeamPermission(caller, "pt.documents.manage");
    if (denied) return denied;
    const docId = decodeURIComponent(sub.slice("/documents/".length));
    await deleteProjectDocument({ caller, docId });
    return jsonResponse({ ok: true });
  }

  // Workspace Settings (non-secret operational settings only; NO API keys/secrets exposed!)
  if (sub === "/settings" && method === "GET") {
    const denied = assertProjectTeamPermission(caller, "pt.settings.view");
    if (denied) return denied;
    const [settings, firestoreAdminConfigured] = await Promise.all([
      getWorkspaceSettings(),
      isFirestoreAdminConfigured(),
    ]);
    return jsonResponse({
      ok: true,
      settings,
      environmentHealth: {
        firestoreAdminConfigured,
        paystackConfigured: Boolean(process.env["PAYSTACK_SECRET_KEY"]?.trim()),
        discordBotConfigured: Boolean(process.env["FREE_CITY_BOT_API_URL"]?.trim()),
        emailTransportConfigured: Boolean(
          process.env["GMAIL_CLIENT_ID"]?.trim() || process.env["RESEND_API_KEY"]?.trim(),
        ),
      },
    });
  }

  if (sub === "/settings" && method === "PATCH") {
    const denied = assertProjectTeamPermission(caller, "pt.settings.manage");
    if (denied) return denied;
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ error: "Invalid JSON body." }, 400);
    const settings = await updateWorkspaceSettings({
      caller,
      patch: {
        ...(typeof body["workspaceName"] === "string"
          ? { workspaceName: body["workspaceName"] }
          : {}),
        ...(typeof body["sidebarCompactDefault"] === "boolean"
          ? { sidebarCompactDefault: body["sidebarCompactDefault"] }
          : {}),
        ...(typeof body["dualApprovalThresholdMinor"] === "number"
          ? { dualApprovalThresholdMinor: body["dualApprovalThresholdMinor"] }
          : {}),
        ...(typeof body["auditRetentionDays"] === "number"
          ? { auditRetentionDays: body["auditRetentionDays"] }
          : {}),
        ...(typeof body["autoSendWelcomeEmail"] === "boolean"
          ? { autoSendWelcomeEmail: body["autoSendWelcomeEmail"] }
          : {}),
        ...(typeof body["autoSendAppointmentEmail"] === "boolean"
          ? { autoSendAppointmentEmail: body["autoSendAppointmentEmail"] }
          : {}),
        ...(typeof body["autoSendFinancialEmails"] === "boolean"
          ? { autoSendFinancialEmails: body["autoSendFinancialEmails"] }
          : {}),
        ...(typeof body["supportSlaHours"] === "number"
          ? { supportSlaHours: body["supportSlaHours"] }
          : {}),
        ...(typeof body["documentRetentionPolicy"] === "string"
          ? { documentRetentionPolicy: body["documentRetentionPolicy"] }
          : {}),
      },
    });
    return jsonResponse({ ok: true, settings });
  }

  return jsonResponse({ error: "Project Team API endpoint not found." }, 404);
}
