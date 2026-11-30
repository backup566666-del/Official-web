// Client-side typed API helpers for Free City Project Team Control Center (/api/project-team/*),
// workspace session resolution (/api/workspace/session), automatic welcome email, and site customization.
import type { User } from "firebase/auth";
import type {
  AdminRequestItem,
  CitizenStatus,
  CommunicationLog,
  CommunicationTemplate,
  DisciplinaryRecord,
  EmailTransportStatus,
  EnrichedMemberSummary,
  MemberAccountStatus,
  MemberCategory,
  MemberFullDossier,
  ModerationQueueStatus,
  ModerationReport,
} from "./admin";
import type { CommunityEventDoc } from "./firebase";
import type { PaymentTransactionSummary, SupportedCurrency } from "./payments";
import type {
  BankExpenseRecord,
  BankLedgerEntry,
  BankWithdrawalRecord,
  EmailDeliveryRecord,
  FinanceAccessLevel,
  FreeCityBankSummary,
  ProductCatalogItemRecord,
  ProjectCustomRoleRecord,
  ProjectDepartmentRecord,
  ProjectDocumentRecord,
  ProjectRoadmapPhaseRecord,
  ProjectRoadmapTaskRecord,
  ProjectTeamCallerContext,
  ProjectTeamMemberRecord,
  ProjectTeamPermissionKey,
  ProjectTeamRoleKey,
  RoadmapPriority,
  RoadmapStatus,
  WebsiteActivityLogRecord,
  WebsiteCustomizationConfig,
  WebsiteCustomizationHistoryItem,
  WorkspaceSessionContext,
  WorkspaceSettingsRecord,
} from "./project-team";
import type { DeliveryOrderRecord, OrderDeliveryStatus } from "./topup-system";

