// Free City Project Team Control Center — Shared RBAC, Account Experience Separation,
// 17-Section Navigation Schema, Free City Bank, Roadmap, Customization Studio, and Records types.
import type { AdminCallerContext, AdminPermissionKey, AdminRoleKey } from "./admin";
import type { SupportedCurrency } from "./payments";

export type AccountExperienceCategory = "founder" | "project_team" | "administrator" | "member";

export type ProjectTeamSectionGroup = "WORKSPACE" | "OPERATIONS" | "RECORDS AND CONTROL";

export type ProjectTeamSectionId =
  | "overview"
  | "bank"
  | "roadmap"
  | "customization"
  | "team"
  | "roles"
  | "products"
  | "community"
  | "game_ops"
  | "support"
  | "communications"
  | "accounts"
  | "team_history"
  | "financial_reports"
  | "security_logs"
  | "documents"
  | "settings";

export type FinanceAccessLevel =
  "none" | "finance_viewer" | "finance_officer" | "finance_manager" | "financial_approver";

export type ProjectTeamRoleKey =
  | "founder"
  | "owner"
  | "project_team_member"
  | "project_manager"
  | "department_head"
  | "finance_manager"
  | "finance_officer"
  | "web_dev_manager"
  | "community_manager"
  | "game_ops_manager"
  | "customer_support_officer"
  | "custom";

export type AppointableRoleKey =
  Exclude<ProjectTeamRoleKey, "founder" | "owner"> | AdminRoleKey | "administrator";

export type ProjectTeamPermissionKey =
  | "pt.overview.view"
  | "pt.bank.view"
  | "pt.bank.transactions.view"
  | "pt.bank.paystack.sync"
  | "pt.bank.withdrawals.request"
  | "pt.bank.withdrawals.approve"
  | "pt.bank.refunds.process"
  | "pt.bank.expenses.create"
  | "pt.bank.expenses.approve"
  | "pt.bank.reports.export"
  | "pt.roadmap.view"
  | "pt.roadmap.manage"
  | "pt.customization.view"
  | "pt.customization.edit"
  | "pt.customization.publish"
  | "pt.team.view"
  | "pt.team.manage"
  | "pt.departments.manage"
  | "pt.roles.view"
  | "pt.roles.appoint"
  | "pt.roles.customize"
  | "pt.products.view"
  | "pt.products.manage"
  | "pt.community.view"
  | "pt.community.manage"
  | "pt.game_ops.view"
  | "pt.game_ops.manage"
  | "pt.support.view"
  | "pt.support.resolve"
  | "pt.communications.view"
  | "pt.communications.send"
  | "pt.accounts.view"
  | "pt.accounts.manage"
  | "pt.history.view"
  | "pt.reports.view"
  | "pt.reports.export"
  | "pt.security_logs.view"
  | "pt.security_logs.export"
  | "pt.documents.view"
  | "pt.documents.manage"
  | "pt.settings.view"
  | "pt.settings.manage";

export const ALL_PROJECT_TEAM_PERMISSIONS: readonly ProjectTeamPermissionKey[] = [
  "pt.overview.view",
  "pt.bank.view",
  "pt.bank.transactions.view",
  "pt.bank.paystack.sync",
  "pt.bank.withdrawals.request",
  "pt.bank.withdrawals.approve",
  "pt.bank.refunds.process",
  "pt.bank.expenses.create",
  "pt.bank.expenses.approve",
  "pt.bank.reports.export",
  "pt.roadmap.view",
  "pt.roadmap.manage",
  "pt.customization.view",
  "pt.customization.edit",
  "pt.customization.publish",
  "pt.team.view",
  "pt.team.manage",
  "pt.departments.manage",
  "pt.roles.view",
  "pt.roles.appoint",
  "pt.roles.customize",
  "pt.products.view",
  "pt.products.manage",
  "pt.community.view",
  "pt.community.manage",
  "pt.game_ops.view",
  "pt.game_ops.manage",
  "pt.support.view",
  "pt.support.resolve",
  "pt.communications.view",
  "pt.communications.send",
  "pt.accounts.view",
  "pt.accounts.manage",
  "pt.history.view",
  "pt.reports.view",
  "pt.reports.export",
  "pt.security_logs.view",
  "pt.security_logs.export",
  "pt.documents.view",
  "pt.documents.manage",
  "pt.settings.view",
  "pt.settings.manage",
] as const;

export const PROJECT_TEAM_PERMISSION_META: Record<
  ProjectTeamPermissionKey,
  { label: string; group: string; sensitive?: boolean }
