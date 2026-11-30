import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  Activity,
  BarChart3,
  Download,
  FileText,
  History,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { MemberAccountStatus } from "@/lib/admin";
import { formatPriceMinor } from "@/lib/payments";
import {
  hasProjectTeamPermission,
  type ProjectDocumentRecord,
  type ProjectTeamCallerContext,
} from "@/lib/project-team";
import {
  deleteProjectDocumentClient,
  downloadActivityLogsCsvClient,
  downloadFinancialReportCsvClient,
  fetchActivityLogsClient,
  fetchFinancialReportClient,
  fetchGlobalAccountDossierClient,
  fetchGlobalAccountsClient,
  fetchProjectDocumentsClient,
  fetchTeamHistoryClient,
  fetchWorkspaceSettingsClient,
  saveProjectDocumentClient,
  updateGlobalAccountClient,
  updateWorkspaceSettingsClient,
} from "@/lib/project-team-client";

export function GlobalAccountsSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.accounts.manage");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["pt-accounts", user.uid, search, filter],
    queryFn: () => fetchGlobalAccountsClient(user, { search, filter }),
  });

  const dossierQuery = useQuery({
    queryKey: ["pt-account-dossier", user.uid, selectedUid],
    queryFn: () => fetchGlobalAccountDossierClient(user, selectedUid!),
    enabled: Boolean(selectedUid),
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ uid, accountStatus }: { uid: string; accountStatus: MemberAccountStatus }) =>
      updateGlobalAccountClient(user, uid, {
        accountStatus,
        reason: `Updated from Global Account Records by ${caller.email}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["pt-account-dossier"] });
      toast.success("Account standing updated cleanly.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed."),
  });

  if (isLoading || !data) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Global Account Records Directory
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {data.counts.total} total accounts · {data.counts.projectTeam} Project Team ·{" "}
          {data.counts.adminsAndMods} Admins/Mods · {data.counts.verifiedCitizens} verified
          citizens.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search UID, email, username, Free City Player ID, Discord..."
            className="h-9 border-white/10 bg-[#0d0a17] pl-9 text-xs text-white"
          />
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="h-9 w-52 border-white/10 bg-[#0d0a17] text-xs text-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Accounts ({data.counts.total})</SelectItem>
            <SelectItem value="project_team">Project Team ({data.counts.projectTeam})</SelectItem>
            <SelectItem value="administrators">Administrators</SelectItem>
            <SelectItem value="moderators">Website Moderators</SelectItem>
            <SelectItem value="verified_citizens">Verified Citizens</SelectItem>
            <SelectItem value="regular">Regular Members</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="banned">Banned</SelectItem>
            <SelectItem value="recent">Recent Signups (30d)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-slate-400">
            <tr>
              <th className="py-2 pr-4">Account</th>
              <th className="py-2 pr-4">Free City ID / Discord</th>
              <th className="py-2 pr-4">Website Role</th>
              <th className="py-2 pr-4">VIP / Citizen</th>
              <th className="py-2 pr-4 text-right">Total Spent</th>
              <th className="py-2 text-right">Record</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {data.accounts.map((acc) => (
              <tr key={acc.uid}>
                <td className="py-2.5 pr-4">
                  <div className="font-semibold text-white">{acc.fullName || acc.username}</div>
                  <div className="text-slate-400">{acc.email}</div>
                </td>
                <td className="py-2.5 pr-4 font-mono text-slate-300">
                  {acc.freeCityPlayerId || "—"}
                </td>
                <td className="py-2.5 pr-4 text-violet-300">
                  {acc.projectTeamRole || acc.adminRole || "Regular Member"}
                </td>
                <td className="py-2.5 pr-4 text-slate-300">
                  {acc.vipTierName || "Standard"} · {acc.citizenStatus}
                </td>
                <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-white">
                  {formatPriceMinor(acc.totalSpentMinor, "NGN")}
                </td>
                <td className="py-2.5 text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => setSelectedUid(acc.uid)}
                  >
                    Dossier
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={Boolean(selectedUid)} onOpenChange={(o) => !o && setSelectedUid(null)}>
        <DialogContent className="max-w-2xl border-white/15 bg-[#0d0a17] text-slate-100">
          <DialogHeader>
            <DialogTitle className="text-white">Complete Account Dossier</DialogTitle>
          </DialogHeader>
          {dossierQuery.isLoading || !dossierQuery.data ? (
            <Skeleton className="h-48 bg-white/[0.04]" />
          ) : (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <div>
                  <span className="text-slate-400">UID:</span>{" "}
                  <span className="font-mono text-white">
                    {dossierQuery.data.dossier.summary.uid}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Email:</span>{" "}
                  <span className="text-white">{dossierQuery.data.dossier.summary.email}</span>
                </div>
                <div>
                  <span className="text-slate-400">Standing:</span>{" "}
                  <span className="text-amber-300 font-semibold">
                    {dossierQuery.data.dossier.summary.accountStatus}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Payments Count:</span>{" "}
                  <span className="font-mono text-white">
                    {dossierQuery.data.dossier.paymentHistory.transactions.length}
                  </span>
                </div>
              </div>
              {canManage && dossierQuery.data.dossier.summary.uid !== caller.uid && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() =>
                      updateStatusMutation.mutate({
                        uid: dossierQuery.data!.dossier.summary.uid,
                        accountStatus: "active",
                      })
                    }
                  >
                    Restore Active
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-8 text-xs"
                    onClick={() =>
                      updateStatusMutation.mutate({
                        uid: dossierQuery.data!.dossier.summary.uid,
                        accountStatus: "suspended",
                      })
                    }
                  >
                    Suspend Account
                  </Button>
                </div>
              )}
              <div>
                <div className="font-semibold text-white mb-2">Recent Activity Logs</div>
                {dossierQuery.data.activityLogs.length === 0 ? (
                  <p className="text-slate-400">No recent activity logged for this UID.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto divide-y divide-white/10">
                    {dossierQuery.data.activityLogs.map((l) => (
                      <div key={l.logId} className="py-1.5 flex justify-between gap-2">
                        <span>{l.summary}</span>
                        <span className="font-mono text-slate-400 shrink-0">
                          {new Date(l.occurredAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function TeamHistorySection({ user }: { user: User }) {
  const { data, isLoading } = useQuery({
    queryKey: ["pt-history", user.uid],
    queryFn: () => fetchTeamHistoryClient(user),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-amber-300" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Project Team History & Appointment Audit
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Complete immutable history of Project Team appointments, promotions, suspensions, and role
          transitions.
        </p>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Appointment & Role Event Timeline</h2>
        {data.historyLogs.length === 0 ? (
          <p className="text-xs text-slate-400">No role appointment history events logged yet.</p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {data.historyLogs.map((log) => (
              <div
                key={log.logId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div>
                  <div className="font-semibold text-white">{log.summary}</div>
                  <div className="text-slate-400">
                    Actor: {log.actorEmail} ({log.actorRole})
                  </div>
                </div>
                <span className="font-mono text-slate-400 tabular-nums">
                  {new Date(log.occurredAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function FinancialReportsSection({ user }: { user: User }) {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "annual">("monthly");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-reports", user.uid, period],
    queryFn: () => fetchFinancialReportClient(user, period),
  });

  const handleExportCsv = async () => {
    try {
      const csv = await downloadFinancialReportCsvClient(user, period);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `free-city-financial-report-${period}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Financial CSV report exported.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  if (isLoading || !data) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;

  const { report } = data;
  const cur = report.summary.currency;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-5 w-5 text-violet-400" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Financial Reports & Analytics
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Reconciled revenue vs outflows, top-performing catalog products, and downloadable ledger
            exports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select value={period} onValueChange={(v) => setPeriod(v as typeof period)}>
            <SelectTrigger className="h-9 w-36 border-white/10 bg-[#0d0a17] text-xs text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Daily</SelectItem>
              <SelectItem value="weekly">Weekly</SelectItem>
              <SelectItem value="monthly">Monthly</SelectItem>
              <SelectItem value="annual">Annual</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="border-white/15 bg-white/[0.04] text-xs text-white"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
        <h2 className="text-sm font-semibold text-white mb-4">
          Daily Cashflow Trend (Minor Units)
        </h2>
        {report.dailyTrend.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">
            No cashflow entries recorded yet for chart visualization.
          </p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={report.dailyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0d0a17",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: "8px",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Area type="monotone" dataKey="incomingMinor" stroke="#10b981" fill="#10b98133" />
                <Area type="monotone" dataKey="outflowMinor" stroke="#f43f5e" fill="#f43f5e33" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
          <h2 className="text-sm font-semibold text-white mb-3">Revenue by Product</h2>
          {report.revenueByProduct.length === 0 ? (
            <p className="text-xs text-slate-400">No verified sales yet.</p>
          ) : (
            <div className="divide-y divide-white/10 text-xs">
              {report.revenueByProduct.map((p) => (
                <div key={p.name} className="flex justify-between py-2">
                  <span className="text-white">
                    {p.name} ({p.units} units)
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    {formatPriceMinor(p.grossMinor, cur)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
          <h2 className="text-sm font-semibold text-white mb-3">Approved Expenses by Department</h2>
          {report.expensesByDepartment.length === 0 ? (
            <p className="text-xs text-slate-400">No approved expenses recorded.</p>
          ) : (
            <div className="divide-y divide-white/10 text-xs">
              {report.expensesByDepartment.map((d) => (
                <div key={d.departmentId} className="flex justify-between py-2">
                  <span className="text-white">
                    {d.departmentId} ({d.count} items)
                  </span>
                  <span className="font-mono text-rose-300 tabular-nums">
                    {formatPriceMinor(d.totalMinor, cur)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SecurityActivityLogsSection({ user }: { user: User }) {
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-logs", user.uid, category, search],
    queryFn: () => fetchActivityLogsClient(user, { category, search }),
  });

  const handleExportCsv = async () => {
    try {
      const csv = await downloadActivityLogsCsvClient(user, { category, search });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "free-city-activity-logs.csv";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Activity logs CSV exported.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-violet-400" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Security & Website Activity Logs
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Audited chronological trail across sign-ins, role updates, Paystack transactions, and
            customization publishes.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleExportCsv}
          className="border-white/15 bg-white/[0.04] text-xs text-white"
        >
          <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search actor, summary, action..."
          className="h-9 flex-1 min-w-[200px] border-white/10 bg-[#0d0a17] text-xs text-white"
        />
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="h-9 w-48 border-white/10 bg-[#0d0a17] text-xs text-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            <SelectItem value="auth">Authentication</SelectItem>
            <SelectItem value="roles">Roles & Appointments</SelectItem>
            <SelectItem value="payments">Payments & Bank</SelectItem>
            <SelectItem value="customization">Website Customization</SelectItem>
            <SelectItem value="roadmap">Project Roadmap</SelectItem>
            <SelectItem value="profile">Accounts & Profiles</SelectItem>
            <SelectItem value="security">Workspace Security</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 divide-y divide-white/10 text-xs">
        {data.logs.length === 0 ? (
          <p className="py-6 text-center text-slate-400">No matching activity log entries.</p>
        ) : (
          data.logs.map((l) => (
            <div key={l.logId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div>
                <div className="font-semibold text-white">{l.summary}</div>
                <div className="text-slate-400">
                  [{l.category}] {l.action} · {l.actorEmail} ({l.actorRole})
                </div>
              </div>
              <span className="font-mono text-slate-400 tabular-nums">
                {new Date(l.occurredAt).toLocaleString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function DocumentsResourcesSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.documents.manage");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-docs", user.uid],
    queryFn: () => fetchProjectDocumentsClient(user),
  });

  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("General Policies");
  const [category, setCategory] = useState<ProjectDocumentRecord["category"]>("policy");
  const [accessLevel, setAccessLevel] =
    useState<ProjectDocumentRecord["accessLevel"]>("all_project_team");
  const [content, setContent] = useState("");

  const saveDocMutation = useMutation({
    mutationFn: () =>
      saveProjectDocumentClient(user, { title, folder, category, accessLevel, content }),
    onSuccess: () => {
      setTitle("");
      setContent("");
      queryClient.invalidateQueries({ queryKey: ["pt-docs"] });
      toast.success("Internal project document saved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed saving document."),
  });

  const deleteMutation = useMutation({
    mutationFn: (docId: string) => deleteProjectDocumentClient(user, docId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-docs"] });
      toast.success("Document removed.");
    },
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <FileText className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Private Documents & Resources
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Access-scoped internal briefs, financial policies, and operational manuals.
        </p>
      </div>

      {canManage && (
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Create Internal Document</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document title..."
              className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
            />
            <Input
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="Folder..."
              className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
            />
            <Select
              value={accessLevel}
              onValueChange={(v) => setAccessLevel(v as ProjectDocumentRecord["accessLevel"])}
            >
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all_project_team">All Project Team</SelectItem>
                <SelectItem value="department_heads">Department Heads+</SelectItem>
                <SelectItem value="finance_only">Finance Dept Only</SelectItem>
                <SelectItem value="founder_only">Founder Only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write policy or internal operational specification..."
            className="min-h-[84px] border-white/10 bg-white/[0.04] text-xs text-white"
          />
          <Button
            type="button"
            onClick={() => saveDocMutation.mutate()}
            disabled={saveDocMutation.isPending}
            className="bg-violet-600 text-white hover:bg-violet-500"
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Save Document
          </Button>
        </div>
      )}

      <div className="space-y-3">
        {data.documents.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-6 text-center text-xs text-slate-400">
            No internal documents stored yet for your access level.
          </div>
        ) : (
          data.documents.map((doc) => (
            <div
              key={doc.docId}
              className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-white">
                    {doc.title} <span className="text-xs text-slate-400">v{doc.version}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    Folder: {doc.folder} · Access: {doc.accessLevel} · Author: {doc.createdByEmail}
                  </div>
                </div>
                {canManage && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-rose-400 hover:bg-rose-500/15"
                    onClick={() => deleteMutation.mutate(doc.docId)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-slate-300 whitespace-pre-wrap">{doc.content}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function WorkspaceSettingsSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.settings.manage");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-settings", user.uid],
    queryFn: () => fetchWorkspaceSettingsClient(user),
  });

  const [workspaceName, setWorkspaceName] = useState("");
  const [dualThreshold, setDualThreshold] = useState("5000000");
  const [retentionDays, setRetentionDays] = useState("365");
  const [supportSlaHours, setSupportSlaHours] = useState("24");
  const [autoWelcome, setAutoWelcome] = useState(true);
  const [autoAppoint, setAutoAppoint] = useState(true);
  const [autoFinancial, setAutoFinancial] = useState(true);

  useEffect(() => {
    if (data?.settings) {
      setWorkspaceName(data.settings.workspaceName);
      setDualThreshold(String(data.settings.dualApprovalThresholdMinor));
      setRetentionDays(String(data.settings.auditRetentionDays));
      setSupportSlaHours(String(data.settings.supportSlaHours));
      setAutoWelcome(data.settings.autoSendWelcomeEmail);
      setAutoAppoint(data.settings.autoSendAppointmentEmail);
      setAutoFinancial(data.settings.autoSendFinancialEmails);
    }
  }, [data?.settings]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWorkspaceSettingsClient(user, {
        workspaceName,
        dualApprovalThresholdMinor: Number(dualThreshold) || 5_000_000,
        auditRetentionDays: Number(retentionDays) || 365,
        supportSlaHours: Number(supportSlaHours) || 24,
        autoSendWelcomeEmail: autoWelcome,
        autoSendAppointmentEmail: autoAppoint,
        autoSendFinancialEmails: autoFinancial,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-settings"] });
      toast.success("Workspace governance policies updated.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Save failed."),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <Settings className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Workspace Governance Settings
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Operational thresholds, automated email triggers, and integration readiness status.
          Private secrets remain server-only.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Firebase Admin SDK", data.environmentHealth.firestoreAdminConfigured],
          ["Paystack Gateway", data.environmentHealth.paystackConfigured],
          ["Discord Bot Bridge", data.environmentHealth.discordBotConfigured],
          ["Email Transport", data.environmentHealth.emailTransportConfigured],
        ].map(([label, ready]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 text-xs"
          >
            <div className="text-slate-400">{label}</div>
            <div className={`mt-1 font-semibold ${ready ? "text-emerald-400" : "text-amber-300"}`}>
              {ready ? "Configured" : "Not Configured"}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4 max-w-2xl">
        <div>
          <Label className="text-xs text-slate-300">Workspace Title</Label>
          <Input
            value={workspaceName}
            onChange={(e) => setWorkspaceName(e.target.value)}
            disabled={!canManage}
            className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label className="text-xs text-slate-300">Dual-Approval Threshold (Minor)</Label>
            <Input
              type="number"
              value={dualThreshold}
              onChange={(e) => setDualThreshold(e.target.value)}
              disabled={!canManage}
              className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
          <div>
            <Label className="text-xs text-slate-300">Audit Retention (Days)</Label>
            <Input
              type="number"
              value={retentionDays}
              onChange={(e) => setRetentionDays(e.target.value)}
              disabled={!canManage}
              className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
          <div>
            <Label className="text-xs text-slate-300">Support SLA (Hours)</Label>
            <Input
              type="number"
              value={supportSlaHours}
              onChange={(e) => setSupportSlaHours(e.target.value)}
              disabled={!canManage}
              className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200">
              Auto-send "Welcome to Free City!" on registration
            </span>
            <Switch checked={autoWelcome} disabled={!canManage} onCheckedChange={setAutoWelcome} />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200">
              Auto-send Project Team & Admin appointment emails
            </span>
            <Switch checked={autoAppoint} disabled={!canManage} onCheckedChange={setAutoAppoint} />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200">Auto-send financial payout & refund alerts</span>
            <Switch
              checked={autoFinancial}
              disabled={!canManage}
              onCheckedChange={setAutoFinancial}
            />
          </div>
        </div>

        {canManage && (
          <Button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="bg-violet-600 text-white hover:bg-violet-500"
          >
            Save Workspace Governance Policies
          </Button>
        )}
      </div>
    </div>
  );
}