async function ptAuthedRequest<T>(
  user: User,
  path: string,
  init: RequestInit = {},
  forceRefresh = false,
): Promise<T> {
  const token = await user.getIdToken(forceRefresh);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const errMsg =
      typeof data["error"] === "string"
        ? data["error"]
        : typeof data["message"] === "string"
          ? data["message"]
          : `Request failed (${res.status}).`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchWorkspaceSession(
  user: User,
  trackLogin = false,
  forceRefresh = false,
): Promise<WorkspaceSessionContext> {
  const qs = trackLogin ? "?trackLogin=1" : "";
  const res = await ptAuthedRequest<{ ok: true; session: WorkspaceSessionContext }>(
    user,
    `/api/workspace/session${qs}`,
    { method: "GET" },
    forceRefresh || trackLogin,
  );
  return res.session;
}

export async function triggerWelcomeEmailOnSignup(user: User, displayName?: string): Promise<void> {
  try {
    await ptAuthedRequest(user, "/api/auth/welcome-email", {
      method: "POST",
      body: JSON.stringify({ displayName }),
    });
  } catch {
    // Non-blocking welcome dispatch
  }
}

export async function logWorkspaceActivityClient(
  user: User,
  action: "profile_updated" | "discord_linked" | "discord_unlinked",
  summary: string,
): Promise<void> {
  try {
    await ptAuthedRequest(user, "/api/workspace/activity", {
      method: "POST",
      body: JSON.stringify({ action, summary }),
    });
  } catch {
    // Non-blocking activity log
  }
}

export async function fetchPublishedSiteCustomization(): Promise<WebsiteCustomizationConfig | null> {
  try {
    const res = await fetch("/api/site-customization", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { customization?: WebsiteCustomizationConfig };
    return data.customization ?? null;
  } catch {
    return null;
  }
}

export type ProjectTeamMeResponse = {
  ok: true;
  caller: ProjectTeamCallerContext;
  firestoreAdminConfigured: boolean;
  permissionCatalog: Array<{ key: ProjectTeamPermissionKey; label: string }>;
};

export async function fetchProjectTeamMe(user: User): Promise<ProjectTeamMeResponse> {
  return ptAuthedRequest<ProjectTeamMeResponse>(user, "/api/project-team/me", { method: "GET" });
}

export type ProjectOverviewResponse = {
  ok: true;
  caller: ProjectTeamCallerContext;
  kpis: {
    totalRegisteredUsers: number;
    verifiedCitizens: number;
    projectTeamCount: number;
    adminsAndModsCount: number;
    activeVipCount: number;
    totalOrders: number;
    awaitingDeliveryOrders: number;
    openReportsAndAppeals: number;
    publishedEventsCount: number;
    roadmapCompletionPercent: number;
  };
  bankSummary: FreeCityBankSummary;
  infrastructure: {
    paystackConfigured: boolean;
    botApiConfigured: boolean;
    botStatusLabel: string;
    gameServerTelemetryLabel: string;
  };
  roadmapPhases: ProjectRoadmapPhaseRecord[];
  recentActivity: WebsiteActivityLogRecord[];
  recentTransactions: PaymentTransactionSummary[];
};

export async function fetchProjectOverview(user: User): Promise<ProjectOverviewResponse> {
  return ptAuthedRequest<ProjectOverviewResponse>(user, "/api/project-team/overview", {
    method: "GET",
  });
}

export type FreeCityBankResponse = {
  ok: true;
  summary: FreeCityBankSummary;
  entries: BankLedgerEntry[];
  withdrawals: BankWithdrawalRecord[];
  expenses: BankExpenseRecord[];
  transactions: PaymentTransactionSummary[];
  financialAccessRoster: Array<{
    uid: string;
    email: string;
    displayName: string;
    roleLabel: string;
    departmentId: string;
    financeLevel: FinanceAccessLevel;
    status: string;
  }>;
  paystackLiveCheck?: {
    configured: boolean;
    ok: boolean;
    message: string;
    balances?: Array<{ currency: string; balanceMinor: number }>;
    settlementsCount?: number;
  };
};

export async function fetchFreeCityBank(
  user: User,
  probePaystack = false,
): Promise<FreeCityBankResponse> {
  return ptAuthedRequest<FreeCityBankResponse>(
    user,
    `/api/project-team/bank${probePaystack ? "?probePaystack=1" : ""}`,
    { method: "GET" },
  );
}

export async function syncFreeCityBank(
  user: User,
): Promise<FreeCityBankResponse & { syncedCount: number }> {
  return ptAuthedRequest(user, "/api/project-team/bank/sync", { method: "POST" });
}

export async function createWithdrawalClient(
  user: User,
  payload: {
    amountMinor: number;
    currency: SupportedCurrency;
    destinationLabel: string;
    accountNote: string;
    reason: string;
  },
): Promise<{ ok: true; withdrawal: BankWithdrawalRecord }> {
  return ptAuthedRequest(user, "/api/project-team/bank/withdrawals", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function transitionWithdrawalClient(
  user: User,
  withdrawalId: string,
  payload: {
    action: "approve" | "second_approve" | "mark_processing" | "complete" | "reject";
    payoutReference?: string;
    decisionNote?: string;
  },
): Promise<{ ok: true; withdrawal: BankWithdrawalRecord }> {
  return ptAuthedRequest(
    user,
    `/api/project-team/bank/withdrawals/${encodeURIComponent(withdrawalId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export async function createBankExpenseClient(
  user: User,
  payload: {
    title: string;
    category: string;
    departmentId: string;
    vendorName: string;
    amountMinor: number;
    currency: SupportedCurrency;
    receiptUrl?: string;
    receiptFileName?: string;
    notes?: string;
  },
): Promise<{ ok: true; expense: BankExpenseRecord }> {
  return ptAuthedRequest(user, "/api/project-team/bank/expenses", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function reviewBankExpenseClient(
  user: User,
  expenseId: string,
  decision: "approved" | "rejected",
  decisionNote?: string,
): Promise<{ ok: true; expense: BankExpenseRecord }> {
  return ptAuthedRequest(user, `/api/project-team/bank/expenses/${encodeURIComponent(expenseId)}`, {
    method: "PATCH",
    body: JSON.stringify({ decision, decisionNote }),
  });
}

export async function processBankRefundClient(
  user: User,
  payload: { paymentReference: string; amountMinor?: number; reason: string },
): Promise<{ ok: true; transaction: PaymentTransactionSummary; providerMessage: string }> {
  return ptAuthedRequest(user, "/api/project-team/bank/refund", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type FinancialAnalyticsReportResponse = {
  ok: true;
  report: {
    period: "daily" | "weekly" | "monthly" | "annual";
    generatedAt: string;
    summary: FreeCityBankSummary;
    revenueByProduct: Array<{
      name: string;
      catalogType: string;
      units: number;
      grossMinor: number;
    }>;
    expensesByDepartment: Array<{ departmentId: string; totalMinor: number; count: number }>;
    dailyTrend: Array<{
      date: string;
      incomingMinor: number;
      outflowMinor: number;
      netMinor: number;
    }>;
    csvText: string;
  };
};

export async function fetchFinancialReportClient(
  user: User,
  period: "daily" | "weekly" | "monthly" | "annual" = "monthly",
): Promise<FinancialAnalyticsReportResponse> {
  return ptAuthedRequest(user, `/api/project-team/reports?period=${period}`, { method: "GET" });
}

export async function downloadFinancialReportCsvClient(
  user: User,
  period: "daily" | "weekly" | "monthly" | "annual" = "monthly",
): Promise<string> {
  const token = await user.getIdToken();
  const res = await fetch(`/api/project-team/reports?period=${period}&format=csv`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Failed to export financial CSV report.");
  return res.text();
}

export type RoadmapResponse = {
  ok: true;
  phases: ProjectRoadmapPhaseRecord[];
  tasks: ProjectRoadmapTaskRecord[];
  departments: ProjectDepartmentRecord[];
  assignees: ProjectTeamMemberRecord[];
};

export async function fetchProjectRoadmapClient(user: User): Promise<RoadmapResponse> {
  return ptAuthedRequest(user, "/api/project-team/roadmap", { method: "GET" });
}

export async function saveRoadmapPhaseClient(
  user: User,
  payload: {
    phaseId?: string;
    order?: number;
    title: string;
    summary: string;
    status: RoadmapStatus;
    targetWindow: string;
    progressPercent: number;
  },
): Promise<{ ok: true; phase: ProjectRoadmapPhaseRecord }> {
  return ptAuthedRequest(user, "/api/project-team/roadmap/phases", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveRoadmapTaskClient(
  user: User,
  payload: {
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
  },
): Promise<{ ok: true; task: ProjectRoadmapTaskRecord }> {
  return ptAuthedRequest(user, "/api/project-team/roadmap/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function addRoadmapTaskCommentClient(
  user: User,
  taskId: string,
  body: string,
): Promise<{ ok: true; task: ProjectRoadmapTaskRecord }> {
  return ptAuthedRequest(
    user,
    `/api/project-team/roadmap/tasks/${encodeURIComponent(taskId)}/comments`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
}

export async function deleteRoadmapTaskClient(user: User, taskId: string): Promise<void> {
  await ptAuthedRequest(user, `/api/project-team/roadmap/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
  });
}

export type CustomizationStudioResponse = {
  ok: true;
  draft: WebsiteCustomizationConfig;
  published: WebsiteCustomizationConfig;
  history: WebsiteCustomizationHistoryItem[];
};

export async function fetchCustomizationStudioClient(
  user: User,
): Promise<CustomizationStudioResponse> {
  return ptAuthedRequest(user, "/api/project-team/customization", { method: "GET" });
}

export async function saveCustomizationDraftClient(
  user: User,
  config: WebsiteCustomizationConfig,
): Promise<{ ok: true; draft: WebsiteCustomizationConfig }> {
  return ptAuthedRequest(user, "/api/project-team/customization/draft", {
    method: "PUT",
    body: JSON.stringify({ config }),
  });
}

export async function publishCustomizationClient(
  user: User,
  summary?: string,
): Promise<{ ok: true; published: WebsiteCustomizationConfig; version: number }> {
  return ptAuthedRequest(user, "/api/project-team/customization/publish", {
    method: "POST",
    body: JSON.stringify({ summary }),
  });
}

export async function rollbackCustomizationClient(
  user: User,
  historyDocId: string,
): Promise<{ ok: true; published: WebsiteCustomizationConfig }> {
  return ptAuthedRequest(user, "/api/project-team/customization/rollback", {
    method: "POST",
    body: JSON.stringify({ historyDocId }),
  });
}

export type ProjectTeamRosterResponse = {
  ok: true;
  roster: ProjectTeamMemberRecord[];
  departments: ProjectDepartmentRecord[];
  customRoles: ProjectCustomRoleRecord[];
  adminRoster: EnrichedMemberSummary[];
  registeredMembers: Array<
    EnrichedMemberSummary & {
      projectTeamRole: string | null;
      projectTeamDepartment: string | null;
      projectTeamStatus: string | null;
    }
  >;
};

export async function fetchProjectTeamRosterClient(user: User): Promise<ProjectTeamRosterResponse> {
  return ptAuthedRequest(user, "/api/project-team/team", { method: "GET" });
}

export async function saveProjectDepartmentClient(
  user: User,
  payload: {
    departmentId?: string;
    name: string;
    description: string;
    leadUid?: string | null;
    leadName?: string | null;
  },
): Promise<{ ok: true; department: ProjectDepartmentRecord }> {
  return ptAuthedRequest(user, "/api/project-team/team/departments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function appointMemberToRoleClient(
  user: User,
  payload: {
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
  },
): Promise<{ ok: true; targetWorkspace: "project_team" | "admin_panel"; emailStatus: string }> {
  return ptAuthedRequest(user, "/api/project-team/team/appoint", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTeamMemberClient(
  user: User,
  targetUid: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true }> {
  return ptAuthedRequest(user, `/api/project-team/team/members/${encodeURIComponent(targetUid)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function saveCustomRoleClient(
  user: User,
  payload: {
    roleId?: string;
    label: string;
    description: string;
    workspaceTarget: "project_team" | "admin_panel";
    financeLevel: FinanceAccessLevel;
    permissions: ProjectTeamPermissionKey[];
  },
): Promise<{ ok: true; role: ProjectCustomRoleRecord }> {
  return ptAuthedRequest(user, "/api/project-team/roles/custom", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type ProductsCatalogResponse = {
  ok: true;
  products: ProductCatalogItemRecord[];
  totals: {
    totalCatalogItems: number;
    enabledItems: number;
    totalUnitsSold: number;
    totalGrossRevenueMinor: number;
  };
  recentTransactions: PaymentTransactionSummary[];
};

export async function fetchProductsCatalogClient(user: User): Promise<ProductsCatalogResponse> {
  return ptAuthedRequest(user, "/api/project-team/products", { method: "GET" });
}

export async function saveProductOverrideClient(
  user: User,
  payload: {
    productId?: string;
    catalogType?: "fc_topup" | "vip_subscription" | "custom";
    name: string;
    summary?: string;
    badge?: string;
    enabled?: boolean;
    discountPercent?: number;
    overridePricesMinor?: Partial<Record<SupportedCurrency, number>>;
  },
): Promise<{ ok: true }> {
  return ptAuthedRequest(user, "/api/project-team/products", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export type CommunityOperationsResponse = {
  ok: true;
  events: Array<CommunityEventDoc & { id: string }>;
  discordLinkedCount: number;
  verifiedGuildMembersCount: number;
  botConfigured: boolean;
  emailTransport: EmailTransportStatus;
  recentCommsLogs: CommunicationLog[];
  notificationsCount: number;
};

export async function fetchCommunityOperationsClient(
  user: User,
): Promise<CommunityOperationsResponse> {
  return ptAuthedRequest(user, "/api/project-team/community", { method: "GET" });
}

export async function saveCommunityEventClient(
  user: User,
  payload: {
    id?: string;
    title: string;
    startsAt: string;
    location?: string;
    description: string;
    published?: boolean;
  },
): Promise<{ ok: true; event: CommunityEventDoc & { id: string } }> {
  return ptAuthedRequest(user, "/api/project-team/community/events", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type GameOperationsResponse = {
  ok: true;
  deliveryOrders: DeliveryOrderRecord[];
  deliveryStats: {
    total: number;
    awaitingDelivery: number;
    processing: number;
    delivered: number;
    overdue: number;
  };
  botIntegration: {
    configured: boolean;
    healthy: boolean;
    statusLabel: string;
  };
  gameServerStatus: {
    connected: boolean;
    statusLabel: string;
    note: string;
  };
};

export async function fetchGameOperationsClient(user: User): Promise<GameOperationsResponse> {
  return ptAuthedRequest(user, "/api/project-team/game-ops", { method: "GET" });
}

export async function updateGameOpsOrderClient(
  user: User,
  orderId: string,
  payload: {
    action?: "assign";
    nextStatus?: OrderDeliveryStatus;
    deliveryEvidence?: string;
    adminNotes?: string;
    reason?: string;
  },
): Promise<{ ok: true; order: DeliveryOrderRecord }> {
  return ptAuthedRequest(user, `/api/project-team/game-ops/orders/${encodeURIComponent(orderId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export type CustomerSupportResponse = {
  ok: true;
  requests: AdminRequestItem[];
  moderationReports: ModerationReport[];
  disciplinaryRecords: DisciplinaryRecord[];
  staffOnlineCount: number;
};

export async function fetchCustomerSupportClient(user: User): Promise<CustomerSupportResponse> {
  return ptAuthedRequest(user, "/api/project-team/support", { method: "GET" });
}

export async function resolveSupportRequestClient(
  user: User,
  requestId: string,
  payload: { status: "under_review" | "approved" | "rejected"; decisionNote: string },
): Promise<{ ok: true; item: AdminRequestItem }> {
  return ptAuthedRequest(
    user,
    `/api/project-team/support/requests/${encodeURIComponent(requestId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export async function actSupportReportClient(
  user: User,
  reportId: string,
  payload: {
    queueStatus: ModerationQueueStatus;
    actionSummary?: string;
    responseToReporter?: string;
  },
): Promise<{ ok: true; report: ModerationReport }> {
  return ptAuthedRequest(
    user,
    `/api/project-team/support/reports/${encodeURIComponent(reportId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export type CommunicationsCenterResponse = {
  ok: true;
  transport: EmailTransportStatus;
  templates: CommunicationTemplate[];
  logs: CommunicationLog[];
  automaticEmailLogs: EmailDeliveryRecord[];
};

export async function fetchCommunicationsCenterClient(
  user: User,
): Promise<CommunicationsCenterResponse> {
  return ptAuthedRequest(user, "/api/project-team/communications", { method: "GET" });
}

export async function sendProjectCommunicationClient(
  user: User,
  payload: {
    toEmail: string;
    recipientUid?: string;
    subject: string;
    bodyText: string;
    category: string;
  },
): Promise<{ ok: boolean; log: CommunicationLog; message: string }> {
  return ptAuthedRequest(user, "/api/project-team/communications/send", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveProjectTemplateClient(
  user: User,
  payload: {
    templateId?: string;
    name: string;
    category: CommunicationTemplate["category"];
    subject: string;
    bodyText: string;
  },
): Promise<{ ok: true; template: CommunicationTemplate }> {
  return ptAuthedRequest(user, "/api/project-team/communications/templates", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type GlobalAccountsResponse = {
  ok: true;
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
};

export async function fetchGlobalAccountsClient(
  user: User,
  filters?: { search?: string; filter?: string },
): Promise<GlobalAccountsResponse> {
  const qs = new URLSearchParams();
  if (filters?.search) qs.set("search", filters.search);
  if (filters?.filter) qs.set("filter", filters.filter);
  return ptAuthedRequest(
    user,
    `/api/project-team/accounts${qs.toString() ? `?${qs.toString()}` : ""}`,
    { method: "GET" },
  );
}

export async function fetchGlobalAccountDossierClient(
  user: User,
  targetUid: string,
): Promise<{
  ok: true;
  dossier: MemberFullDossier;
  projectTeamRecord: ProjectTeamMemberRecord | null;
  activityLogs: WebsiteActivityLogRecord[];
}> {
  return ptAuthedRequest(user, `/api/project-team/accounts/${encodeURIComponent(targetUid)}`, {
    method: "GET",
  });
}

export async function updateGlobalAccountClient(
  user: User,
  targetUid: string,
  payload: {
    accountStatus?: MemberAccountStatus;
    reason?: string;
    username?: string;
    inGameId?: string;
    factionOrDepartment?: string;
    citizenStatus?: CitizenStatus;
    memberCategory?: MemberCategory;
  },
): Promise<{ ok: true }> {
  return ptAuthedRequest(user, `/api/project-team/accounts/${encodeURIComponent(targetUid)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchTeamHistoryClient(user: User): Promise<{
  ok: true;
  roster: ProjectTeamMemberRecord[];
  departments: ProjectDepartmentRecord[];
  historyLogs: WebsiteActivityLogRecord[];
}> {
  return ptAuthedRequest(user, "/api/project-team/history", { method: "GET" });
}

export async function fetchActivityLogsClient(
  user: User,
  filters?: { category?: string; search?: string; dateFrom?: string; dateTo?: string },
): Promise<{ ok: true; logs: WebsiteActivityLogRecord[] }> {
  const qs = new URLSearchParams();
  if (filters?.category) qs.set("category", filters.category);
  if (filters?.search) qs.set("search", filters.search);
  if (filters?.dateFrom) qs.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) qs.set("dateTo", filters.dateTo);
  return ptAuthedRequest(
    user,
    `/api/project-team/activity-logs${qs.toString() ? `?${qs.toString()}` : ""}`,
    { method: "GET" },
  );
}

export async function downloadActivityLogsCsvClient(
  user: User,
  filters?: { category?: string; search?: string },
): Promise<string> {
  const token = await user.getIdToken();
  const qs = new URLSearchParams({ format: "csv" });
  if (filters?.category) qs.set("category", filters.category);
  if (filters?.search) qs.set("search", filters.search);
  const res = await fetch(`/api/project-team/activity-logs?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Failed to export activity logs CSV.");
  return res.text();
}

export async function fetchProjectDocumentsClient(
  user: User,
  folder = "all",
): Promise<{ ok: true; documents: ProjectDocumentRecord[] }> {
  return ptAuthedRequest(user, `/api/project-team/documents?folder=${encodeURIComponent(folder)}`, {
    method: "GET",
  });
}

export async function saveProjectDocumentClient(
  user: User,
  payload: {
    docId?: string;
    title: string;
    folder: string;
    category: ProjectDocumentRecord["category"];
    content: string;
    accessLevel: ProjectDocumentRecord["accessLevel"];
    attachmentName?: string;
    attachmentUrl?: string;
    revisionNote?: string;
  },
): Promise<{ ok: true; document: ProjectDocumentRecord }> {
  return ptAuthedRequest(user, "/api/project-team/documents", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteProjectDocumentClient(user: User, docId: string): Promise<void> {
  await ptAuthedRequest(user, `/api/project-team/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

export type WorkspaceSettingsResponse = {
  ok: true;
  settings: WorkspaceSettingsRecord;
  environmentHealth: {
    firestoreAdminConfigured: boolean;
    paystackConfigured: boolean;
    discordBotConfigured: boolean;
    emailTransportConfigured: boolean;
  };
};

export async function fetchWorkspaceSettingsClient(user: User): Promise<WorkspaceSettingsResponse> {
  return ptAuthedRequest(user, "/api/project-team/settings", { method: "GET" });
}

export async function updateWorkspaceSettingsClient(
  user: User,
  patch: Partial<WorkspaceSettingsRecord>,
): Promise<{ ok: true; settings: WorkspaceSettingsRecord }> {
  return ptAuthedRequest(user, "/api/project-team/settings", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