> = {
  "pt.overview.view": { label: "View Project Overview", group: "Workspace" },
  "pt.bank.view": { label: "View Free City Bank Summary", group: "Finance", sensitive: true },
  "pt.bank.transactions.view": {
    label: "View Bank Ledger & Incoming/Outgoing Cashflow",
    group: "Finance",
    sensitive: true,
  },
  "pt.bank.paystack.sync": { label: "Reconcile Paystack Settlements", group: "Finance" },
  "pt.bank.withdrawals.request": { label: "Submit Withdrawal Requests", group: "Finance" },
  "pt.bank.withdrawals.approve": {
    label: "Approve & Complete Payout Withdrawals",
    group: "Finance",
    sensitive: true,
  },
  "pt.bank.refunds.process": {
    label: "Authorize & Process Paystack Refunds",
    group: "Finance",
    sensitive: true,
  },
  "pt.bank.expenses.create": { label: "Submit Project Expenses", group: "Finance" },
  "pt.bank.expenses.approve": {
    label: "Approve & Post Project Expenses",
    group: "Finance",
    sensitive: true,
  },
  "pt.bank.reports.export": { label: "Export Financial Statements", group: "Finance" },
  "pt.roadmap.view": { label: "View Project Roadmap & Tasks", group: "Roadmap" },
  "pt.roadmap.manage": { label: "Create, Assign & Update Roadmap Tasks", group: "Roadmap" },
  "pt.customization.view": {
    label: "View Website Customization Studio",
    group: "Customization",
  },
  "pt.customization.edit": {
    label: "Edit Drafts, Branding & Page Overrides",
    group: "Customization",
  },
  "pt.customization.publish": {
    label: "Publish & Rollback Live Website Customizations",
    group: "Customization",
    sensitive: true,
  },
  "pt.team.view": { label: "View Project Team Roster & Departments", group: "Organization" },
  "pt.team.manage": {
    label: "Modify Team Member Status & Department Assignment",
    group: "Organization",
    sensitive: true,
  },
  "pt.departments.manage": { label: "Manage Organizational Departments", group: "Organization" },
  "pt.roles.view": { label: "View Role Appointments & Matrix", group: "Roles" },
  "pt.roles.appoint": {
    label: "Appoint & Revoke Project Team / Admin Roles",
    group: "Roles",
    sensitive: true,
  },
  "pt.roles.customize": {
    label: "Create & Customize Roles & Permission Sets",
    group: "Roles",
    sensitive: true,
  },
  "pt.products.view": { label: "View Store Products & Revenue", group: "Operations" },
  "pt.products.manage": {
    label: "Edit Store Prices, Availability & Discounts",
    group: "Operations",
    sensitive: true,
  },
  "pt.community.view": { label: "View Community Events & Discord Overview", group: "Operations" },
  "pt.community.manage": { label: "Manage Community Events & Announcements", group: "Operations" },
  "pt.game_ops.view": {
    label: "View Game Operations & Delivery Infrastructure",
    group: "Operations",
  },
  "pt.game_ops.manage": { label: "Manage Game Delivery Orders & Ops Notes", group: "Operations" },
  "pt.support.view": { label: "View Support Tickets, Requests & Moderation", group: "Operations" },
  "pt.support.resolve": { label: "Resolve Support Requests & Disputes", group: "Operations" },
  "pt.communications.view": {
    label: "View Official Email Templates & Dispatch Logs",
    group: "Comms",
  },
  "pt.communications.send": { label: "Dispatch Official Emails & Notices", group: "Comms" },
  "pt.accounts.view": {
    label: "View Global Account Records & Dossiers",
    group: "Records",
    sensitive: true,
  },
  "pt.accounts.manage": {
    label: "Manage Account Restrictions, Suspensions & Citizen Status",
    group: "Records",
    sensitive: true,
  },
  "pt.history.view": { label: "View Project Team Appointment & Action History", group: "Records" },
  "pt.reports.view": {
    label: "View Financial Reports & Analytics",
    group: "Records",
    sensitive: true,
  },
  "pt.reports.export": { label: "Export Analytics & Audit Datasets", group: "Records" },
  "pt.security_logs.view": {
    label: "View Unified Security & Activity Logs",
    group: "Records",
    sensitive: true,
  },
  "pt.security_logs.export": { label: "Export Security Logs", group: "Records" },
  "pt.documents.view": { label: "View Project Documents & Policies", group: "Documents" },
  "pt.documents.manage": {
    label: "Create, Update & Archive Project Documents",
    group: "Documents",
  },
  "pt.settings.view": { label: "View Workspace Policies", group: "Settings" },
  "pt.settings.manage": {
    label: "Update Workspace Policies & Approval Thresholds",
    group: "Settings",
    sensitive: true,
  },
};

export const FINANCE_LEVEL_LABELS: Record<FinanceAccessLevel, string> = {
  none: "No Financial Access",
  finance_viewer: "Finance Viewer (Read Only)",
  finance_officer: "Finance Officer (Expenses & Payout Requests)",
  finance_manager: "Finance Manager (Refunds, Expenses & Sync)",
  financial_approver: "Financial Approver (Full Payout Authorization)",
};

export const FINANCE_LEVEL_PERMISSIONS: Record<
  FinanceAccessLevel,
  readonly ProjectTeamPermissionKey[]
