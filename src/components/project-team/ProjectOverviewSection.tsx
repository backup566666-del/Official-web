import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Map,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPriceMinor } from "@/lib/payments";
import type { ProjectTeamSectionId } from "@/lib/project-team";
import { fetchProjectOverview } from "@/lib/project-team-client";

type Props = {
  user: User;
  onNavigateSection: (section: ProjectTeamSectionId) => void;
};

export function ProjectOverviewSection({ user, onNavigateSection }: Props) {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["pt-overview", user.uid],
    queryFn: () => fetchProjectOverview(user),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl bg-white/[0.04]" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl bg-white/[0.04]" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Failed to load Project Overview."}
      </div>
    );
  }

  const { kpis, bankSummary, infrastructure, roadmapPhases, recentActivity, recentTransactions } =
    data;

  const canBank = data.caller.visibleSections.includes("bank");
  const canRoadmap = data.caller.visibleSections.includes("roadmap");
  const canLogs = data.caller.visibleSections.includes("security_logs");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Free City Executive Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live project telemetry across accounts, Free City Bank, roadmap milestones, and platform
            operations.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isFetching}
          className="border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
          Refresh Overview
        </Button>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Net Free City Bank Balance</span>
            <Landmark className="h-4 w-4 text-amber-300" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {formatPriceMinor(bankSummary.recordedBalanceMinor, bankSummary.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Gross: {formatPriceMinor(bankSummary.grossReceivedMinor, bankSummary.currency)}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Registered Accounts</span>
            <Users className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {kpis.totalRegisteredUsers}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            {kpis.verifiedCitizens} verified citizens · {kpis.activeVipCount} active VIPs
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Team & Administration</span>
            <ShieldCheck className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {kpis.projectTeamCount}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Active Project Team · {kpis.adminsAndModsCount} Admins & Mods
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Delivery Queue & Roadmap</span>
            <Map className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {kpis.awaitingDeliveryOrders} pending
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            {kpis.openReportsAndAppeals} open reports/appeals · {kpis.roadmapCompletionPercent}%
            roadmap
          </div>
        </div>
      </div>

      {/* Infrastructure Health Strip */}
      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
        <h2 className="text-sm font-semibold text-white">Infrastructure & Connected Services</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="text-xs text-slate-400">Paystack Treasury Gateway</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-sm font-medium text-white">
                {infrastructure.paystackConfigured ? "Configured & Active" : "Not Connected"}
              </span>
              <span
                className={`text-xs font-medium ${
                  infrastructure.paystackConfigured ? "text-emerald-400" : "text-amber-300"
                }`}
              >
                {infrastructure.paystackConfigured ? "Operational" : "Setup Needed"}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="text-xs text-slate-400">Railway Discord Bot API</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-sm font-medium text-white">
                {infrastructure.botStatusLabel}
              </span>
              <span
                className={`text-xs font-medium ${
                  infrastructure.botStatusLabel === "Connected"
                    ? "text-emerald-400"
                    : "text-slate-400"
                }`}
              >
                {infrastructure.botApiConfigured ? "Configured" : "Not Connected"}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="text-xs text-slate-400">Game Server Live Bridge</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-sm font-medium text-white">
                {infrastructure.gameServerTelemetryLabel}
              </span>
              <span className="text-xs text-slate-400">Manual Ledger SLA</span>
            </div>
          </div>
        </div>
      </div>

      {/* Roadmap Phases + Recent Financial Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Project Roadmap Progress</h2>
            {canRoadmap && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onNavigateSection("roadmap")}
                className="h-7 text-xs text-violet-300 hover:text-white"
              >
                Open Board <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <div className="mt-4 space-y-3">
            {roadmapPhases.slice(0, 6).map((phase) => (
              <div key={phase.phaseId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200 truncate pr-3">{phase.title}</span>
                  <span className="font-mono text-slate-300 tabular-nums shrink-0">
                    {phase.progressPercent}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full ${
                      phase.status === "completed"
                        ? "bg-emerald-500"
                        : phase.status === "delayed"
                          ? "bg-amber-500"
                          : "bg-violet-500"
                    }`}
                    style={{ width: `${phase.progressPercent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Verified Transactions</h2>
            {canBank && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onNavigateSection("bank")}
                className="h-7 text-xs text-amber-300 hover:text-white"
              >
                Open Bank <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          {recentTransactions.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-white/10 p-6 text-center text-xs text-slate-400">
              No Paystack transactions recorded yet. Verified purchases will appear here
              automatically.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-white/10">
              {recentTransactions.slice(0, 6).map((tx) => (
                <div
                  key={tx.reference}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate font-medium text-white">{tx.packageName}</div>
                    <div className="truncate text-slate-400">
                      {tx.reference} · {tx.email || tx.playerIdentifier}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-semibold text-white tabular-nums">
                      {formatPriceMinor(tx.amountMinor, tx.currency)}
                    </div>
                    <div
                      className={
                        tx.status === "successful"
                          ? "text-emerald-400"
                          : tx.status === "refunded"
                            ? "text-amber-300"
                            : "text-slate-400"
                      }
                    >
                      {tx.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Website Activity Stream */}
      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-white">Recent Operational Activity</h2>
          </div>
          {canLogs && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onNavigateSection("security_logs")}
              className="h-7 text-xs text-violet-300 hover:text-white"
            >
              View Full Audit Logs <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        {recentActivity.length === 0 ? (
          <div className="mt-4 text-xs text-slate-400">
            No website activity logs recorded yet. Every sign-in, role appointment, payment, and
            customization publish is logged here.
          </div>
        ) : (
          <div className="mt-3 divide-y divide-white/10">
            {recentActivity.slice(0, 8).map((log) => (
              <div
                key={log.logId}
                className="flex items-start justify-between gap-4 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                    <span className="font-medium text-white">{log.summary}</span>
                  </div>
                  <div className="mt-0.5 pl-5 text-slate-400">
                    {log.actorEmail} ({log.actorRole}) · {log.category}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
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
