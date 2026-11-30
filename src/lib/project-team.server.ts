// Server-only Free City Project Team Control Center Engine:
// Strict account experience separation, Project Team roster & departments, Roadmap,
// Website Customization Studio, Products & Sales, Global Account Records, Security/Activity Logs,
// Documents Repository, and Workspace Settings (no raw API secrets exposed).
import { createHash } from "node:crypto";
import {
  ADMIN_ROLE_LABELS,
  isValidAdminRoleKey,
  type AdminCallerContext,
  type AdminRoleKey,
  type AdminRosterRecord,
  type EnrichedMemberSummary,
  type MemberFullDossier,
} from "./admin";
import {
  actOnModerationReport,
  appointAdminMember,
  getCommunicationsHub,
  getMemberFullDossier,
  listAdminRequests,
  listDisciplinaryRecords,
  listModerationReports,
  listRegisteredUserProfilesForServer,
  loadAllEnrichedMembers,
  resolveAdminRequest,
  resolveServerAdminContext,
  sendAdminOfficialEmail,
  updateAdminRosterMember,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
  upsertCommunicationTemplate,
} from "./admin.server";
import { probeRailwayBotHealth, railwayBotEnv } from "./freecity-bot.server";
import type { CommunityEventDoc, UserProfileDoc } from "./firebase";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListDocs,
  firestoreSetDoc,
  getDesignatedOwnerConfig,
  isDesignatedOwnerIdentityRecord,
  isFirestoreAdminConfigured,
  isServerDesignatedOwner,
  type VerifiedFirebaseUser,
} from "./firebase-admin.server";
import {
  computeFreeCityBankSummary,
  listBankExpenses,
  listBankWithdrawals,
} from "./free-city-bank.server";
import { SUPPORTED_CURRENCIES, TOP_UP_PACKAGES, type SupportedCurrency } from "./payments";
import {
  assignAdminDeliveryOrder,
  listAdminDeliveryOrders,
  listAllAdminPaymentTransactions,
  updateAdminOrderStatus,
} from "./paystack.server";
import {
  ALL_PROJECT_TEAM_PERMISSIONS,
  createDefaultWebsiteCustomizationConfig,
  DEFAULT_PROJECT_DEPARTMENTS,
  getVisibleProjectTeamSections,
  hasProjectTeamPermission,
  isValidFinanceAccessLevel,
  isValidProjectTeamPermission,
  isValidProjectTeamRole,
  PROJECT_TEAM_ROLE_LABELS,
  resolveAccountExperiencePrecedence,
  resolveEffectiveProjectTeamPermissions,
  type FinanceAccessLevel,
  type ProductCatalogItemRecord,
  type ProjectCustomRoleRecord,
  type ProjectDepartmentRecord,
  type ProjectDocumentRecord,
  type ProjectRoadmapPhaseRecord,
  type ProjectRoadmapTaskRecord,
  type ProjectTeamCallerContext,
  type ProjectTeamMemberRecord,
  type ProjectTeamPermissionKey,
  type ProjectTeamRoleKey,
  type RoadmapPriority,
  type RoadmapStatus,
  type WebsiteActivityCategory,
  type WebsiteActivityLogRecord,
  type WebsiteCustomizationConfig,
  type WebsiteCustomizationHistoryItem,
  type WorkspaceSessionContext,
  type WorkspaceSettingsRecord,
} from "./project-team";
import {
  listEmailDeliveryLogs,
  sendAdminAppointmentEmail,
  sendProjectTeamAppointmentEmail,
  sendRoleStatusChangeEmail,
} from "./project-team-emails.server";
import { VIP_TITAN_PACKAGES } from "./vip";

const COLLECTION_PT_ROSTER = "projectTeamRoster";
const COLLECTION_PT_DEPARTMENTS = "projectDepartments";
const COLLECTION_PT_CUSTOM_ROLES = "projectCustomRoles";
const COLLECTION_PT_PHASES = "projectRoadmapPhases";
const COLLECTION_PT_TASKS = "projectRoadmapTasks";
const COLLECTION_CUSTOMIZATIONS = "websiteCustomizations";
const COLLECTION_PRODUCT_OVERRIDES = "productCatalogOverrides";
const COLLECTION_DOCUMENTS = "projectDocuments";
const COLLECTION_ACTIVITY_LOGS = "websiteActivityLogs";
const COLLECTION_WORKSPACE_SETTINGS = "workspaceSettings";

type StoredProductOverride = {
  productId: string;
  catalogType: "fc_topup" | "vip_subscription" | "custom";
  name: string;
  summary: string;
  badge: string;
  enabled: boolean;
  discountPercent: number;
  defaultPricesMinor?: Record<SupportedCurrency, number>;
  overridePricesMinor: Partial<Record<SupportedCurrency, number>>;
  updatedByEmail: string;
  updatedAt: string;
};

const memPtRoster = new Map<string, ProjectTeamMemberRecord>();
const memDepartments = new Map<string, ProjectDepartmentRecord>();
const memCustomRoles = new Map<string, ProjectCustomRoleRecord>();
const memPhases = new Map<string, ProjectRoadmapPhaseRecord>();
const memTasks = new Map<string, ProjectRoadmapTaskRecord>();
const memCustomizations = new Map<string, Record<string, unknown>>();
const memProductOverrides = new Map<string, StoredProductOverride>();
const memDocuments = new Map<string, ProjectDocumentRecord>();
const memActivityLogs = new Map<string, WebsiteActivityLogRecord>();
const memEvents = new Map<string, CommunityEventDoc & { id: string }>();
let memWorkspaceSettings: WorkspaceSettingsRecord | null = null;

export function resetProjectTeamRuntimeForTests(): void {
  memPtRoster.clear();
  memDepartments.clear();
  memCustomRoles.clear();
  memPhases.clear();
  memTasks.clear();
  memCustomizations.clear();
  memProductOverrides.clear();
  memDocuments.clear();
  memActivityLogs.clear();
  memEvents.clear();
  memWorkspaceSettings = null;
}

export function seedProjectTeamMemberForTests(record: ProjectTeamMemberRecord): void {
  memPtRoster.set(record.uid, structuredClone(record));
}

function makeId(prefix: string, seed: string): string {
  const digest = createHash("sha256")
    .update(`${prefix}:${seed}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 10);
  return `${prefix}_${Date.now()}_${digest}`;
}

async function listCol<T extends Record<string, unknown>>(
  collection: string,
  memMap: Map<string, T>,
  idField: keyof T,
  limit = 250,
): Promise<T[]> {
  const adminReady = await isFirestoreAdminConfigured();
  let dbRows: T[] = [];
  if (adminReady) {
    dbRows = await firestoreListDocs<T>(collection, limit).catch(() => []);
  }
  const merged = new Map<string, T>();
  for (const row of dbRows) {
    const id = String(row[idField] ?? (row as Record<string, unknown>)["id"] ?? "");
    if (id) merged.set(id, row);
  }
  for (const [id, mem] of memMap.entries()) {
    merged.set(id, structuredClone(mem));
  }
  return Array.from(merged.values());
}

async function readColDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  memMap: Map<string, T>,
): Promise<T | null> {
  const mem = memMap.get(docId);
  if (mem) return structuredClone(mem);
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    return firestoreGetDoc<T>(collection, docId).catch(() => null);
  }
  return null;
}

async function writeColDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  memMap: Map<string, T>,
): Promise<void> {
  memMap.set(docId, structuredClone(data));
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    await firestoreSetDoc(collection, docId, data);
  }
}

async function deleteColDoc(
  collection: string,
  docId: string,
  memMap: Map<string, unknown>,
): Promise<void> {
  memMap.delete(docId);
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    await firestoreDeleteDoc(collection, docId).catch(() => {});
  }
}

function stripControlChars(input: string): string {
  let result = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      result += input[i];
    }
  }
  return result;
}

function sanitizePlainText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return stripControlChars(raw.replace(/<[^>]*>/g, ""))
    .trim()
    .slice(0, maxLen);
}

function sanitizeSafeAssetUrl(raw: unknown, fallback = ""): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export async function appendWebsiteActivityLog(params: {
  category: WebsiteActivityCategory;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetUid?: string;
  targetLabel?: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
}): Promise<WebsiteActivityLogRecord> {
  const occurredAt = new Date().toISOString();
  const logId = makeId("act", `${params.action}:${params.actorUid}`);
  const record: WebsiteActivityLogRecord = {
    logId,
    category: params.category,
    action: params.action,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    ...(params.targetUid ? { targetUid: params.targetUid } : {}),
    ...(params.targetLabel ? { targetLabel: params.targetLabel } : {}),
    summary: sanitizePlainText(params.summary, 400),
    ...(params.metadata ? { metadata: params.metadata } : {}),
    occurredAt,
  };
  await writeColDoc(COLLECTION_ACTIVITY_LOGS, logId, record, memActivityLogs);
  return record;
}

export async function listWebsiteActivityLogs(filters?: {
  category?: string;
  actorUid?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}): Promise<{ logs: WebsiteActivityLogRecord[]; csvText: string }> {
  const all = await listCol<WebsiteActivityLogRecord>(
    COLLECTION_ACTIVITY_LOGS,
    memActivityLogs,
    "logId",
    Math.min(500, filters?.limit ?? 250),
  );
  const q = (filters?.search ?? "").trim().toLowerCase();
  const cat = (filters?.category ?? "").trim().toLowerCase();
  const actorFilter = (filters?.actorUid ?? "").trim();
  const fromMs = filters?.dateFrom ? Date.parse(filters.dateFrom) : NaN;
  const toMs = filters?.dateTo ? Date.parse(filters.dateTo) : NaN;

  const filtered = all
    .filter((item) => {
      if (cat && cat !== "all" && item.category !== cat) return false;
      if (actorFilter && item.actorUid !== actorFilter && item.targetUid !== actorFilter) {
        return false;
      }
      const itemMs = Date.parse(item.occurredAt);
      if (!Number.isNaN(fromMs) && itemMs < fromMs) return false;
      if (!Number.isNaN(toMs) && itemMs > toMs + 86_400_000) return false;
      if (q) {
        const hay = [
          item.logId,
          item.category,
          item.action,
          item.actorEmail,
          item.actorUid,
          item.targetLabel ?? "",
          item.summary,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));

  const csvLines = [
    [
      "LogId",
      "OccurredAt",
      "Category",
      "Action",
      "ActorEmail",
      "ActorRole",
      "Target",
      "Summary",
    ].join(","),
    ...filtered.map((row) =>
      [
        row.logId,
        row.occurredAt,
        row.category,
        row.action,
        `"${row.actorEmail.replace(/"/g, '""')}"`,
        `"${row.actorRole.replace(/"/g, '""')}"`,
        `"${(row.targetLabel ?? "").replace(/"/g, '""')}"`,
        `"${row.summary.replace(/"/g, '""')}"`,
      ].join(","),
    ),
  ];

  return { logs: filtered, csvText: csvLines.join("\n") };
}