> = {
  none: [],
  finance_viewer: ["pt.bank.view", "pt.bank.transactions.view", "pt.reports.view"],
  finance_officer: [
    "pt.bank.view",
    "pt.bank.transactions.view",
    "pt.bank.paystack.sync",
    "pt.bank.withdrawals.request",
    "pt.bank.expenses.create",
    "pt.reports.view",
    "pt.reports.export",
  ],
  finance_manager: [
    "pt.bank.view",
    "pt.bank.transactions.view",
    "pt.bank.paystack.sync",
    "pt.bank.withdrawals.request",
    "pt.bank.refunds.process",
    "pt.bank.expenses.create",
    "pt.bank.expenses.approve",
    "pt.bank.reports.export",
    "pt.reports.view",
    "pt.reports.export",
  ],
  financial_approver: [
    "pt.bank.view",
    "pt.bank.transactions.view",
    "pt.bank.paystack.sync",
    "pt.bank.withdrawals.request",
    "pt.bank.withdrawals.approve",
    "pt.bank.refunds.process",
    "pt.bank.expenses.create",
    "pt.bank.expenses.approve",
    "pt.bank.reports.export",
    "pt.reports.view",
    "pt.reports.export",
  ],
};

export const PROJECT_TEAM_ROLE_LABELS: Record<ProjectTeamRoleKey, string> = {
  founder: "Founder",
  owner: "Owner",
  project_team_member: "Project Team Member",
  project_manager: "Project Manager",
  department_head: "Department Head",
  finance_manager: "Finance Manager",
  finance_officer: "Finance Officer",
  web_dev_manager: "Website Development Manager",
  community_manager: "Community Manager",
  game_ops_manager: "Game Operations Manager",
  customer_support_officer: "Customer Support Officer",
  custom: "Custom Project Team Role",
};

export const ALL_ROLE_DIRECTORY_META: ReadonlyArray<{
  roleKey: string;
  label: string;
  workspaceTarget: "project_team" | "admin_panel";
  description: string;
}> = [
  {
    roleKey: "founder",
    label: "Founder",
    workspaceTarget: "project_team",
    description: "Highest executive authority across the entire Free City platform.",
  },
  {
    roleKey: "owner",
    label: "Owner",
    workspaceTarget: "project_team",
    description: "Co-executive authority over Project Team, Bank, and Global Controls.",
  },
  {
    roleKey: "project_team_member",
    label: "Project Team Member",
    workspaceTarget: "project_team",
    description: "Core project team collaborator scoped to assigned department permissions.",
  },
  {
    roleKey: "project_manager",
    label: "Project Manager",
    workspaceTarget: "project_team",
    description:
      "Leads project roadmap, team coordination, documents, and cross-department delivery.",
  },
  {
    roleKey: "department_head",
    label: "Department Head",
    workspaceTarget: "project_team",
    description: "Oversees assigned department operations, staff roster, and roadmap tasks.",
  },
  {
    roleKey: "finance_manager",
    label: "Finance Manager",
    workspaceTarget: "project_team",
    description:
      "Controls Free City Bank reconciliation, expenses, refunds, and financial reports.",
  },
  {
    roleKey: "finance_officer",
    label: "Finance Officer",
    workspaceTarget: "project_team",
    description:
      "Monitors financial cashflow, reconciles Paystack, and logs expense/payout requests.",
  },
  {
    roleKey: "web_dev_manager",
    label: "Website Development Manager",
    workspaceTarget: "project_team",
    description:
      "Operates Website Customization Studio, drafts/publish workflows, and product catalog.",
  },
  {
    roleKey: "community_manager",
    label: "Community Manager",
    workspaceTarget: "project_team",
    description: "Directs community events, announcements, communications, and citizen relations.",
  },
  {
    roleKey: "game_ops_manager",
    label: "Game Operations Manager",
    workspaceTarget: "project_team",
    description:
      "Manages in-game fulfillment queues, game ops notes, and player delivery integrity.",
  },
  {
    roleKey: "customer_support_officer",
    label: "Customer Support Officer",
    workspaceTarget: "project_team",
    description: "Handles support tickets, appeals, communications, and account dossiers.",
  },
  {
    roleKey: "head_administrator",
    label: "Head Administrator",
    workspaceTarget: "admin_panel",
    description: "Senior Administrator inside normal Member Portal + Administrator Panel.",
  },
  {
    roleKey: "administrator",
    label: "Administrator",
    workspaceTarget: "admin_panel",
    description: "Authorized Administrator inside Member Portal + Administrator Panel.",
  },
  {
    roleKey: "website_moderator",
    label: "Website Moderator",
    workspaceTarget: "admin_panel",
    description: "Moderation specialist inside Member Portal + Administrator Panel.",
  },
];

export const PROJECT_TEAM_ROLE_PRESETS: Record<
  ProjectTeamRoleKey,
  readonly ProjectTeamPermissionKey[]
> = {
  founder: [...ALL_PROJECT_TEAM_PERMISSIONS],
  owner: [...ALL_PROJECT_TEAM_PERMISSIONS],
  project_team_member: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.team.view",
    "pt.documents.view",
    "pt.history.view",
  ],
  project_manager: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.roadmap.manage",
    "pt.team.view",
    "pt.team.manage",
    "pt.departments.manage",
    "pt.roles.view",
    "pt.community.view",
    "pt.game_ops.view",
    "pt.support.view",
    "pt.communications.view",
    "pt.communications.send",
    "pt.accounts.view",
    "pt.history.view",
    "pt.documents.view",
    "pt.documents.manage",
  ],
  department_head: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.roadmap.manage",
    "pt.team.view",
    "pt.team.manage",
    "pt.accounts.view",
    "pt.history.view",
    "pt.documents.view",
    "pt.documents.manage",
    "pt.communications.view",
  ],
  finance_manager: [
    "pt.overview.view",
    "pt.bank.view",
    "pt.bank.transactions.view",
    "pt.bank.paystack.sync",
    "pt.bank.withdrawals.request",
    "pt.bank.refunds.process",
    "pt.bank.expenses.create",
    "pt.bank.expenses.approve",
    "pt.bank.reports.export",
    "pt.products.view",
    "pt.accounts.view",
    "pt.reports.view",
    "pt.reports.export",
    "pt.documents.view",
  ],
  finance_officer: [
    "pt.overview.view",
    "pt.bank.view",
    "pt.bank.transactions.view",
    "pt.bank.paystack.sync",
    "pt.bank.withdrawals.request",
    "pt.bank.expenses.create",
    "pt.reports.view",
    "pt.reports.export",
    "pt.documents.view",
  ],
  web_dev_manager: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.roadmap.manage",
    "pt.customization.view",
    "pt.customization.edit",
    "pt.customization.publish",
    "pt.products.view",
    "pt.products.manage",
    "pt.documents.view",
    "pt.documents.manage",
  ],
  community_manager: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.community.view",
    "pt.community.manage",
    "pt.communications.view",
    "pt.communications.send",
    "pt.accounts.view",
    "pt.documents.view",
  ],
  game_ops_manager: [
    "pt.overview.view",
    "pt.roadmap.view",
    "pt.roadmap.manage",
    "pt.game_ops.view",
    "pt.game_ops.manage",
    "pt.accounts.view",
    "pt.documents.view",
  ],
  customer_support_officer: [
    "pt.overview.view",
    "pt.support.view",
    "pt.support.resolve",
    "pt.communications.view",
    "pt.communications.send",
    "pt.accounts.view",
    "pt.documents.view",
  ],
  custom: ["pt.overview.view", "pt.documents.view"],
};

export const PROJECT_TEAM_SECTIONS: ReadonlyArray<{
  id: ProjectTeamSectionId;
  order: number;
  group: ProjectTeamSectionGroup;
  label: string;
  shortLabel: string;
  requiredAny: readonly ProjectTeamPermissionKey[];
}> = [
  {
    id: "overview",
    order: 1,
    group: "WORKSPACE",
    label: "Project Overview",
    shortLabel: "Overview",
    requiredAny: ["pt.overview.view"],
  },
  {
    id: "bank",
    order: 2,
    group: "WORKSPACE",
    label: "Free City Bank",
    shortLabel: "Bank",
    requiredAny: ["pt.bank.view", "pt.bank.transactions.view"],
  },
  {
    id: "roadmap",
    order: 3,
    group: "WORKSPACE",
    label: "Project Roadmap",
    shortLabel: "Roadmap",
    requiredAny: ["pt.roadmap.view", "pt.roadmap.manage"],
  },
  {
    id: "customization",
    order: 4,
    group: "WORKSPACE",
    label: "Website Customization Studio",
    shortLabel: "Customization",
    requiredAny: ["pt.customization.view", "pt.customization.edit", "pt.customization.publish"],
  },
  {
    id: "team",
    order: 5,
    group: "WORKSPACE",
    label: "Project Team Management",
    shortLabel: "Project Team",
    requiredAny: ["pt.team.view", "pt.team.manage", "pt.departments.manage"],
  },
  {
    id: "roles",
    order: 6,
    group: "WORKSPACE",
    label: "Appointment and Role Management",
    shortLabel: "Roles",
    requiredAny: ["pt.roles.view", "pt.roles.appoint", "pt.roles.customize"],
  },
  {
    id: "products",
    order: 7,
    group: "OPERATIONS",
    label: "Products and Sales",
    shortLabel: "Products",
    requiredAny: ["pt.products.view", "pt.products.manage"],
  },
  {
    id: "community",
    order: 8,
    group: "OPERATIONS",
    label: "Community Management",
    shortLabel: "Community",
    requiredAny: ["pt.community.view", "pt.community.manage"],
  },
  {
    id: "game_ops",
    order: 9,
    group: "OPERATIONS",
    label: "Game Operations",
    shortLabel: "Game Ops",
    requiredAny: ["pt.game_ops.view", "pt.game_ops.manage"],
  },
  {
    id: "support",
    order: 10,
    group: "OPERATIONS",
    label: "Customer Support",
    shortLabel: "Support",
    requiredAny: ["pt.support.view", "pt.support.resolve"],
  },
  {
    id: "communications",
    order: 11,
    group: "OPERATIONS",
    label: "Official Communications",
    shortLabel: "Comms",
    requiredAny: ["pt.communications.view", "pt.communications.send"],
  },
  {
    id: "accounts",
    order: 12,
    group: "RECORDS AND CONTROL",
    label: "Global Account Records",
    shortLabel: "Accounts",
    requiredAny: ["pt.accounts.view", "pt.accounts.manage"],
  },
  {
    id: "team_history",
    order: 13,
    group: "RECORDS AND CONTROL",
    label: "Project Team History",
    shortLabel: "Team History",
    requiredAny: ["pt.history.view"],
  },
  {
    id: "financial_reports",
    order: 14,
    group: "RECORDS AND CONTROL",
    label: "Financial Reports and Analytics",
    shortLabel: "Reports",
    requiredAny: ["pt.reports.view", "pt.reports.export"],
  },
  {
    id: "security_logs",
    order: 15,
    group: "RECORDS AND CONTROL",
    label: "Security and Activity Logs",
    shortLabel: "Security Logs",
    requiredAny: ["pt.security_logs.view", "pt.security_logs.export"],
  },
  {
    id: "documents",
    order: 16,
    group: "RECORDS AND CONTROL",
    label: "Documents and Resources",
    shortLabel: "Documents",
    requiredAny: ["pt.documents.view", "pt.documents.manage"],
  },
  {
    id: "settings",
    order: 17,
    group: "RECORDS AND CONTROL",
    label: "Workspace Settings",
    shortLabel: "Settings",
    requiredAny: ["pt.settings.view", "pt.settings.manage"],
  },
] as const;