export async function getWorkspaceSettings(): Promise<WorkspaceSettingsRecord> {
  const adminReady = await isFirestoreAdminConfigured();
  if (memWorkspaceSettings) return structuredClone(memWorkspaceSettings);
  if (adminReady) {
    const dbDoc = await firestoreGetDoc<WorkspaceSettingsRecord>(
      COLLECTION_WORKSPACE_SETTINGS,
      "global",
    ).catch(() => null);
    if (dbDoc) {
      memWorkspaceSettings = structuredClone(dbDoc);
      return dbDoc;
    }
  }
  return {
    configId: "global",
    workspaceName: "Free City Project Team Control Center",
    sidebarCompactDefault: false,
    dualApprovalThresholdMinor: 5_000_000, // ₦50,000 default second-approval threshold
    auditRetentionDays: 365,
    autoSendWelcomeEmail: true,
    autoSendAppointmentEmail: true,
    autoSendFinancialEmails: true,
    supportSlaHours: 24,
    documentRetentionPolicy:
      "Permanent internal project archive; founder authorization required for removal.",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

export async function updateWorkspaceSettings(params: {
  caller: ProjectTeamCallerContext;
  patch: Partial<WorkspaceSettingsRecord>;
}): Promise<WorkspaceSettingsRecord> {
  const current = await getWorkspaceSettings();
  const next: WorkspaceSettingsRecord = {
    configId: "global",
    workspaceName: sanitizePlainText(params.patch.workspaceName, 100) || current.workspaceName,
    sidebarCompactDefault:
      typeof params.patch.sidebarCompactDefault === "boolean"
        ? params.patch.sidebarCompactDefault
        : current.sidebarCompactDefault,
    dualApprovalThresholdMinor:
      typeof params.patch.dualApprovalThresholdMinor === "number" &&
      Number.isFinite(params.patch.dualApprovalThresholdMinor) &&
      params.patch.dualApprovalThresholdMinor >= 0
        ? Math.round(params.patch.dualApprovalThresholdMinor)
        : current.dualApprovalThresholdMinor,
    auditRetentionDays:
      typeof params.patch.auditRetentionDays === "number" &&
      params.patch.auditRetentionDays >= 30 &&
      params.patch.auditRetentionDays <= 3650
        ? Math.round(params.patch.auditRetentionDays)
        : current.auditRetentionDays,
    autoSendWelcomeEmail:
      typeof params.patch.autoSendWelcomeEmail === "boolean"
        ? params.patch.autoSendWelcomeEmail
        : current.autoSendWelcomeEmail,
    autoSendAppointmentEmail:
      typeof params.patch.autoSendAppointmentEmail === "boolean"
        ? params.patch.autoSendAppointmentEmail
        : current.autoSendAppointmentEmail,
    autoSendFinancialEmails:
      typeof params.patch.autoSendFinancialEmails === "boolean"
        ? params.patch.autoSendFinancialEmails
        : current.autoSendFinancialEmails,
    supportSlaHours:
      typeof params.patch.supportSlaHours === "number" &&
      params.patch.supportSlaHours >= 1 &&
      params.patch.supportSlaHours <= 168
        ? Math.round(params.patch.supportSlaHours)
        : current.supportSlaHours,
    documentRetentionPolicy:
      sanitizePlainText(params.patch.documentRetentionPolicy, 400) ||
      current.documentRetentionPolicy,
    updatedByEmail: params.caller.email,
    updatedAt: new Date().toISOString(),
  };

  memWorkspaceSettings = structuredClone(next);
  const adminReady = await isFirestoreAdminConfigured();
  if (adminReady) {
    await firestoreSetDoc(COLLECTION_WORKSPACE_SETTINGS, "global", next);
  }
  await appendWebsiteActivityLog({
    category: "security",
    action: "workspace_settings_updated",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    summary: `Updated workspace operational settings (Dual-approval threshold: ${next.dualApprovalThresholdMinor} minor).`,
  });
  return next;
}

export async function listProjectDepartments(): Promise<ProjectDepartmentRecord[]> {
  const existing = await listCol<ProjectDepartmentRecord>(
    COLLECTION_PT_DEPARTMENTS,
    memDepartments,
    "departmentId",
    100,
  );
  if (existing.length > 0) {
    return existing.sort((a, b) => a.name.localeCompare(b.name));
  }
  const nowIso = new Date().toISOString();
  const seeded: ProjectDepartmentRecord[] = DEFAULT_PROJECT_DEPARTMENTS.map((d) => ({
    departmentId: d.departmentId,
    name: d.name,
    description: d.description,
    isDefault: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
  for (const dept of seeded) {
    memDepartments.set(dept.departmentId, structuredClone(dept));
  }
  return seeded;
}

export async function upsertProjectDepartment(params: {
  caller: ProjectTeamCallerContext;
  departmentId?: string;
  name: string;
  description: string;
  leadUid?: string | null;
  leadName?: string | null;
}): Promise<
  { ok: true; department: ProjectDepartmentRecord } | { ok: false; status: number; message: string }
> {
  const cleanName = sanitizePlainText(params.name, 100);
  if (cleanName.length < 2) {
    return { ok: false, status: 400, message: "Department name must be at least 2 characters." };
  }
  const nowIso = new Date().toISOString();
  const departmentId =
    params.departmentId?.trim() ||
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) ||
    makeId("dept", cleanName);
  const existing = await readColDoc<ProjectDepartmentRecord>(
    COLLECTION_PT_DEPARTMENTS,
    departmentId,
    memDepartments,
  );
  const department: ProjectDepartmentRecord = {
    departmentId,
    name: cleanName,
    description: sanitizePlainText(params.description, 400),
    ...(params.leadUid !== undefined
      ? { leadUid: params.leadUid }
      : existing?.leadUid
        ? { leadUid: existing.leadUid }
        : {}),
    ...(params.leadName !== undefined
      ? { leadName: params.leadName }
      : existing?.leadName
        ? { leadName: existing.leadName }
        : {}),
    isDefault: existing?.isDefault ?? false,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_PT_DEPARTMENTS, departmentId, department, memDepartments);
  await appendWebsiteActivityLog({
    category: "roles",
    action: existing ? "department_updated" : "department_created",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: department.name,
    summary: `${existing ? "Updated" : "Created"} department "${department.name}".`,
  });
  return { ok: true, department };
}

export async function listProjectCustomRoles(): Promise<ProjectCustomRoleRecord[]> {
  const rows = await listCol<ProjectCustomRoleRecord>(
    COLLECTION_PT_CUSTOM_ROLES,
    memCustomRoles,
    "roleId",
    100,
  );
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}

export async function upsertProjectCustomRole(params: {
  caller: ProjectTeamCallerContext;
  roleId?: string;
  label: string;
  description: string;
  workspaceTarget: "project_team" | "admin_panel";
  financeLevel: FinanceAccessLevel;
  permissions: ProjectTeamPermissionKey[];
}): Promise<
  { ok: true; role: ProjectCustomRoleRecord } | { ok: false; status: number; message: string }
> {
  const label = sanitizePlainText(params.label, 80);
  if (label.length < 2) {
    return { ok: false, status: 400, message: "Role title must be at least 2 characters." };
  }
  const cleanPerms = (params.permissions ?? []).filter(isValidProjectTeamPermission);
  const nowIso = new Date().toISOString();
  const roleId =
    params.roleId?.trim() ||
    `role_${label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40)}`;
  const existing = await readColDoc<ProjectCustomRoleRecord>(
    COLLECTION_PT_CUSTOM_ROLES,
    roleId,
    memCustomRoles,
  );
  const role: ProjectCustomRoleRecord = {
    roleId,
    label,
    description: sanitizePlainText(params.description, 300),
    workspaceTarget: params.workspaceTarget === "admin_panel" ? "admin_panel" : "project_team",
    financeLevel: isValidFinanceAccessLevel(params.financeLevel) ? params.financeLevel : "none",
    permissions: cleanPerms.length > 0 ? cleanPerms : ["pt.overview.view"],
    createdByUid: existing?.createdByUid ?? params.caller.uid,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_PT_CUSTOM_ROLES, roleId, role, memCustomRoles);
  await appendWebsiteActivityLog({
    category: "roles",
    action: existing ? "custom_role_updated" : "custom_role_created",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: role.label,
    summary: `Saved custom role "${role.label}" (${role.permissions.length} permissions).`,
  });
  return { ok: true, role };
}

/**
 * Resolves the authoritative workspace experience context for any verified Firebase user.
 * Enforces strict separation:
 * 1. Founder/Owner -> Project Team Control Center ONLY (primaryPath: /project-team)
 * 2. Active Project Team Member -> Project Team Control Center ONLY (blocked from citizen portal)
 * 3. Active Administrator / Website Moderator -> Normal Member Portal + Administrator Panel link (blocked from PT)
 * 4. Regular Citizen / VIP Member -> Normal Member Portal ONLY
 */
export async function resolveWorkspaceSession(
  user: VerifiedFirebaseUser,
): Promise<WorkspaceSessionContext> {
  const isOwner = isServerDesignatedOwner(user);
  const [ptEntry, customRoles, adminCaller] = await Promise.all([
    readColDoc<ProjectTeamMemberRecord>(COLLECTION_PT_ROSTER, user.uid, memPtRoster),
    listProjectCustomRoles(),
    resolveServerAdminContext(user).catch(() => null),
  ]);

  const hasActiveAdminRole = Boolean(
    adminCaller?.isAuthorizedAdmin && adminCaller.status === "active" && !isOwner,
  );
  const ptStatus = isOwner ? "active" : (ptEntry?.status ?? null);
  const precedence = resolveAccountExperiencePrecedence({
    isDesignatedOwner: isOwner,
    projectTeamStatus: ptStatus,
    hasActiveAdminRole,
  });

  const profile = await firestoreGetDoc<UserProfileDoc>("users", user.uid).catch(() => null);
  const displayName =
    ptEntry?.displayName ||
    profile?.fullName ||
    adminCaller?.displayName ||
    user.email.split("@")[0] ||
    "Member";

  let projectTeamCaller: ProjectTeamCallerContext | null = null;
  if (precedence.canAccessProjectTeam) {
    const customRole = ptEntry?.customRoleId
      ? customRoles.find((r) => r.roleId === ptEntry.customRoleId)
      : undefined;
    const role: ProjectTeamRoleKey = isOwner
      ? "founder"
      : ptEntry && isValidProjectTeamRole(ptEntry.role)
        ? ptEntry.role
        : "project_team_member";
    const permissions = resolveEffectiveProjectTeamPermissions({
      role,
      financeLevel: isOwner ? "financial_approver" : (ptEntry?.financeLevel ?? "none"),
      customAllowPermissions: ptEntry?.customAllowPermissions ?? [],
      customDenyPermissions: ptEntry?.customDenyPermissions ?? [],
      ...(customRole?.permissions ? { customRolePermissions: customRole.permissions } : {}),
      isDesignatedOwner: isOwner,
    });
    projectTeamCaller = {
      uid: user.uid,
      email: user.email,
      displayName,
      avatarUrl: ptEntry?.avatarUrl ?? profile?.avatarUrl ?? null,
      isDesignatedOwner: isOwner,
      experience: isOwner ? "founder" : "project_team",
      role,
      roleLabel: isOwner
        ? "Founder"
        : customRole?.label || ptEntry?.roleLabel || PROJECT_TEAM_ROLE_LABELS[role],
      departmentId: isOwner
        ? "executive_leadership"
        : ptEntry?.departmentId || "project_management",
      positionTitle: isOwner
        ? "Founder & Project Owner"
        : ptEntry?.positionTitle || PROJECT_TEAM_ROLE_LABELS[role],
      financeLevel: isOwner ? "financial_approver" : (ptEntry?.financeLevel ?? "none"),
      status: "active",
      permissions,
      visibleSections: getVisibleProjectTeamSections(permissions),
      appointedAt: ptEntry?.appointedAt ?? null,
    };
  }

  return {
    uid: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
    displayName,
    experience: precedence.experience,
    primaryPath: precedence.primaryPath,
    canAccessProjectTeam: precedence.canAccessProjectTeam,
    canAccessAdminPanel: precedence.canAccessAdminPanel,
    canAccessCitizenPortal: precedence.canAccessCitizenPortal,
    projectTeamCaller,
    adminCaller:
      precedence.canAccessAdminPanel && adminCaller?.isAuthorizedAdmin ? adminCaller : null,
  };
}

export function assertProjectTeamPermission(
  caller: ProjectTeamCallerContext | null,
  permission: ProjectTeamPermissionKey,
): Response | null {
  if (!caller || !caller.permissions) {
    return new Response(JSON.stringify({ error: "Project Team Control Center access required." }), {
      status: 403,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
  if (!hasProjectTeamPermission(caller.permissions, permission)) {
    return new Response(
      JSON.stringify({ error: `Missing required Project Team permission: ${permission}` }),
      {
        status: 403,
        headers: { "content-type": "application/json; charset=utf-8" },
      },
    );
  }
  return null;
}

export async function listProjectTeamRosterAndHistory(): Promise<{
  roster: ProjectTeamMemberRecord[];
  departments: ProjectDepartmentRecord[];
  customRoles: ProjectCustomRoleRecord[];
  adminRoster: EnrichedMemberSummary[];
}> {
  const ownerConfig = getDesignatedOwnerConfig();
  const [rosterRows, departments, customRoles, enrichedMembers] = await Promise.all([
    listCol<ProjectTeamMemberRecord>(COLLECTION_PT_ROSTER, memPtRoster, "uid", 150),
    listProjectDepartments(),
    listProjectCustomRoles(),
    loadAllEnrichedMembers(),
  ]);

  const ownerIncluded = rosterRows.some((r) => r.uid === ownerConfig.ownerUid);
  const fullRoster: ProjectTeamMemberRecord[] = ownerIncluded
    ? rosterRows
    : [
        {
          uid: ownerConfig.ownerUid,
          email: ownerConfig.ownerEmail,
          displayName: "Free City Founder",
          role: "founder",
          roleLabel: "Founder",
          departmentId: "executive_leadership",
          positionTitle: "Founder & Project Owner",
          responsibilities: "Ultimate authority over Free City project, Bank, team, and security.",
          financeLevel: "financial_approver",
          status: "active",
          customAllowPermissions: [],
          customDenyPermissions: [],
          permissions: [...ALL_PROJECT_TEAM_PERMISSIONS],
          appointedByUid: ownerConfig.ownerUid,
          appointedByEmail: ownerConfig.ownerEmail,
          appointedAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        ...rosterRows,
      ];

  const enrichedRoster = fullRoster.map((member) => {
    const customRole = member.customRoleId
      ? customRoles.find((r) => r.roleId === member.customRoleId)
      : undefined;
    const isOwner =
      member.uid === ownerConfig.ownerUid ||
      isDesignatedOwnerIdentityRecord(member.uid, member.email);
    return {
      ...member,
      roleLabel: isOwner
        ? "Founder"
        : customRole?.label ||
          member.roleLabel ||
          PROJECT_TEAM_ROLE_LABELS[member.role] ||
          member.role,
      permissions: resolveEffectiveProjectTeamPermissions({
        role: member.role,
        financeLevel: member.financeLevel,
        customAllowPermissions: member.customAllowPermissions,
        customDenyPermissions: member.customDenyPermissions,
        ...(customRole?.permissions ? { customRolePermissions: customRole.permissions } : {}),
        isDesignatedOwner: isOwner,
      }),
    };
  });

  const adminRoster = enrichedMembers.filter(
    (m) =>
      Boolean(m.adminRole) &&
      m.uid !== ownerConfig.ownerUid &&
      !isDesignatedOwnerIdentityRecord(m.uid, m.email),
  );
  return {
    roster: enrichedRoster,
    departments,
    customRoles,
    adminRoster,
  };
}

export async function appointMemberToRole(params: {
  caller: ProjectTeamCallerContext;
  targetIdentifier: string;
  targetWorkspace: "project_team" | "admin_panel";
  role: string;
  customRoleId?: string;
  departmentId?: string;
  positionTitle?: string;
  responsibilities?: string;
  financeLevel?: FinanceAccessLevel;
  customAllowPermissions?: ProjectTeamPermissionKey[];
  customDenyPermissions?: ProjectTeamPermissionKey[];
  websiteOrigin: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      targetWorkspace: "project_team" | "admin_panel";
      member?: ProjectTeamMemberRecord;
      adminRecord?: AdminRosterRecord;
      emailStatus: string;
    }
  | { ok: false; status: number; message: string }
> {
  const cleanIdent = params.targetIdentifier.trim();
  if (!cleanIdent) {
    return {
      ok: false,
      status: 400,
      message: "Provide an existing member UID or registered email.",
    };
  }

  const profiles = await listRegisteredUserProfilesForServer();
  const found: UserProfileDoc | undefined =
    profiles.find((p) => p.uid === cleanIdent) ??
    profiles.find((p) => (p.email ?? "").trim().toLowerCase() === cleanIdent.toLowerCase());

  if (!found) {
    return {
      ok: false,
      status: 404,
      message: "No registered Free City account matched that UID or email address.",
    };
  }

  const ownerConfig = getDesignatedOwnerConfig();
  if (
    found.uid === ownerConfig.ownerUid ||
    isDesignatedOwnerIdentityRecord(found.uid, found.email ?? "")
  ) {
    return {
      ok: false,
      status: 403,
      message: "Designated Founder/Owner authority cannot be reassigned or modified.",
    };
  }
  if (found.uid === params.caller.uid && !params.caller.isDesignatedOwner) {
    return {
      ok: false,
      status: 403,
      message: "Self-appointment and self-promotion are strictly blocked.",
    };
  }

  // Admin Pool appointment: preserves normal citizen portal + grants Administrator Panel access
  if (params.targetWorkspace === "admin_panel") {
    const mappedAdminRole: AdminRoleKey =
      params.role === "administrator"
        ? "head_administrator"
        : isValidAdminRoleKey(params.role) && params.role !== "founder"
          ? params.role
          : "website_moderator";

    const bridgedAdminCaller: AdminCallerContext = {
      uid: params.caller.uid,
      email: params.caller.email,
      username: params.caller.displayName,
      displayName: params.caller.displayName,
      avatarUrl: params.caller.avatarUrl,
      isDesignatedOwner: params.caller.isDesignatedOwner,
      isAuthorizedAdmin: true,
      role: params.caller.isDesignatedOwner ? "founder" : "head_administrator",
      roleLabel: params.caller.roleLabel,
      status: "active",
      presenceStatus: "online",
      permissions: [],
      visibleSections: [],
      appointedAt: params.caller.appointedAt,
      lastLoginAt: null,
    };

    const res = await appointAdminMember({
      caller: bridgedAdminCaller,
      targetIdentifier: found.uid,
      role: mappedAdminRole,
      notes:
        params.responsibilities ||
        `Appointed via Project Team Control Center by ${params.caller.email}`,
    });
    if (!res.ok) return res;

    // Also ensure they are NOT accidentally left active in Project Team if moved to Admin Pool
    const existingPt = await readColDoc<ProjectTeamMemberRecord>(
      COLLECTION_PT_ROSTER,
      found.uid,
      memPtRoster,
    );
    if (existingPt && existingPt.status === "active") {
      await writeColDoc(
        COLLECTION_PT_ROSTER,
        found.uid,
        {
          ...existingPt,
          status: "removed",
          removedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        memPtRoster,
      );
    }

    const roleLabel =
      params.role === "administrator" ? "Administrator" : ADMIN_ROLE_LABELS[mappedAdminRole];
    const settings = await getWorkspaceSettings();
    let emailStatus = "disabled";
    if (settings.autoSendAppointmentEmail) {
      const emailRes = await sendAdminAppointmentEmail({
        uid: found.uid,
        email: found.email,
        recipientName: found.fullName || found.email,
        roleLabel,
        appointedByEmail: params.caller.email,
        websiteOrigin: params.websiteOrigin,
        appointmentKey: res.record.appointedAt,
        ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
      });
      emailStatus = emailRes.record.status;
    }

    await appendWebsiteActivityLog({
      category: "roles",
      action: "admin_role_appointed",
      actorUid: params.caller.uid,
      actorEmail: params.caller.email,
      actorRole: params.caller.roleLabel,
      targetUid: found.uid,
      targetLabel: found.email,
      summary: `Appointed ${found.email} as ${roleLabel} (Member Portal + Administrator Panel).`,
    });

    return { ok: true, targetWorkspace: "admin_panel", adminRecord: res.record, emailStatus };
  }

  // Project Team appointment: transitions user into Project Team Control Center ONLY
  const role: ProjectTeamRoleKey =
    params.role === "owner" && !params.caller.isDesignatedOwner
      ? "project_manager"
      : isValidProjectTeamRole(params.role) && params.role !== "founder"
        ? params.role
        : "project_team_member";

  const [departments, customRoles] = await Promise.all([
    listProjectDepartments(),
    listProjectCustomRoles(),
  ]);
  const dept =
    departments.find((d) => d.departmentId === params.departmentId) ??
    departments[1] ??
    departments[0]!;
  const customRole = params.customRoleId
    ? customRoles.find((r) => r.roleId === params.customRoleId)
    : undefined;
  const financeLevel: FinanceAccessLevel =
    params.financeLevel && isValidFinanceAccessLevel(params.financeLevel)
      ? params.financeLevel
      : role === "finance_manager"
        ? "finance_manager"
        : role === "finance_officer"
          ? "finance_officer"
          : role === "owner"
            ? "financial_approver"
            : (customRole?.financeLevel ?? "none");

  const allow = (params.customAllowPermissions ?? []).filter(isValidProjectTeamPermission);
  const deny = (params.customDenyPermissions ?? []).filter(isValidProjectTeamPermission);
  const nowIso = new Date().toISOString();
  const roleLabel = customRole?.label || PROJECT_TEAM_ROLE_LABELS[role];

  const member: ProjectTeamMemberRecord = {
    uid: found.uid,
    email: found.email,
    displayName: found.fullName || found.email.split("@")[0] || found.uid,
    ...(found.avatarUrl ? { avatarUrl: found.avatarUrl } : {}),
    role,
    ...(customRole ? { customRoleId: customRole.roleId } : {}),
    roleLabel,
    departmentId: dept.departmentId,
    positionTitle: sanitizePlainText(params.positionTitle, 120) || roleLabel,
    responsibilities:
      sanitizePlainText(params.responsibilities, 500) ||
      `Assigned to ${dept.name} as ${roleLabel}.`,
    financeLevel,
    status: "active",
    customAllowPermissions: allow,
    customDenyPermissions: deny,
    permissions: resolveEffectiveProjectTeamPermissions({
      role,
      financeLevel,
      customAllowPermissions: allow,
      customDenyPermissions: deny,
      ...(customRole?.permissions ? { customRolePermissions: customRole.permissions } : {}),
    }),
    appointedByUid: params.caller.uid,
    appointedByEmail: params.caller.email,
    appointedAt: nowIso,
    updatedAt: nowIso,
  };

  await writeColDoc(COLLECTION_PT_ROSTER, found.uid, member, memPtRoster);

  const settings = await getWorkspaceSettings();
  let emailStatus = "disabled";
  if (settings.autoSendAppointmentEmail) {
    const emailRes = await sendProjectTeamAppointmentEmail({
      uid: found.uid,
      email: found.email,
      recipientName: member.displayName,
      roleLabel,
      departmentName: dept.name,
      appointedByEmail: params.caller.email,
      websiteOrigin: params.websiteOrigin,
      appointmentKey: nowIso,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    });
    emailStatus = emailRes.record.status;
  }

  await appendWebsiteActivityLog({
    category: "roles",
    action: "project_team_appointed",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetUid: found.uid,
    targetLabel: found.email,
    summary: `Appointed ${found.email} to Project Team as ${roleLabel} (${dept.name}).`,
  });

  return { ok: true, targetWorkspace: "project_team", member, emailStatus };
}

export async function updateProjectTeamMemberRecord(params: {
  caller: ProjectTeamCallerContext;
  targetUid: string;
  role?: ProjectTeamRoleKey;
  customRoleId?: string | null;
  departmentId?: string;
  positionTitle?: string;
  responsibilities?: string;
  financeLevel?: FinanceAccessLevel;
  status?: "active" | "suspended" | "removed";
  customAllowPermissions?: ProjectTeamPermissionKey[];
  customDenyPermissions?: ProjectTeamPermissionKey[];
  reason?: string;
  websiteOrigin: string;
  fetchImpl?: typeof fetch;
}): Promise<
  { ok: true; member: ProjectTeamMemberRecord } | { ok: false; status: number; message: string }
> {
  const targetUid = params.targetUid.trim();
  const ownerConfig = getDesignatedOwnerConfig();
  const existing = await readColDoc<ProjectTeamMemberRecord>(
    COLLECTION_PT_ROSTER,
    targetUid,
    memPtRoster,
  );
  if (
    targetUid === ownerConfig.ownerUid ||
    isDesignatedOwnerIdentityRecord(targetUid, existing?.email ?? "")
  ) {
    return {
      ok: false,
      status: 403,
      message: "Founder/Owner account cannot be modified or removed.",
    };
  }
  if (targetUid === params.caller.uid && !params.caller.isDesignatedOwner) {
    return {
      ok: false,
      status: 403,
      message: "Self-modification or self-promotion is strictly blocked.",
    };
  }
  if (!existing) {
    return { ok: false, status: 404, message: "Project Team member not found." };
  }

  const customRoles = await listProjectCustomRoles();
  const nextRole: ProjectTeamRoleKey =
    params.role && isValidProjectTeamRole(params.role) && params.role !== "founder"
      ? params.role === "owner" && !params.caller.isDesignatedOwner
        ? existing.role
        : params.role
      : existing.role;
  const nextCustomRoleId =
    params.customRoleId === null ? undefined : (params.customRoleId ?? existing.customRoleId);
  const customRole = nextCustomRoleId
    ? customRoles.find((r) => r.roleId === nextCustomRoleId)
    : undefined;
  const nextFinanceLevel =
    params.financeLevel && isValidFinanceAccessLevel(params.financeLevel)
      ? params.financeLevel
      : existing.financeLevel;
  const allow = params.customAllowPermissions
    ? params.customAllowPermissions.filter(isValidProjectTeamPermission)
    : existing.customAllowPermissions;
  const deny = params.customDenyPermissions
    ? params.customDenyPermissions.filter(isValidProjectTeamPermission)
    : existing.customDenyPermissions;

  const nowIso = new Date().toISOString();
  const nextStatus = params.status ?? existing.status;
  const roleLabel = customRole?.label || PROJECT_TEAM_ROLE_LABELS[nextRole];

  const updated: ProjectTeamMemberRecord = {
    ...existing,
    role: nextRole,
    ...(nextCustomRoleId ? { customRoleId: nextCustomRoleId } : {}),
    roleLabel,
    departmentId: params.departmentId?.trim() || existing.departmentId,
    positionTitle: params.positionTitle
      ? sanitizePlainText(params.positionTitle, 120)
      : existing.positionTitle,
    responsibilities: params.responsibilities
      ? sanitizePlainText(params.responsibilities, 500)
      : existing.responsibilities,
    financeLevel: nextFinanceLevel,
    status: nextStatus,
    customAllowPermissions: allow,
    customDenyPermissions: deny,
    permissions: resolveEffectiveProjectTeamPermissions({
      role: nextRole,
      financeLevel: nextFinanceLevel,
      customAllowPermissions: allow,
      customDenyPermissions: deny,
      ...(customRole?.permissions ? { customRolePermissions: customRole.permissions } : {}),
    }),
    ...(nextStatus === "removed" ? { removedAt: nowIso } : { removedAt: null }),
    ...(nextStatus === "suspended" && params.reason
      ? { suspendedReason: sanitizePlainText(params.reason, 300) }
      : {}),
    updatedAt: nowIso,
  };

  await writeColDoc(COLLECTION_PT_ROSTER, targetUid, updated, memPtRoster);

  const actionKind =
    nextStatus === "removed" && existing.status !== "removed"
      ? "removed"
      : nextStatus === "suspended" && existing.status !== "suspended"
        ? "suspended"
        : nextStatus === "active" && existing.status === "suspended"
          ? "restored"
          : "role_updated";

  await sendRoleStatusChangeEmail({
    uid: updated.uid,
    email: updated.email,
    recipientName: updated.displayName,
    action: actionKind,
    roleLabel: updated.roleLabel || roleLabel,
    ...(params.reason ? { reason: params.reason } : {}),
    actorEmail: params.caller.email,
    websiteOrigin: params.websiteOrigin,
    eventKey: nowIso,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  }).catch(() => {});

  await appendWebsiteActivityLog({
    category: "roles",
    action: `project_team_${actionKind}`,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetUid: updated.uid,
    targetLabel: updated.email,
    summary: `Updated Project Team member ${updated.email}: ${actionKind} (${updated.roleLabel}, status=${updated.status}). Original account records preserved.`,
  });

  return { ok: true, member: updated };
}

export async function listProjectRoadmap(): Promise<{
  phases: ProjectRoadmapPhaseRecord[];
  tasks: ProjectRoadmapTaskRecord[];
}> {
  let phases = await listCol<ProjectRoadmapPhaseRecord>(
    COLLECTION_PT_PHASES,
    memPhases,
    "phaseId",
    50,
  );
  if (phases.length === 0) {
    const nowIso = new Date().toISOString();
    const defaults: Array<{
      phaseId: string;
      order: number;
      title: string;
      summary: string;
      status: RoadmapStatus;
      targetWindow: string;
      progressPercent: number;
    }> = [
      {
        phaseId: "phase_1",
        order: 1,
        title: "Phase 1: Core Platform & Authentication Foundation",
        summary: "Firebase Auth, Same-Origin QUIC proxy, Member Portal, and Discord OAuth linking.",
        status: "completed",
        targetWindow: "Completed",
        progressPercent: 100,
      },
      {
        phaseId: "phase_2",
        order: 2,
        title: "Phase 2: Official Economy, Paystack Checkout & Receipts",
        summary: "8 Free City Cash bundles, 4 VIP Titans tiers, webhooks, and 3-channel receipts.",
        status: "completed",
        targetWindow: "Completed",
        progressPercent: 100,
      },
      {
        phaseId: "phase_3",
        order: 3,
        title: "Phase 3: Project Team Control Center & Free City Bank",
        summary:
          "Private executive workspace, double-entry financial ledger, and account separation.",
        status: "in_progress",
        targetWindow: "Active Milestone",
        progressPercent: 85,
      },
      {
        phaseId: "phase_4",
        order: 4,
        title: "Phase 4: Website Customization Studio & Store Dynamic Pricing",
        summary: "Draft/publish customization controls, branding themes, and dynamic promotions.",
        status: "in_progress",
        targetWindow: "Active Milestone",
        progressPercent: 75,
      },
      {
        phaseId: "phase_5",
        order: 5,
        title: "Phase 5: Game Server Fulfillment & Live Telemetry Bridge",
        summary: "Automated in-game delivery connector and verified Railway bot telemetry.",
        status: "pending",
        targetWindow: "Upcoming",
        progressPercent: 25,
      },
      {
        phaseId: "phase_6",
        order: 6,
        title: "Phase 6: Citizen Economy, Factions & City Events Expansion",
        summary:
          "Department tooling, citywide tournaments, and advanced citizen identity dossiers.",
        status: "pending",
        targetWindow: "Upcoming",
        progressPercent: 15,
      },
      {
        phaseId: "phase_7",
        order: 7,
        title: "Phase 7: Public Launch Readiness & Security Hardening",
        summary: "Final penetration review, load verification, and public community launch.",
        status: "pending",
        targetWindow: "Scheduled",
        progressPercent: 10,
      },
    ];
    phases = defaults.map((p) => ({ ...p, updatedAt: nowIso }));
    for (const phase of phases) {
      memPhases.set(phase.phaseId, structuredClone(phase));
    }
  }
  const tasks = await listCol<ProjectRoadmapTaskRecord>(
    COLLECTION_PT_TASKS,
    memTasks,
    "taskId",
    300,
  );
  return {
    phases: phases.sort((a, b) => a.order - b.order),
    tasks: tasks.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  };
}

export async function upsertRoadmapPhase(params: {
  caller: ProjectTeamCallerContext;
  phaseId?: string;
  order?: number;
  title: string;
  summary: string;
  status: RoadmapStatus;
  targetWindow: string;
  progressPercent: number;
}): Promise<
  { ok: true; phase: ProjectRoadmapPhaseRecord } | { ok: false; status: number; message: string }
> {
  const title = sanitizePlainText(params.title, 140);
  if (title.length < 3) {
    return { ok: false, status: 400, message: "Phase title must be at least 3 characters." };
  }
  const nowIso = new Date().toISOString();
  const phaseId = params.phaseId?.trim() || makeId("phase", title);
  const existing = await readColDoc<ProjectRoadmapPhaseRecord>(
    COLLECTION_PT_PHASES,
    phaseId,
    memPhases,
  );
  const phase: ProjectRoadmapPhaseRecord = {
    phaseId,
    order: params.order ?? existing?.order ?? 8,
    title,
    summary: sanitizePlainText(params.summary, 400),
    status: params.status,
    targetWindow: sanitizePlainText(params.targetWindow, 64) || "Scheduled",
    progressPercent: Math.max(0, Math.min(100, Math.round(params.progressPercent))),
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_PT_PHASES, phaseId, phase, memPhases);
  await appendWebsiteActivityLog({
    category: "roadmap",
    action: "roadmap_phase_saved",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: phase.title,
    summary: `Saved roadmap phase "${phase.title}" (${phase.status}, ${phase.progressPercent}%).`,
  });
  return { ok: true, phase };
}

export async function upsertRoadmapTask(params: {
  caller: ProjectTeamCallerContext;
  taskId?: string;
  phaseId: string;
  title: string;
  description: string;
  departmentId: string;
  assigneeUid?: string | null;
  assigneeName?: string | null;
  priority: RoadmapPriority;
  status: RoadmapStatus;
  dueDate?: string | null;
  attachmentLabel?: string | null;
  attachmentUrl?: string | null;
}): Promise<
  { ok: true; task: ProjectRoadmapTaskRecord } | { ok: false; status: number; message: string }
> {
  const title = sanitizePlainText(params.title, 160);
  if (title.length < 2) {
    return { ok: false, status: 400, message: "Task title must be at least 2 characters." };
  }
  const nowIso = new Date().toISOString();
  const taskId = params.taskId?.trim() || makeId("task", title);
  const existing = await readColDoc<ProjectRoadmapTaskRecord>(
    COLLECTION_PT_TASKS,
    taskId,
    memTasks,
  );
  const task: ProjectRoadmapTaskRecord = {
    taskId,
    phaseId: params.phaseId.trim() || "phase_3",
    title,
    description: sanitizePlainText(params.description, 1000),
    departmentId: params.departmentId.trim() || "project_management",
    ...(params.assigneeUid !== undefined
      ? { assigneeUid: params.assigneeUid }
      : existing?.assigneeUid
        ? { assigneeUid: existing.assigneeUid }
        : {}),
    ...(params.assigneeName !== undefined
      ? { assigneeName: params.assigneeName }
      : existing?.assigneeName
        ? { assigneeName: existing.assigneeName }
        : {}),
    priority: params.priority,
    status: params.status,
    ...(params.dueDate !== undefined
      ? { dueDate: params.dueDate }
      : existing?.dueDate
        ? { dueDate: existing.dueDate }
        : {}),
    ...(params.attachmentLabel
      ? { attachmentLabel: sanitizePlainText(params.attachmentLabel, 100) }
      : existing?.attachmentLabel
        ? { attachmentLabel: existing.attachmentLabel }
        : {}),
    ...(params.attachmentUrl
      ? { attachmentUrl: sanitizeSafeAssetUrl(params.attachmentUrl) }
      : existing?.attachmentUrl
        ? { attachmentUrl: existing.attachmentUrl }
        : {}),
    comments: existing?.comments ?? [],
    createdByUid: existing?.createdByUid ?? params.caller.uid,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_PT_TASKS, taskId, task, memTasks);
  await appendWebsiteActivityLog({
    category: "roadmap",
    action: existing ? "roadmap_task_updated" : "roadmap_task_created",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: task.title,
    summary: `${existing ? "Updated" : "Created"} task "${task.title}" (${task.status}, priority=${task.priority}).`,
  });
  return { ok: true, task };
}

export async function addRoadmapTaskComment(params: {
  caller: ProjectTeamCallerContext;
  taskId: string;
  body: string;
}): Promise<
  { ok: true; task: ProjectRoadmapTaskRecord } | { ok: false; status: number; message: string }
> {
  const existing = await readColDoc<ProjectRoadmapTaskRecord>(
    COLLECTION_PT_TASKS,
    params.taskId.trim(),
    memTasks,
  );
  if (!existing) {
    return { ok: false, status: 404, message: "Roadmap task not found." };
  }
  const cleanBody = sanitizePlainText(params.body, 800);
  if (!cleanBody) {
    return { ok: false, status: 400, message: "Comment cannot be empty." };
  }
  const nowIso = new Date().toISOString();
  const next: ProjectRoadmapTaskRecord = {
    ...existing,
    comments: [
      ...(existing.comments ?? []),
      {
        commentId: makeId("cmt", params.caller.uid),
        authorUid: params.caller.uid,
        authorEmail: params.caller.email,
        authorName: params.caller.displayName,
        body: cleanBody,
        createdAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_PT_TASKS, next.taskId, next, memTasks);
  return { ok: true, task: next };
}

export async function deleteRoadmapTask(params: {
  caller: ProjectTeamCallerContext;
  taskId: string;
}): Promise<void> {
  await deleteColDoc(COLLECTION_PT_TASKS, params.taskId.trim(), memTasks);
  await appendWebsiteActivityLog({
    category: "roadmap",
    action: "roadmap_task_deleted",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: params.taskId,
    summary: `Removed roadmap task ${params.taskId}.`,
  });
}

function sanitizeWebsiteCustomizationInput(
  raw: unknown,
  base: WebsiteCustomizationConfig,
  actor: { uid: string; email: string },
): WebsiteCustomizationConfig {
  const input = (raw && typeof raw === "object" ? raw : {}) as Partial<WebsiteCustomizationConfig>;
  const inHome: Partial<WebsiteCustomizationConfig["homepage"]> = input.homepage ?? {};
  const inBrand: Partial<WebsiteCustomizationConfig["branding"]> = input.branding ?? {};

  const safeAnnouncements = Array.isArray(inHome.announcements)
    ? inHome.announcements.slice(0, 6).map((item, idx) => ({
        id: sanitizePlainText(item?.id, 40) || `ann_${idx + 1}`,
        tag: sanitizePlainText(item?.tag, 40) || "Update",
        title: sanitizePlainText(item?.title, 120) || "Free City Update",
        text: sanitizePlainText(item?.text, 300) || "",
        cta: sanitizePlainText(item?.cta, 40) || "Learn more",
        to: sanitizeSafeAssetUrl(item?.to, "/login") || "/login",
      }))
    : base.homepage.announcements;

  const validOrderSet = new Set(["stats", "pillars", "highlights", "announcements", "get_started"]);
  const nextOrder = Array.isArray(inHome.sectionOrder)
    ? inHome.sectionOrder.filter((s) => validOrderSet.has(s))
    : base.homepage.sectionOrder;
  for (const s of base.homepage.sectionOrder) {
    if (!nextOrder.includes(s)) nextOrder.push(s);
  }

  const nextPages = { ...base.pages };
  if (input.pages && typeof input.pages === "object") {
    for (const key of Object.keys(base.pages) as Array<keyof WebsiteCustomizationConfig["pages"]>) {
      const patch = input.pages[key];
      if (patch && typeof patch === "object") {
        nextPages[key] = {
          headline: sanitizePlainText(patch.headline, 120) || base.pages[key].headline,
          subtitle: sanitizePlainText(patch.subtitle, 240),
          notice: sanitizePlainText(patch.notice, 400),
          visible: typeof patch.visible === "boolean" ? patch.visible : base.pages[key].visible,
        };
      }
    }
  }

  return {
    version: base.version,
    homepage: {
      heroEyebrow: sanitizePlainText(inHome.heroEyebrow, 60) || base.homepage.heroEyebrow,
      heroHeadline: sanitizePlainText(inHome.heroHeadline, 80) || base.homepage.heroHeadline,
      heroHighlight: sanitizePlainText(inHome.heroHighlight, 60) || base.homepage.heroHighlight,
      heroSubheadline:
        sanitizePlainText(inHome.heroSubheadline, 80) || base.homepage.heroSubheadline,
      heroDescription:
        sanitizePlainText(inHome.heroDescription, 400) || base.homepage.heroDescription,
      announcementBannerEnabled:
        typeof inHome.announcementBannerEnabled === "boolean"
          ? inHome.announcementBannerEnabled
          : base.homepage.announcementBannerEnabled,
      announcementBannerText: sanitizePlainText(inHome.announcementBannerText, 240),
      showStatsSection:
        typeof inHome.showStatsSection === "boolean"
          ? inHome.showStatsSection
          : base.homepage.showStatsSection,
      showPillarsSection:
        typeof inHome.showPillarsSection === "boolean"
          ? inHome.showPillarsSection
          : base.homepage.showPillarsSection,
      showHighlightsSection:
        typeof inHome.showHighlightsSection === "boolean"
          ? inHome.showHighlightsSection
          : base.homepage.showHighlightsSection,
      showAnnouncementsSection:
        typeof inHome.showAnnouncementsSection === "boolean"
          ? inHome.showAnnouncementsSection
          : base.homepage.showAnnouncementsSection,
      showGetStartedSection:
        typeof inHome.showGetStartedSection === "boolean"
          ? inHome.showGetStartedSection
          : base.homepage.showGetStartedSection,
      sectionOrder: nextOrder,
      announcements: safeAnnouncements,
    },
    branding: {
      siteTitle: sanitizePlainText(inBrand.siteTitle, 80) || base.branding.siteTitle,
      organizationTagline:
        sanitizePlainText(inBrand.organizationTagline, 120) || base.branding.organizationTagline,
      logoUrl: sanitizeSafeAssetUrl(inBrand.logoUrl, ""),
      faviconUrl: sanitizeSafeAssetUrl(inBrand.faviconUrl, "/favicon.ico") || "/favicon.ico",
      accentPrimary: sanitizeHexColor(inBrand.accentPrimary, base.branding.accentPrimary),
      accentSecondary: sanitizeHexColor(inBrand.accentSecondary, base.branding.accentSecondary),
      accentGold: sanitizeHexColor(inBrand.accentGold, base.branding.accentGold),
      surfaceStyle:
        inBrand.surfaceStyle === "midnight" || inBrand.surfaceStyle === "carbon"
          ? inBrand.surfaceStyle
          : "obsidian",
      buttonRadiusStyle:
        inBrand.buttonRadiusStyle === "sharp" || inBrand.buttonRadiusStyle === "soft"
          ? inBrand.buttonRadiusStyle
          : "rounded",
      headingFont: inBrand.headingFont === "Manrope" ? "Manrope" : "Big Shoulders Display",
      bodyFont: inBrand.bodyFont === "Google Sans" ? "Google Sans" : "Manrope",
    },
    pages: nextPages,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    updatedAt: new Date().toISOString(),
  };
}

export async function getPublishedWebsiteCustomization(): Promise<WebsiteCustomizationConfig> {
  const rec = (await readColDoc<Record<string, unknown>>(
    COLLECTION_CUSTOMIZATIONS,
    "published",
    memCustomizations,
  )) as { docId: string; config?: WebsiteCustomizationConfig } | null;
  return rec?.config ?? createDefaultWebsiteCustomizationConfig();
}

export async function getWebsiteCustomizationStudioState(): Promise<{
  draft: WebsiteCustomizationConfig;
  published: WebsiteCustomizationConfig;
  history: WebsiteCustomizationHistoryItem[];
}> {
  const [draftRec, publishedRec, allDocs] = await Promise.all([
    readColDoc<Record<string, unknown>>(
      COLLECTION_CUSTOMIZATIONS,
      "draft",
      memCustomizations,
    ) as Promise<{ docId: string; config?: WebsiteCustomizationConfig } | null>,
    readColDoc<Record<string, unknown>>(
      COLLECTION_CUSTOMIZATIONS,
      "published",
      memCustomizations,
    ) as Promise<{ docId: string; config?: WebsiteCustomizationConfig } | null>,
    listCol<Record<string, unknown>>(COLLECTION_CUSTOMIZATIONS, memCustomizations, "docId", 60),
  ]);
  const published = publishedRec?.config ?? createDefaultWebsiteCustomizationConfig();
  const draft = draftRec?.config ?? published;
  const history = allDocs
    .filter((d) => d["kind"] === "history")
    .map((d) => d as unknown as WebsiteCustomizationHistoryItem)
    .sort((a, b) => (b.version ?? 0) - (a.version ?? 0));

  return { draft, published, history };
}

export async function saveWebsiteCustomizationDraft(params: {
  caller: ProjectTeamCallerContext;
  config: unknown;
}): Promise<WebsiteCustomizationConfig> {
  const { draft } = await getWebsiteCustomizationStudioState();
  const sanitized = sanitizeWebsiteCustomizationInput(params.config, draft, params.caller);
  const rec = {
    docId: "draft",
    kind: "draft",
    version: sanitized.version,
    config: sanitized,
    updatedAt: sanitized.updatedAt,
  };
  await writeColDoc(COLLECTION_CUSTOMIZATIONS, "draft", rec, memCustomizations);
  await appendWebsiteActivityLog({
    category: "customization",
    action: "customization_draft_saved",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    summary: `Saved Website Customization Studio draft (siteTitle="${sanitized.branding.siteTitle}").`,
  });
  return sanitized;
}

export async function publishWebsiteCustomization(params: {
  caller: ProjectTeamCallerContext;
  summary?: string;
}): Promise<{ published: WebsiteCustomizationConfig; version: number }> {
  const state = await getWebsiteCustomizationStudioState();
  const nextVersion = (state.published.version ?? 1) + 1;
  const nowIso = new Date().toISOString();
  const publishedConfig: WebsiteCustomizationConfig = {
    ...state.draft,
    version: nextVersion,
    updatedByUid: params.caller.uid,
    updatedByEmail: params.caller.email,
    updatedAt: nowIso,
  };
  const historyId = `history_v${nextVersion}`;
  await Promise.all([
    writeColDoc(
      COLLECTION_CUSTOMIZATIONS,
      "published",
      {
        docId: "published",
        kind: "published",
        version: nextVersion,
        config: publishedConfig,
        updatedAt: nowIso,
      },
      memCustomizations,
    ),
    writeColDoc(
      COLLECTION_CUSTOMIZATIONS,
      "draft",
      {
        docId: "draft",
        kind: "draft",
        version: nextVersion,
        config: publishedConfig,
        updatedAt: nowIso,
      },
      memCustomizations,
    ),
    writeColDoc(
      COLLECTION_CUSTOMIZATIONS,
      historyId,
      {
        docId: historyId,
        kind: "history",
        version: nextVersion,
        publishedByEmail: params.caller.email,
        publishedAt: nowIso,
        summary:
          sanitizePlainText(params.summary, 200) || `Published customization v${nextVersion}`,
        config: publishedConfig,
        updatedAt: nowIso,
      },
      memCustomizations,
    ),
  ]);
  await appendWebsiteActivityLog({
    category: "customization",
    action: "customization_published",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    summary: `Published live Website Customization v${nextVersion}.`,
  });
  return { published: publishedConfig, version: nextVersion };
}

export async function rollbackWebsiteCustomization(params: {
  caller: ProjectTeamCallerContext;
  historyDocId: string;
}): Promise<
  | { ok: true; published: WebsiteCustomizationConfig }
  | { ok: false; status: number; message: string }
> {
  const target = (await readColDoc<Record<string, unknown>>(
    COLLECTION_CUSTOMIZATIONS,
    params.historyDocId.trim(),
    memCustomizations,
  )) as WebsiteCustomizationHistoryItem | null;
  if (!target || !target.config) {
    return { ok: false, status: 404, message: "Customization version snapshot not found." };
  }
  await saveWebsiteCustomizationDraft({ caller: params.caller, config: target.config });
  const pub = await publishWebsiteCustomization({
    caller: params.caller,
    summary: `Rolled back to version v${target.version}`,
  });
  return { ok: true, published: pub.published };
}

export async function listProductsAndSalesCatalog(): Promise<{
  products: ProductCatalogItemRecord[];
  totals: {
    totalCatalogItems: number;
    enabledItems: number;
    totalUnitsSold: number;
    totalGrossRevenueMinor: number;
  };
}> {
  const [overrides, txBundle] = await Promise.all([
    listCol<StoredProductOverride>(
      COLLECTION_PRODUCT_OVERRIDES,
      memProductOverrides,
      "productId",
      100,
    ),
    listAllAdminPaymentTransactions(300),
  ]);

  const overrideMap = new Map(overrides.map((o) => [o.productId, o]));
  const salesMap = new Map<string, { units: number; revenueMinor: number }>();
  for (const tx of txBundle.transactions) {
    if (tx.status === "successful") {
      const prev = salesMap.get(tx.packageId) ?? { units: 0, revenueMinor: 0 };
      prev.units += 1;
      prev.revenueMinor += tx.amountMinor;
      salesMap.set(tx.packageId, prev);
    }
  }

  const products: ProductCatalogItemRecord[] = [];
  for (const pkg of TOP_UP_PACKAGES) {
    const ov = overrideMap.get(pkg.id);
    const sales = salesMap.get(pkg.id) ?? { units: 0, revenueMinor: 0 };
    products.push({
      productId: pkg.id,
      catalogType: "fc_topup",
      name: ov?.name || pkg.name,
      summary: ov?.summary || pkg.summary,
      badge: ov?.badge ?? pkg.badge ?? "",
      enabled: ov?.enabled ?? true,
      discountPercent: ov?.discountPercent ?? 0,
      defaultPricesMinor: pkg.pricesMinor,
      overridePricesMinor: ov?.overridePricesMinor ?? {},
      unitsSold: sales.units,
      grossRevenueMinor: sales.revenueMinor,
      ...(ov?.updatedByEmail ? { updatedByEmail: ov.updatedByEmail } : {}),
      updatedAt: ov?.updatedAt || "2026-01-01T00:00:00.000Z",
    });
  }
  for (const vip of VIP_TITAN_PACKAGES) {
    const ov = overrideMap.get(vip.id);
    const sales = salesMap.get(vip.id) ?? { units: 0, revenueMinor: 0 };
    products.push({
      productId: vip.id,
      catalogType: "vip_subscription",
      name: ov?.name || vip.name,
      summary: ov?.summary || vip.benefits.join(" · "),
      badge: ov?.badge ?? "",
      enabled: ov?.enabled ?? true,
      discountPercent: ov?.discountPercent ?? 0,
      defaultPricesMinor: vip.pricesMinor,
      overridePricesMinor: ov?.overridePricesMinor ?? {},
      unitsSold: sales.units,
      grossRevenueMinor: sales.revenueMinor,
      ...(ov?.updatedByEmail ? { updatedByEmail: ov.updatedByEmail } : {}),
      updatedAt: ov?.updatedAt || "2026-01-01T00:00:00.000Z",
    });
  }
  for (const ov of overrides) {
    if (ov.catalogType === "custom") {
      const sales = salesMap.get(ov.productId) ?? { units: 0, revenueMinor: 0 };
      products.push({
        productId: ov.productId,
        catalogType: "custom",
        name: ov.name,
        summary: ov.summary,
        badge: ov.badge,
        enabled: ov.enabled,
        discountPercent: ov.discountPercent,
        defaultPricesMinor: ov.defaultPricesMinor ?? {
          NGN: 500_000,
          GHS: 5_000,
          KES: 50_000,
          ZAR: 7_500,
          USD: 500,
        },
        overridePricesMinor: ov.overridePricesMinor,
        unitsSold: sales.units,
        grossRevenueMinor: sales.revenueMinor,
        updatedByEmail: ov.updatedByEmail,
        updatedAt: ov.updatedAt,
      });
    }
  }

  return {
    products,
    totals: {
      totalCatalogItems: products.length,
      enabledItems: products.filter((p) => p.enabled).length,
      totalUnitsSold: products.reduce((s, p) => s + p.unitsSold, 0),
      totalGrossRevenueMinor: products.reduce((s, p) => s + p.grossRevenueMinor, 0),
    },
  };
}

export async function upsertProductCatalogOverride(params: {
  caller: ProjectTeamCallerContext;
  productId?: string;
  catalogType?: "fc_topup" | "vip_subscription" | "custom";
  name: string;
  summary?: string;
  badge?: string;
  enabled?: boolean;
  discountPercent?: number;
  overridePricesMinor?: Partial<Record<SupportedCurrency, number>>;
}): Promise<
  { ok: true; override: StoredProductOverride } | { ok: false; status: number; message: string }
> {
  const cleanName = sanitizePlainText(params.name, 120);
  if (cleanName.length < 2) {
    return { ok: false, status: 400, message: "Product name must be at least 2 characters." };
  }
  const productId = params.productId?.trim() || makeId("prod", cleanName);
  const existing = await readColDoc<StoredProductOverride>(
    COLLECTION_PRODUCT_OVERRIDES,
    productId,
    memProductOverrides,
  );
  const cleanPrices: Partial<Record<SupportedCurrency, number>> = {
    ...(existing?.overridePricesMinor ?? {}),
  };
  if (params.overridePricesMinor) {
    for (const cur of SUPPORTED_CURRENCIES) {
      const val = params.overridePricesMinor[cur];
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        cleanPrices[cur] = Math.round(val);
      }
    }
  }

  const record: StoredProductOverride = {
    productId,
    catalogType: params.catalogType ?? existing?.catalogType ?? "custom",
    name: cleanName,
    summary: sanitizePlainText(params.summary ?? existing?.summary ?? "", 300),
    badge: sanitizePlainText(params.badge ?? existing?.badge ?? "", 40),
    enabled: typeof params.enabled === "boolean" ? params.enabled : (existing?.enabled ?? true),
    discountPercent:
      typeof params.discountPercent === "number" && Number.isFinite(params.discountPercent)
        ? Math.max(0, Math.min(80, Math.round(params.discountPercent)))
        : (existing?.discountPercent ?? 0),
    overridePricesMinor: cleanPrices,
    updatedByEmail: params.caller.email,
    updatedAt: new Date().toISOString(),
  };

  await writeColDoc(COLLECTION_PRODUCT_OVERRIDES, productId, record, memProductOverrides);
  await appendWebsiteActivityLog({
    category: "products",
    action: "product_catalog_updated",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: record.name,
    summary: `Updated store product "${record.name}" (enabled=${record.enabled}, discount=${record.discountPercent}%).`,
  });
  return { ok: true, override: record };
}

function canViewProjectDocument(
  doc: ProjectDocumentRecord,
  caller: ProjectTeamCallerContext,
): boolean {
  if (caller.isDesignatedOwner || caller.role === "founder" || caller.role === "owner") {
    return true;
  }
  if (doc.accessLevel === "founder_only") return false;
  if (doc.accessLevel === "finance_only") {
    return (
      caller.financeLevel !== "none" || hasProjectTeamPermission(caller.permissions, "pt.bank.view")
    );
  }
  if (doc.accessLevel === "department_heads") {
    return (
      caller.role === "department_head" ||
      caller.role === "project_manager" ||
      hasProjectTeamPermission(caller.permissions, "pt.documents.manage")
    );
  }
  return true;
}

export async function listProjectDocuments(
  caller: ProjectTeamCallerContext,
  folderFilter?: string,
): Promise<ProjectDocumentRecord[]> {
  const all = await listCol<ProjectDocumentRecord>(
    COLLECTION_DOCUMENTS,
    memDocuments,
    "docId",
    200,
  );
  const cleanFolder = (folderFilter ?? "").trim().toLowerCase();
  return all
    .filter((doc) => canViewProjectDocument(doc, caller))
    .filter(
      (doc) => !cleanFolder || cleanFolder === "all" || doc.folder.toLowerCase() === cleanFolder,
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function upsertProjectDocument(params: {
  caller: ProjectTeamCallerContext;
  docId?: string;
  title: string;
  folder: string;
  category: ProjectDocumentRecord["category"];
  content: string;
  accessLevel: ProjectDocumentRecord["accessLevel"];
  attachmentName?: string;
  attachmentUrl?: string;
  revisionNote?: string;
}): Promise<
  { ok: true; document: ProjectDocumentRecord } | { ok: false; status: number; message: string }
> {
  const title = sanitizePlainText(params.title, 160);
  if (title.length < 3) {
    return { ok: false, status: 400, message: "Document title must be at least 3 characters." };
  }
  const nowIso = new Date().toISOString();
  const docId = params.docId?.trim() || makeId("doc", title);
  const existing = await readColDoc<ProjectDocumentRecord>(
    COLLECTION_DOCUMENTS,
    docId,
    memDocuments,
  );
  const nextVersion = (existing?.version ?? 0) + 1;
  const document: ProjectDocumentRecord = {
    docId,
    title,
    folder: sanitizePlainText(params.folder, 80) || "General Policies",
    category: params.category,
    content: sanitizePlainText(params.content, 10_000),
    accessLevel: params.accessLevel,
    ...(params.attachmentName
      ? { attachmentName: sanitizePlainText(params.attachmentName, 120) }
      : existing?.attachmentName
        ? { attachmentName: existing.attachmentName }
        : {}),
    ...(params.attachmentUrl
      ? { attachmentUrl: sanitizeSafeAssetUrl(params.attachmentUrl) }
      : existing?.attachmentUrl
        ? { attachmentUrl: existing.attachmentUrl }
        : {}),
    version: nextVersion,
    history: [
      {
        version: nextVersion,
        editedByEmail: params.caller.email,
        editedAt: nowIso,
        note:
          sanitizePlainText(params.revisionNote, 200) ||
          (existing ? "Updated document" : "Initial document version"),
      },
      ...(existing?.history ?? []).slice(0, 15),
    ],
    createdByUid: existing?.createdByUid ?? params.caller.uid,
    createdByEmail: existing?.createdByEmail ?? params.caller.email,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  await writeColDoc(COLLECTION_DOCUMENTS, docId, document, memDocuments);
  await appendWebsiteActivityLog({
    category: "documents",
    action: existing ? "document_updated" : "document_created",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: document.title,
    summary: `${existing ? "Updated" : "Created"} document "${document.title}" v${document.version} (${document.accessLevel}).`,
  });
  return { ok: true, document };
}

export async function deleteProjectDocument(params: {
  caller: ProjectTeamCallerContext;
  docId: string;
}): Promise<void> {
  await deleteColDoc(COLLECTION_DOCUMENTS, params.docId.trim(), memDocuments);
  await appendWebsiteActivityLog({
    category: "documents",
    action: "document_deleted",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: params.docId,
    summary: `Archived/deleted project document ${params.docId}.`,
  });
}

export async function listGlobalAccountRecords(filters?: {
  search?: string;
  filter?: string;
}): Promise<{
  accounts: Array<
    EnrichedMemberSummary & {
      projectTeamRole: string | null;
      projectTeamDepartment: string | null;
      projectTeamStatus: string | null;
    }
  >;
  counts: {
    total: number;
    regular: number;
    verifiedCitizens: number;
    adminsAndMods: number;
    projectTeam: number;
    suspendedOrBanned: number;
  };
}> {
  const [members, ptRoster] = await Promise.all([
    loadAllEnrichedMembers(),
    listCol<ProjectTeamMemberRecord>(COLLECTION_PT_ROSTER, memPtRoster, "uid", 150),
  ]);
  const ptByUid = new Map(ptRoster.map((p) => [p.uid, p]));
  const ownerConfig = getDesignatedOwnerConfig();

  const merged = members.map((m) => {
    const pt = ptByUid.get(m.uid);
    const isOwner =
      m.uid === ownerConfig.ownerUid || isDesignatedOwnerIdentityRecord(m.uid, m.email);
    return {
      ...m,
      projectTeamRole: isOwner
        ? "Founder"
        : pt?.status === "active"
          ? pt.roleLabel || pt.role
          : null,
      projectTeamDepartment: isOwner
        ? "executive_leadership"
        : pt?.status === "active"
          ? pt.departmentId
          : null,
      projectTeamStatus: isOwner ? "active" : (pt?.status ?? null),
    };
  });

  const counts = {
    total: merged.length,
    regular: merged.filter(
      (m) => !m.adminRole && !m.projectTeamRole && m.citizenStatus !== "verified_citizen",
    ).length,
    verifiedCitizens: merged.filter((m) => m.citizenStatus === "verified_citizen").length,
    adminsAndMods: merged.filter((m) => Boolean(m.adminRole) && !m.projectTeamRole).length,
    projectTeam: merged.filter((m) => Boolean(m.projectTeamRole)).length,
    suspendedOrBanned: merged.filter(
      (m) => m.accountStatus === "suspended" || m.accountStatus === "banned",
    ).length,
  };

  const q = (filters?.search ?? "").trim().toLowerCase();
  const f = (filters?.filter ?? "all").trim().toLowerCase();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();

  const filtered = merged.filter((m) => {
    if (
      f === "regular" &&
      (m.adminRole || m.projectTeamRole || m.citizenStatus === "verified_citizen")
    )
      return false;
    if (f === "verified_citizens" && m.citizenStatus !== "verified_citizen") return false;
    if (
      f === "administrators" &&
      (!m.adminRole || m.adminRole === "website_moderator" || m.projectTeamRole)
    )
      return false;
    if (f === "moderators" && m.adminRole !== "website_moderator") return false;
    if (f === "project_team" && !m.projectTeamRole) return false;
    if (f === "suspended" && m.accountStatus !== "suspended") return false;
    if (f === "banned" && m.accountStatus !== "banned") return false;
    if (f === "recent" && nowMs - Date.parse(m.registrationDate) > thirtyDaysMs) return false;
    if (f === "inactive" && m.guildStatus === "not_linked" && m.totalSpentMinor === 0) {
      // keep inactive filter matching members with no recent purchases/discord link
    } else if (f === "inactive") {
      return false;
    }

    if (q) {
      const hay = [
        m.uid,
        m.email,
        m.fullName,
        m.username,
        m.freeCityPlayerId ?? "",
        m.discordUserId ?? "",
        m.inGameId ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { accounts: filtered, counts };
}

export async function getGlobalAccountDossier(targetUid: string): Promise<{
  dossier: MemberFullDossier | null;
  projectTeamRecord: ProjectTeamMemberRecord | null;
  activityLogs: WebsiteActivityLogRecord[];
}> {
  const [dossier, ptRecord, activityResult] = await Promise.all([
    getMemberFullDossier({ targetUid, includePayments: true }),
    readColDoc<ProjectTeamMemberRecord>(COLLECTION_PT_ROSTER, targetUid, memPtRoster),
    listWebsiteActivityLogs({ actorUid: targetUid, limit: 60 }),
  ]);
  return {
    dossier,
    projectTeamRecord: ptRecord,
    activityLogs: activityResult.logs,
  };
}

export async function getProjectOverviewDashboard(caller: ProjectTeamCallerContext) {
  const [
    accountsData,
    bankData,
    roadmap,
    ordersData,
    reports,
    requests,
    activityData,
    rosterData,
    events,
    vipSubs,
  ] = await Promise.all([
    listGlobalAccountRecords(),
    computeFreeCityBankSummary(),
    listProjectRoadmap(),
    listAdminDeliveryOrders(),
    listModerationReports(),
    listAdminRequests(),
    listWebsiteActivityLogs({ limit: 40 }),
    listProjectTeamRosterAndHistory(),
    listCol<CommunityEventDoc & { id: string }>("events", memEvents, "id", 50),
    listCol<Record<string, unknown>>("vipSubscriptions", new Map(), "userId", 150),
  ]);

  const botEnv = railwayBotEnv();
  const botHealth = botEnv.configured ? await probeRailwayBotHealth().catch(() => null) : null;

  const activeVipCount = vipSubs.filter((v) => v["status"] === "active").length;
  const completedTasks = roadmap.tasks.filter((t) => t.status === "completed").length;
  const totalTasks = roadmap.tasks.length;
  const avgPhaseProgress =
    roadmap.phases.length > 0
      ? Math.round(
          roadmap.phases.reduce((sum, p) => sum + p.progressPercent, 0) / roadmap.phases.length,
        )
      : 0;

  return {
    caller,
    kpis: {
      totalRegisteredUsers: accountsData.counts.total,
      verifiedCitizens: accountsData.counts.verifiedCitizens,
      projectTeamCount: rosterData.roster.filter((r) => r.status === "active").length,
      adminsAndModsCount: accountsData.counts.adminsAndMods,
      activeVipCount,
      totalOrders: ordersData.stats.total,
      awaitingDeliveryOrders: ordersData.stats.awaitingDelivery,
      openReportsAndAppeals:
        reports.filter((r) => r.queueStatus === "new" || r.queueStatus === "under_review").length +
        requests.filter((r) => r.status === "pending" || r.status === "under_review").length,
      publishedEventsCount: events.length,
      roadmapCompletionPercent:
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : avgPhaseProgress,
    },
    bankSummary: bankData.summary,
    infrastructure: {
      paystackConfigured: bankData.summary.paystackConfigured,
      botApiConfigured: botEnv.configured,
      botStatusLabel: botEnv.configured
        ? botHealth?.reachable
          ? "Connected"
          : "Reachability Check Pending"
        : "Not Connected",
      gameServerTelemetryLabel: "Not Connected",
    },
    roadmapPhases: roadmap.phases,
    recentActivity: activityData.logs.slice(0, 12),
    recentTransactions: bankData.transactions.slice(0, 8),
  };
}

export async function getCommunityOperationsData() {
  const [events, accounts, comms, notifications] = await Promise.all([
    listCol<CommunityEventDoc & { id: string }>("events", memEvents, "id", 100),
    listGlobalAccountRecords(),
    getCommunicationsHub(),
    listCol<Record<string, unknown>>("memberNotifications", new Map(), "notificationId", 100),
  ]);
  const botEnv = railwayBotEnv();
  return {
    events: events.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    discordLinkedCount: accounts.accounts.filter((a) => a.guildStatus !== "not_linked").length,
    verifiedGuildMembersCount: accounts.accounts.filter((a) => a.guildStatus === "member").length,
    botConfigured: botEnv.configured,
    emailTransport: comms.transport,
    recentCommsLogs: comms.logs.slice(0, 20),
    notificationsCount: notifications.length,
  };
}

export async function createOrUpdateCommunityEvent(params: {
  caller: ProjectTeamCallerContext;
  id?: string;
  title: string;
  startsAt: string;
  location?: string;
  description: string;
  published?: boolean;
}): Promise<
  | { ok: true; event: CommunityEventDoc & { id: string } }
  | { ok: false; status: number; message: string }
> {
  const title = sanitizePlainText(params.title, 120);
  const startsAt = sanitizePlainText(params.startsAt, 80);
  const description = sanitizePlainText(params.description, 1000);
  if (title.length < 3 || !startsAt || description.length < 5) {
    return {
      ok: false,
      status: 400,
      message: "Event title, start date/time, and description are required.",
    };
  }
  const id = params.id?.trim() || makeId("evt", title);
  const nowIso = new Date().toISOString();
  const record: CommunityEventDoc & { id: string } = {
    id,
    title,
    startsAt,
    ...(params.location?.trim() ? { location: sanitizePlainText(params.location, 120) } : {}),
    description,
    published: params.published ?? true,
    createdBy: params.caller.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeColDoc(
    "events",
    id,
    record as unknown as Record<string, unknown>,
    memEvents as unknown as Map<string, Record<string, unknown>>,
  );
  await appendWebsiteActivityLog({
    category: "customization",
    action: "community_event_saved",
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
    actorRole: params.caller.roleLabel,
    targetLabel: title,
    summary: `Published community event "${title}" (${startsAt}).`,
  });
  return { ok: true, event: record };
}

export async function getGameOperationsData() {
  const botEnv = railwayBotEnv();
  const [ordersData, botHealth] = await Promise.all([
    listAdminDeliveryOrders(),
    botEnv.configured ? probeRailwayBotHealth().catch(() => null) : Promise.resolve(null),
  ]);
  return {
    deliveryOrders: ordersData.orders,
    deliveryStats: ordersData.stats,
    botIntegration: {
      configured: botEnv.configured,
      healthy: Boolean(botHealth?.reachable),
      statusLabel: botEnv.configured
        ? botHealth?.reachable
          ? "Connected"
          : "Degraded"
        : "Not Connected",
    },
    gameServerStatus: {
      connected: false,
      statusLabel: "Not Connected",
      note: "Game server API connector is not wired directly yet; all VIP & Cash deliveries follow verified 24-hour staff ledger fulfillment.",
    },
  };
}

export async function getCustomerSupportData() {
  const [requests, moderationReports, disciplinaryRecords, rosterRows] = await Promise.all([
    listAdminRequests(),
    listModerationReports(),
    listDisciplinaryRecords(),
    listCol<AdminRosterRecord>("adminRoster", new Map(), "uid", 100),
  ]);
  const staffOnlineCount = rosterRows.filter(
    (r) => r.status === "active" && r.presenceStatus === "online",
  ).length;
  return {
    requests,
    moderationReports,
    disciplinaryRecords,
    staffOnlineCount,
  };
}

// Re-exported wrappers so project-team-api.server.ts invokes consistent audited actions cleanly
export {
  actOnModerationReport,
  assignAdminDeliveryOrder,
  getCommunicationsHub,
  listAllAdminPaymentTransactions,
  listEmailDeliveryLogs,
  resolveAdminRequest,
  sendAdminOfficialEmail,
  updateAdminOrderStatus,
  updateAdminRosterMember,
  updateMemberGovernance,
  updateMemberRestrictionOrSuspension,
  upsertCommunicationTemplate,
};