export type ProjectDepartmentRecord = {
  departmentId: string;
  name: string;
  description: string;
  leadUid?: string | null;
  leadName?: string | null;
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
};

export const DEFAULT_PROJECT_DEPARTMENTS: ReadonlyArray<{
  departmentId: string;
  name: string;
  description: string;
}> = [
  {
    departmentId: "executive_leadership",
    name: "Executive Leadership",
    description: "Founder and executive officers governing Free City strategy and final approvals.",
  },
  {
    departmentId: "project_management",
    name: "Project Management",
    description: "Cross-functional roadmap planning, sprint execution, and milestone coordination.",
  },
  {
    departmentId: "finance_operations",
    name: "Finance and Operations",
    description: "Free City Bank ledger governance, Paystack reconciliation, payouts, and budgets.",
  },
  {
    departmentId: "web_software_dev",
    name: "Website and Software Development",
    description: "Platform architecture, customization studio, store integration, and tooling.",
  },
  {
    departmentId: "game_operations",
    name: "Game Operations",
    description: "In-game fulfillment workflows, asset verification, and RP server readiness.",
  },
  {
    departmentId: "community_management",
    name: "Community Management",
    description:
      "Events calendar, Discord engagement, whitelist pipelines, and city announcements.",
  },
  {
    departmentId: "moderation_safety",
    name: "Moderation and Safety",
    description: "Rulebook enforcement, player safety reviews, and disciplinary governance.",
  },
  {
    departmentId: "marketing_growth",
    name: "Marketing and Growth",
    description: "Branding, showcase assets, promotional campaigns, and citizen acquisition.",
  },
  {
    departmentId: "customer_support",
    name: "Customer Support",
    description: "Member inquiries, transaction assistance, appeals resolution, and onboarding.",
  },
];

export type ProjectTeamMemberRecord = {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
  role: ProjectTeamRoleKey;
  customRoleId?: string | null;
  roleLabel?: string;
  departmentId: string;
  positionTitle: string;
  responsibilities: string;
  financeLevel: FinanceAccessLevel;
  status: "active" | "suspended" | "removed";
  customAllowPermissions: ProjectTeamPermissionKey[];
  customDenyPermissions: ProjectTeamPermissionKey[];
  permissions?: ProjectTeamPermissionKey[];
  appointedByUid: string;
  appointedByEmail: string;
  appointedAt: string;
  updatedAt: string;
  removedAt?: string | null;
  suspendedReason?: string | null;
};

export type ProjectCustomRoleRecord = {
  roleId: string;
  label: string;
  description: string;
  workspaceTarget: "project_team" | "admin_panel";
  financeLevel: FinanceAccessLevel;
  permissions: ProjectTeamPermissionKey[];
  adminPermissions?: AdminPermissionKey[];
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectTeamCallerContext = {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  isDesignatedOwner: boolean;
  experience: "founder" | "project_team";
  role: ProjectTeamRoleKey;
  roleLabel: string;
  departmentId: string;
  positionTitle: string;
  financeLevel: FinanceAccessLevel;
  status: "active" | "suspended";
  permissions: ProjectTeamPermissionKey[];
  visibleSections: ProjectTeamSectionId[];
  appointedAt: string | null;
};

export type WorkspaceSessionContext = {
  uid: string;
  email: string;
  emailVerified?: boolean;
  displayName: string;
  experience: AccountExperienceCategory;
  primaryPath: "/project-team" | "/dashboard";
  canAccessProjectTeam: boolean;
  canAccessAdminPanel: boolean;
  canAccessCitizenPortal: boolean;
  projectTeamCaller: ProjectTeamCallerContext | null;
  adminCaller: AdminCallerContext | null;
};

export type BankLedgerEntryType =
  "incoming_payment" | "payment_fee" | "refund" | "withdrawal" | "expense" | "reversal";

export type BankLedgerEntry = {
  entryId: string;
  dedupeKey: string;
  entryType: BankLedgerEntryType;
  direction: "credit" | "debit";
  debitAccount: string;
  creditAccount: string;
  amountMinor: number;
  currency: SupportedCurrency;
  reference: string;
  relatedUserId?: string;
  relatedEmail?: string;
  departmentId?: string;
  description: string;
  actorUid: string;
  actorEmail: string;
  occurredAt: string;
};

export type BankWithdrawalStatus =
  "pending" | "awaiting_second_approval" | "approved" | "processing" | "completed" | "rejected";

export type BankWithdrawalRecord = {
  withdrawalId: string;
  amountMinor: number;
  currency: SupportedCurrency;
  destinationLabel: string;
  accountNote: string;
  reason: string;
  status: BankWithdrawalStatus;
  requiresDualApproval: boolean;
  requestedByUid: string;
  requestedByEmail: string;
  firstApprovedByUid?: string | null;
  firstApprovedByEmail?: string | null;
  firstApprovedAt?: string | null;
  secondApprovedByUid?: string | null;
  secondApprovedByEmail?: string | null;
  secondApprovedAt?: string | null;
  payoutReference?: string | null;
  decisionNote?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BankExpenseRecord = {
  expenseId: string;
  title: string;
  category: string;
  departmentId: string;
  vendorName: string;
  amountMinor: number;
  currency: SupportedCurrency;
  receiptUrl?: string | null;
  receiptFileName?: string | null;
  notes: string;
  status: "pending" | "approved" | "rejected";
  submittedByUid: string;
  submittedByEmail: string;
  reviewedByUid?: string | null;
  reviewedByEmail?: string | null;
  reviewedAt?: string | null;
  decisionNote?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type FreeCityBankSummary = {
  currency: SupportedCurrency;
  grossReceivedMinor: number;
  totalChargesMinor: number;
  totalRefundsMinor: number;
  totalWithdrawalsCompletedMinor: number;
  totalWithdrawalsPendingMinor: number;
  totalExpensesApprovedMinor: number;
  totalExpensesPendingMinor: number;
  totalOutflowMinor: number;
  recordedBalanceMinor: number;
  netRevenueMinor: number;
  pendingIncomingMinor: number;
  paystackConfigured: boolean;
  paystackReconciliation: {
    status: "synced" | "discrepancy_detected" | "not_configured" | "unreachable";
    settledTotalMinor: number | null;
    pendingSettlementMinor: number | null;
    paystackBalanceMinor: number | null;
    discrepancyMinor: number | null;
    checkedAt: string;
    note: string;
  };
};

export type RoadmapStatus = "pending" | "in_progress" | "completed" | "delayed";
export type RoadmapPriority = "low" | "medium" | "high" | "critical";

export type ProjectRoadmapPhaseRecord = {
  phaseId: string;
  order: number;
  title: string;
  summary: string;
  status: RoadmapStatus;
  targetWindow: string;
  progressPercent: number;
  updatedAt: string;
};

export type ProjectRoadmapComment = {
  commentId: string;
  authorUid: string;
  authorEmail: string;
  authorName: string;
  body: string;
  createdAt: string;
};

export type ProjectRoadmapTaskRecord = {
  taskId: string;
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
  comments: ProjectRoadmapComment[];
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
};

export type WebsitePageOverrideKey =
  | "login"
  | "registration"
  | "profile"
  | "rules"
  | "vip"
  | "applications"
  | "game"
  | "top_up"
  | "cash_top_up"
  | "events"
  | "settings"
  | "support";

export type WebsiteCustomizationConfig = {
  version: number;
  homepage: {
    heroEyebrow: string;
    heroHeadline: string;
    heroHighlight: string;
    heroSubheadline: string;
    heroDescription: string;
    announcementBannerEnabled: boolean;
    announcementBannerText: string;
    showStatsSection: boolean;
    showPillarsSection: boolean;
    showHighlightsSection: boolean;
    showAnnouncementsSection: boolean;
    showGetStartedSection: boolean;
    sectionOrder: Array<"stats" | "pillars" | "highlights" | "announcements" | "get_started">;
    announcements: Array<{
      id: string;
      tag: string;
      title: string;
      text: string;
      cta: string;
      to: string;
    }>;
  };
  branding: {
    siteTitle: string;
    organizationTagline: string;
    logoUrl: string;
    faviconUrl: string;
    accentPrimary: string;
    accentSecondary: string;
    accentGold: string;
    surfaceStyle: "obsidian" | "midnight" | "carbon";
    buttonRadiusStyle: "rounded" | "sharp" | "soft";
    headingFont: "Big Shoulders Display" | "Manrope";
    bodyFont: "Manrope" | "Google Sans";
  };
  pages: Record<
    WebsitePageOverrideKey,
    {
      headline: string;
      subtitle: string;
      notice: string;
      visible: boolean;
    }
  >;
  updatedByUid?: string;
  updatedByEmail?: string;
  updatedAt: string;
};

export type WebsiteCustomizationHistoryItem = {
  docId: string;
  version: number;
  publishedByEmail: string;
  publishedAt: string;
  summary: string;
  config: WebsiteCustomizationConfig;
};

export type ProductCatalogItemRecord = {
  productId: string;
  catalogType: "fc_topup" | "vip_subscription" | "custom";
  name: string;
  summary: string;
  badge: string;
  enabled: boolean;
  discountPercent: number;
  defaultPricesMinor: Record<SupportedCurrency, number>;
  overridePricesMinor: Partial<Record<SupportedCurrency, number>>;
  unitsSold: number;
  grossRevenueMinor: number;
  updatedByEmail?: string;
  updatedAt: string;
};

export type ProjectDocumentRecord = {
  docId: string;
  title: string;
  folder: string;
  category: "policy" | "proposal" | "financial_statement" | "operations_sop" | "meeting_notes";
  content: string;
  accessLevel: "all_project_team" | "department_heads" | "finance_only" | "founder_only";
  attachmentName?: string | null;
  attachmentUrl?: string | null;
  version: number;
  history: Array<{
    version: number;
    editedByEmail: string;
    editedAt: string;
    note: string;
  }>;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
};

export type WebsiteActivityCategory =
  | "auth"
  | "profile"
  | "discord"
  | "roles"
  | "payments"
  | "bank"
  | "support"
  | "moderation"
  | "customization"
  | "products"
  | "roadmap"
  | "documents"
  | "security";

export type WebsiteActivityLogRecord = {
  logId: string;
  category: WebsiteActivityCategory;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetUid?: string;
  targetLabel?: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  occurredAt: string;
};

export type WorkspaceSettingsRecord = {
  configId: "global";
  workspaceName: string;
  sidebarCompactDefault: boolean;
  dualApprovalThresholdMinor: number;
  auditRetentionDays: number;
  autoSendWelcomeEmail: boolean;
  autoSendAppointmentEmail: boolean;
  autoSendFinancialEmails: boolean;
  supportSlaHours: number;
  documentRetentionPolicy: string;
  updatedByEmail?: string;
  updatedAt: string;
};

export type EmailDeliveryRecord = {
  logId: string;
  dedupeKey: string;
  eventType: string;
  recipientEmail: string;
  subject: string;
  transport: string;
  status: "sent" | "failed" | "pending_config";
  error?: string;
  sentByUid: string;
  sentAt: string;
};

export function createDefaultWebsiteCustomizationConfig(): WebsiteCustomizationConfig {
  const nowIso = "2026-01-01T00:00:00.000Z";
  return {
    version: 1,
    homepage: {
      heroEyebrow: "Free City Organization",
      heroHeadline: "Welcome to",
      heroHighlight: "Free City",
      heroSubheadline: "Your city. Your story.",
      heroDescription:
        "An open-world roleplay gaming organization built for ambitious stories, structured factions, custom fleets, and a verified Discord-connected community.",
      announcementBannerEnabled: false,
      announcementBannerText: "",
      showStatsSection: true,
      showPillarsSection: true,
      showHighlightsSection: true,
      showAnnouncementsSection: true,
      showGetStartedSection: true,
      sectionOrder: ["stats", "pillars", "highlights", "announcements", "get_started"],
      announcements: [
        {
          id: "ann_rules",
          tag: "Rulebook Live",
          title: "30 Official Free City Server Rules Active",
          text: "Browse the structured directory covering roleplay ethics, combat standards, economy fairness, and staff conduct.",
          cta: "Read Rulebook",
          to: "/rules",
        },
        {
          id: "ann_vip",
          tag: "Member Portal",
          title: "VIP Titans & Official Store Online",
          text: "Bronze, Silver, Gold, and Private Jet VIP tiers alongside 8 official Free City Cash bundles.",
          cta: "Open Member Portal",
          to: "/login",
        },
        {
          id: "ann_badges",
          tag: "Identity Sync",
          title: "27 Citizen & Leadership Badges",
          text: "Link Discord inside your dashboard to sync roles, server verification, and progression awards.",
          cta: "Link Account",
          to: "/login",
        },
      ],
    },
    branding: {
      siteTitle: "Free City Organization",
      organizationTagline: "Your city. Your story.",
      logoUrl: "",
      faviconUrl: "/favicon.ico",
      accentPrimary: "#a855f7",
      accentSecondary: "#38bdf8",
      accentGold: "#eab308",
      surfaceStyle: "obsidian",
      buttonRadiusStyle: "rounded",
      headingFont: "Big Shoulders Display",
      bodyFont: "Manrope",
    },
    pages: {
      login: { headline: "Enter the Night City", subtitle: "", notice: "", visible: true },
      registration: { headline: "Create Citizen Account", subtitle: "", notice: "", visible: true },
      profile: { headline: "Citizen Profile", subtitle: "", notice: "", visible: true },
      rules: { headline: "Official Server Rules", subtitle: "", notice: "", visible: true },
      vip: { headline: "VIP Titans Membership", subtitle: "", notice: "", visible: true },
      applications: {
        headline: "Character Whitelist Applications",
        subtitle: "",
        notice: "",
        visible: true,
      },
      game: { headline: "Game Website & Installation", subtitle: "", notice: "", visible: true },
      top_up: { headline: "Game Top-up", subtitle: "", notice: "", visible: true },
      cash_top_up: { headline: "Cash Top-up", subtitle: "", notice: "", visible: true },
      events: { headline: "Community Events", subtitle: "", notice: "", visible: true },
      settings: { headline: "Account Settings", subtitle: "", notice: "", visible: true },
      support: { headline: "Member Support", subtitle: "", notice: "", visible: true },
    },
    updatedAt: nowIso,
  };
}

export function isValidProjectTeamPermission(key: string): key is ProjectTeamPermissionKey {
  return (ALL_PROJECT_TEAM_PERMISSIONS as readonly string[]).includes(key);
}

export function isValidProjectTeamRole(role: string): role is ProjectTeamRoleKey {
  return Object.prototype.hasOwnProperty.call(PROJECT_TEAM_ROLE_PRESETS, role);
}

export function isValidFinanceAccessLevel(level: string): level is FinanceAccessLevel {
  return Object.prototype.hasOwnProperty.call(FINANCE_LEVEL_PERMISSIONS, level);
}

export function resolveEffectiveProjectTeamPermissions(params: {
  role: ProjectTeamRoleKey;
  financeLevel?: FinanceAccessLevel;
  customAllowPermissions?: readonly string[];
  customDenyPermissions?: readonly string[];
  customRolePermissions?: readonly string[];
  isDesignatedOwner?: boolean;
}): ProjectTeamPermissionKey[] {
  if (params.isDesignatedOwner || params.role === "founder" || params.role === "owner") {
    return [...ALL_PROJECT_TEAM_PERMISSIONS];
  }

  const base =
    params.role === "custom" && params.customRolePermissions
      ? params.customRolePermissions.filter(isValidProjectTeamPermission)
      : [
          ...(PROJECT_TEAM_ROLE_PRESETS[params.role] ??
            PROJECT_TEAM_ROLE_PRESETS.project_team_member),
        ];

  const allowed = new Set<ProjectTeamPermissionKey>(base);

  if (params.financeLevel && isValidFinanceAccessLevel(params.financeLevel)) {
    for (const perm of FINANCE_LEVEL_PERMISSIONS[params.financeLevel]) {
      allowed.add(perm);
    }
  }

  for (const key of params.customAllowPermissions ?? []) {
    if (isValidProjectTeamPermission(key)) {
      allowed.add(key);
    }
  }

  for (const key of params.customDenyPermissions ?? []) {
    if (isValidProjectTeamPermission(key)) {
      allowed.delete(key);
    }
  }

  return ALL_PROJECT_TEAM_PERMISSIONS.filter((p) => allowed.has(p));
}

export function hasProjectTeamPermission(
  permissions: readonly string[],
  required: ProjectTeamPermissionKey,
): boolean {
  return permissions.includes(required);
}

export function hasAnyProjectTeamPermission(
  permissions: readonly string[],
  requiredAny: readonly ProjectTeamPermissionKey[],
): boolean {
  return requiredAny.some((p) => permissions.includes(p));
}

export function getVisibleProjectTeamSections(
  permissions: readonly string[],
): ProjectTeamSectionId[] {
  return PROJECT_TEAM_SECTIONS.filter((sec) =>
    hasAnyProjectTeamPermission(permissions, sec.requiredAny),
  ).map((sec) => sec.id);
}

/**
 * Pure role-precedence resolver enforcing complete separation of account experiences:
 * 1. Designated Founder/Owner -> "founder" (/project-team ONLY)
 * 2. Active Project Team Member -> "project_team" (/project-team ONLY; never Citizen Portal)
 * 3. Active Administrator / Website Moderator -> "administrator" (/dashboard + Administrator Panel link)
 * 4. Regular Citizen / VIP Member -> "member" (/dashboard ONLY; VIP & Verified Citizen grant zero staff power)
 */
export function resolveAccountExperiencePrecedence(params: {
  isDesignatedOwner: boolean;
  projectTeamStatus: "active" | "suspended" | "removed" | null;
  hasActiveAdminRole: boolean;
}): {
  experience: AccountExperienceCategory;
  primaryPath: "/project-team" | "/dashboard";
  canAccessProjectTeam: boolean;
  canAccessAdminPanel: boolean;
  canAccessCitizenPortal: boolean;
} {
  if (params.isDesignatedOwner) {
    return {
      experience: "founder",
      primaryPath: "/project-team",
      canAccessProjectTeam: true,
      canAccessAdminPanel: true,
      canAccessCitizenPortal: false,
    };
  }
  if (params.projectTeamStatus === "active") {
    return {
      experience: "project_team",
      primaryPath: "/project-team",
      canAccessProjectTeam: true,
      canAccessAdminPanel: false,
      canAccessCitizenPortal: false,
    };
  }
  if (params.hasActiveAdminRole) {
    return {
      experience: "administrator",
      primaryPath: "/dashboard",
      canAccessProjectTeam: false,
      canAccessAdminPanel: true,
      canAccessCitizenPortal: true,
    };
  }
  return {
    experience: "member",
    primaryPath: "/dashboard",
    canAccessProjectTeam: false,
    canAccessAdminPanel: false,
    canAccessCitizenPortal: true,
  };
}
