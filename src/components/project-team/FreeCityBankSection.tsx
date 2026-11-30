import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatPriceMinor, SUPPORTED_CURRENCIES, type SupportedCurrency } from "@/lib/payments";
import {
  DEFAULT_PROJECT_DEPARTMENTS,
  FINANCE_LEVEL_LABELS,
  hasProjectTeamPermission,
  type ProjectTeamCallerContext,
} from "@/lib/project-team";
import {
  createBankExpenseClient,
  createWithdrawalClient,
  fetchFreeCityBank,
  processBankRefundClient,
  reviewBankExpenseClient,
  syncFreeCityBank,
  transitionWithdrawalClient,
} from "@/lib/project-team-client";

type Props = {
  user: User;
  caller: ProjectTeamCallerContext;
};

export function FreeCityBankSection({ user, caller }: Props) {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState("overview");
  const [probePaystack, setProbePaystack] = useState(false);

  // Withdrawal form state
  const [wAmountMajor, setWAmountMajor] = useState("");
  const [wCurrency, setWCurrency] = useState<SupportedCurrency>("NGN");
  const [wDest, setWDest] = useState("");
  const [wNote, setWNote] = useState("");
  const [wReason, setWReason] = useState("");
  const [payoutRefInput, setPayoutRefInput] = useState("");

  // Expense form state
  const [eTitle, setETitle] = useState("");
  const [eCategory, setECategory] = useState("Infrastructure");
  const [eDept, setEDept] = useState(caller.departmentId || "finance_operations");
  const [eVendor, setEVendor] = useState("");
  const [eAmountMajor, setEAmountMajor] = useState("");
  const [eCurrency, setECurrency] = useState<SupportedCurrency>("NGN");
  const [eReceiptUrl, setEReceiptUrl] = useState("");
  const [eNotes, setENotes] = useState("");

  // Refund form state
  const [rReference, setRReference] = useState("");
  const [rAmountMajor, setRAmountMajor] = useState("");
  const [rReason, setRReason] = useState("");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["pt-bank", user.uid, probePaystack],
    queryFn: () => fetchFreeCityBank(user, probePaystack),
  });

  const canSync = hasProjectTeamPermission(caller.permissions, "pt.bank.paystack.sync");
  const canRequestWdr = hasProjectTeamPermission(caller.permissions, "pt.bank.withdrawals.request");
  const canApproveWdr = hasProjectTeamPermission(caller.permissions, "pt.bank.withdrawals.approve");
  const canRefund = hasProjectTeamPermission(caller.permissions, "pt.bank.refunds.process");
  const canCreateExp = hasProjectTeamPermission(caller.permissions, "pt.bank.expenses.create");
  const canApproveExp = hasProjectTeamPermission(caller.permissions, "pt.bank.expenses.approve");

  const syncMutation = useMutation({
    mutationFn: () => syncFreeCityBank(user),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success(`Synced ${res.syncedCount} Paystack transactions with Free City Bank ledger.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Sync failed."),
  });

  const createWithdrawalMutation = useMutation({
    mutationFn: () => {
      const major = Number(wAmountMajor);
      if (!Number.isFinite(major) || major <= 0) {
        throw new Error("Enter a valid positive withdrawal amount.");
      }
      return createWithdrawalClient(user, {
        amountMinor: Math.round(major * 100),
        currency: wCurrency,
        destinationLabel: wDest,
        accountNote: wNote,
        reason: wReason,
      });
    },
    onSuccess: () => {
      setWAmountMajor("");
      setWDest("");
      setWNote("");
      setWReason("");
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success("Withdrawal request submitted into Free City Bank workflow.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Withdrawal failed."),
  });

  const transitionWithdrawalMutation = useMutation({
    mutationFn: ({
      id,
      action,
      payoutReference,
    }: {
      id: string;
      action: "approve" | "second_approve" | "mark_processing" | "complete" | "reject";
      payoutReference?: string;
    }) =>
      transitionWithdrawalClient(user, id, {
        action,
        ...(payoutReference ? { payoutReference } : {}),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success(`Withdrawal ${res.withdrawal.withdrawalId} is now ${res.withdrawal.status}.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Transition failed."),
  });

  const createExpenseMutation = useMutation({
    mutationFn: () => {
      const major = Number(eAmountMajor);
      if (!Number.isFinite(major) || major <= 0) {
        throw new Error("Enter a valid positive expense amount.");
      }
      return createBankExpenseClient(user, {
        title: eTitle,
        category: eCategory,
        departmentId: eDept,
        vendorName: eVendor,
        amountMinor: Math.round(major * 100),
        currency: eCurrency,
        ...(eReceiptUrl.trim() ? { receiptUrl: eReceiptUrl.trim() } : {}),
        ...(eNotes.trim() ? { notes: eNotes.trim() } : {}),
      });
    },
    onSuccess: () => {
      setETitle("");
      setEVendor("");
      setEAmountMajor("");
      setEReceiptUrl("");
      setENotes("");
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success("Expense submitted for Financial Approver review.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Expense creation failed."),
  });

  const reviewExpenseMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      reviewBankExpenseClient(user, id, decision),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success(`Expense ${res.expense.expenseId} ${res.expense.status}.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Review failed."),
  });

  const refundMutation = useMutation({
    mutationFn: () => {
      const partialMajor = rAmountMajor.trim() ? Number(rAmountMajor) : undefined;
      return processBankRefundClient(user, {
        paymentReference: rReference.trim(),
        ...(partialMajor && Number.isFinite(partialMajor) && partialMajor > 0
          ? { amountMinor: Math.round(partialMajor * 100) }
          : {}),
        reason: rReason.trim(),
      });
    },
    onSuccess: (res) => {
      setRReference("");
      setRAmountMajor("");
      setRReason("");
      queryClient.invalidateQueries({ queryKey: ["pt-bank"] });
      toast.success(res.providerMessage || "Paystack refund processed and debited in ledger.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Refund failed."),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-xl bg-white/[0.04]" />
        <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Unable to load Free City Bank."}
      </div>
    );
  }

  const {
    summary,
    entries,
    withdrawals,
    expenses,
    transactions,
    financialAccessRoster,
    paystackLiveCheck,
  } = data;
  const cur = summary.currency;
  const incomingEntries = entries.filter((e) => e.direction === "credit");
  const outgoingEntries = entries.filter((e) => e.direction === "debit");
  const balancesByCurrency = new Map<
    SupportedCurrency,
    {
      grossMinor: number;
      chargesMinor: number;
      refundsMinor: number;
      withdrawalsMinor: number;
      expensesMinor: number;
      netMinor: number;
    }
  >();
  for (const entry of entries) {
    const row = balancesByCurrency.get(entry.currency) ?? {
      grossMinor: 0,
      chargesMinor: 0,
      refundsMinor: 0,
      withdrawalsMinor: 0,
      expensesMinor: 0,
      netMinor: 0,
    };
    if (entry.entryType === "incoming_payment") {
      row.grossMinor += entry.amountMinor;
      row.netMinor += entry.amountMinor;
    } else if (entry.entryType === "payment_fee") {
      row.chargesMinor += entry.amountMinor;
      row.netMinor -= entry.amountMinor;
    } else if (entry.entryType === "refund") {
      row.refundsMinor += entry.amountMinor;
      row.netMinor -= entry.amountMinor;
    } else if (entry.entryType === "withdrawal") {
      row.withdrawalsMinor += entry.amountMinor;
      row.netMinor -= entry.amountMinor;
    } else if (entry.entryType === "expense") {
      row.expensesMinor += entry.amountMinor;
      row.netMinor -= entry.amountMinor;
    } else if (entry.direction === "credit") {
      row.grossMinor += entry.amountMinor;
      row.netMinor += entry.amountMinor;
    } else {
      row.netMinor -= entry.amountMinor;
    }
    balancesByCurrency.set(entry.currency, row);
  }
  const currencyRows = Array.from(balancesByCurrency.entries());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Landmark className="h-6 w-6 text-amber-300" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Free City Bank & Financial Ledger
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Double-entry financial command linked to Paystack collections, refunds, approved
            payouts, and department expenses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setProbePaystack((v) => !v)}
            className="border-white/15 bg-white/[0.04] text-xs text-slate-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
          >
            <Wallet className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
            {probePaystack ? "Hide Live Paystack Probe" : "Probe Paystack Live Balance"}
          </Button>
          {canSync && (
            <Button
              type="button"
              size="sm"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
              className="bg-violet-600 text-xs text-white hover:bg-violet-500 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`mr-1.5 h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`}
              />
              Reconcile & Sync Ledger
            </Button>
          )}
        </div>
      </div>

      {/* Key Financial Balances */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-amber-400/30 bg-[#120e1e] p-4">
          <div className="text-xs text-amber-200/80">Net Available Recorded Balance</div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {formatPriceMinor(summary.recordedBalanceMinor, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Pending Payout Holds: {formatPriceMinor(summary.totalWithdrawalsPendingMinor, cur)}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="text-xs text-slate-400">Gross Verified Collections</div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
            {formatPriceMinor(summary.grossReceivedMinor, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Paystack Fees: {formatPriceMinor(summary.totalChargesMinor, cur)}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="text-xs text-slate-400">Refunds & Approved Expenses</div>
          <div className="mt-2 font-mono text-2xl font-bold text-rose-300 tabular-nums">
            {formatPriceMinor(summary.totalRefundsMinor + summary.totalExpensesApprovedMinor, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-400 tabular-nums">
            Refunds: {formatPriceMinor(summary.totalRefundsMinor, cur)} · Exp:{" "}
            {formatPriceMinor(summary.totalExpensesApprovedMinor, cur)}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4">
          <div className="text-xs text-slate-400">Completed Payout Withdrawals</div>
          <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {formatPriceMinor(summary.totalWithdrawalsCompletedMinor, cur)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Ledger Integrity:{" "}
            {summary.paystackReconciliation.discrepancyMinor === 0 ||
            summary.paystackReconciliation.discrepancyMinor === null
              ? "Balanced (0 delta)"
              : `Delta ${summary.paystackReconciliation.discrepancyMinor}`}
          </div>
        </div>
      </div>

      <Tabs value={subTab} onValueChange={setSubTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-[#0d0a17] border border-white/10 p-1">
          <TabsTrigger value="overview" className="text-xs">
            Bank Overview
          </TabsTrigger>
          <TabsTrigger value="incoming" className="text-xs">
            Incoming Money
          </TabsTrigger>
          <TabsTrigger value="outgoing" className="text-xs">
            Outgoing Money
          </TabsTrigger>
          <TabsTrigger value="paystack" className="text-xs">
            Paystack Monitor
          </TabsTrigger>
          <TabsTrigger value="withdrawals" className="text-xs">
            Withdrawals
          </TabsTrigger>
          <TabsTrigger value="refunds" className="text-xs">
            Refunds
          </TabsTrigger>
          <TabsTrigger value="expenses" className="text-xs">
            Expenses
          </TabsTrigger>
          <TabsTrigger value="access" className="text-xs">
            Financial Access
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
            <h2 className="text-sm font-semibold text-white">
              Currency Breakdown & Double-Entry Verification
            </h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Currency</th>
                    <th className="py-2 pr-4 text-right">Gross Inflow</th>
                    <th className="py-2 pr-4 text-right">Gateway Charges</th>
                    <th className="py-2 pr-4 text-right">Refunds</th>
                    <th className="py-2 pr-4 text-right">Withdrawals & Expenses</th>
                    <th className="py-2 text-right">Net Ledger Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {currencyRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        No financial ledger entries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    currencyRows.map(([c, row]) => (
                      <tr key={c}>
                        <td className="py-2.5 pr-4 font-semibold text-white">{c}</td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-emerald-300">
                          {formatPriceMinor(row.grossMinor, c)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                          {formatPriceMinor(row.chargesMinor, c)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-amber-300">
                          {formatPriceMinor(row.refundsMinor, c)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-rose-300">
                          {formatPriceMinor(row.withdrawalsMinor + row.expensesMinor, c)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-white">
                          {formatPriceMinor(row.netMinor, c)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        <TabsContent
          value="incoming"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5"
        >
          <div className="flex items-center gap-2">
            <ArrowDownLeft className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Incoming Credit Ledger Entries</h2>
          </div>
          {incomingEntries.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">No incoming payment credits recorded yet.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Reference</th>
                    <th className="py-2 pr-4">Description</th>
                    <th className="py-2 pr-4">Account Flow</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {incomingEntries.slice(0, 80).map((entry) => (
                    <tr key={entry.entryId}>
                      <td className="py-2.5 pr-4 font-mono text-white">{entry.reference}</td>
                      <td className="py-2.5 pr-4 text-slate-200">{entry.description}</td>
                      <td className="py-2.5 pr-4 text-slate-400">
                        {entry.creditAccount} → {entry.debitAccount}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-slate-400 tabular-nums">
                        {new Date(entry.occurredAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-300 tabular-nums">
                        +{formatPriceMinor(entry.amountMinor, entry.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent
          value="outgoing"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5"
        >
          <div className="flex items-center gap-2">
            <ArrowUpRight className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-semibold text-white">Outgoing Debit Ledger Entries</h2>
          </div>
          {outgoingEntries.length === 0 ? (
            <p className="mt-4 text-xs text-slate-400">
              No Paystack fees, refunds, approved expenses, or completed withdrawals debited yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Reference</th>
                    <th className="py-2 pr-4">Description</th>
                    <th className="py-2 pr-4">Actor</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {outgoingEntries.slice(0, 80).map((entry) => (
                    <tr key={entry.entryId}>
                      <td className="py-2.5 pr-4 uppercase text-amber-300">{entry.entryType}</td>
                      <td className="py-2.5 pr-4 font-mono text-white">{entry.reference}</td>
                      <td className="py-2.5 pr-4 text-slate-200">{entry.description}</td>
                      <td className="py-2.5 pr-4 text-slate-400">{entry.actorEmail}</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-rose-300 tabular-nums">
                        -{formatPriceMinor(entry.amountMinor, entry.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="paystack" className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5">
            <h2 className="text-sm font-semibold text-white">
              Paystack Integration & Settlement Monitor
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Status: {summary.paystackConfigured ? "Configured & Active" : "Not Configured"} ·
              Reconciliation: {summary.paystackReconciliation.status} · Verified Transactions
              Tracked: {transactions.length}
            </p>
            {paystackLiveCheck && (
              <div className="mt-4 rounded-lg border border-sky-500/30 bg-sky-950/20 p-4 text-xs">
                <div className="font-semibold text-sky-200">{paystackLiveCheck.message}</div>
                {paystackLiveCheck.balances && paystackLiveCheck.balances.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-3">
                    {paystackLiveCheck.balances.map((b) => (
                      <span key={b.currency} className="font-mono text-white tabular-nums">
                        {b.currency}:{" "}
                        {formatPriceMinor(b.balanceMinor, b.currency as SupportedCurrency)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-4">Ref</th>
                    <th className="py-2 pr-4">Customer</th>
                    <th className="py-2 pr-4">Package</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {transactions.slice(0, 30).map((tx) => (
                    <tr key={tx.reference}>
                      <td className="py-2.5 pr-4 font-mono text-white">{tx.reference}</td>
                      <td className="py-2.5 pr-4 text-slate-300">
                        {tx.email || tx.playerIdentifier}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-200">{tx.packageName}</td>
                      <td className="py-2.5 pr-4 text-amber-300">{tx.status}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-white">
                        {formatPriceMinor(tx.amountMinor, tx.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="withdrawals" className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Request Treasury Withdrawal</h2>
            {!canRequestWdr ? (
              <p className="text-xs text-slate-400">
                Your financial access level is read-only for withdrawal initiation.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-slate-300">Amount (Major)</Label>
                    <Input
                      type="number"
                      min="1"
                      value={wAmountMajor}
                      onChange={(e) => setWAmountMajor(e.target.value)}
                      placeholder="10000"
                      className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-300">Currency</Label>
                    <Select
                      value={wCurrency}
                      onValueChange={(v) => setWCurrency(v as SupportedCurrency)}
                    >
                      <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-slate-300">
                    Destination Bank / Treasury Label
                  </Label>
                  <Input
                    value={wDest}
                    onChange={(e) => setWDest(e.target.value)}
                    placeholder="Free City Operating Account"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Account / Routing Note</Label>
                  <Input
                    value={wNote}
                    onChange={(e) => setWNote(e.target.value)}
                    placeholder="Account ref / settlement batch"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Justification</Label>
                  <Textarea
                    value={wReason}
                    onChange={(e) => setWReason(e.target.value)}
                    placeholder="Explain operational payout purpose..."
                    className="mt-1 min-h-[72px] border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <Button
                  type="button"
                  onClick={() => createWithdrawalMutation.mutate()}
                  disabled={createWithdrawalMutation.isPending}
                  className="w-full bg-violet-600 text-white hover:bg-violet-500"
                >
                  Submit Withdrawal Request
                </Button>
              </div>
            )}
          </div>

          <div className="lg:col-span-3 rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Withdrawal Approval Queue</h2>
              <Input
                value={payoutRefInput}
                onChange={(e) => setPayoutRefInput(e.target.value)}
                placeholder="Optional payout bank ref..."
                className="h-8 w-52 border-white/10 bg-white/[0.04] text-xs text-white"
              />
            </div>
            {withdrawals.length === 0 ? (
              <p className="text-xs text-slate-400">No withdrawal requests submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {withdrawals.map((w) => (
                  <div
                    key={w.withdrawalId}
                    className="rounded-lg border border-white/10 bg-white/[0.02] p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-white">{w.withdrawalId}</span>
                        <span className="ml-2 text-slate-400">by {w.requestedByEmail}</span>
                      </div>
                      <span className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                        {formatPriceMinor(w.amountMinor, w.currency)}
                      </span>
                    </div>
                    <div className="text-slate-300">
                      {w.destinationLabel} · {w.reason}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-slate-400">
                        Status: <strong className="text-white">{w.status}</strong>
                        {w.requiresDualApproval ? " (Dual approval required)" : ""}
                      </span>
                      {canApproveWdr && w.status !== "completed" && w.status !== "rejected" && (
                        <div className="flex flex-wrap gap-1.5">
                          {w.status === "pending" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() =>
                                transitionWithdrawalMutation.mutate({
                                  id: w.withdrawalId,
                                  action: "approve",
                                })
                              }
                            >
                              Approve
                            </Button>
                          )}
                          {w.status === "awaiting_second_approval" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() =>
                                transitionWithdrawalMutation.mutate({
                                  id: w.withdrawalId,
                                  action: "second_approve",
                                })
                              }
                            >
                              2nd Approval
                            </Button>
                          )}
                          {(w.status === "approved" || w.status === "processing") && (
                            <Button
                              size="sm"
                              className="h-7 bg-emerald-600 text-[11px] text-white hover:bg-emerald-500"
                              onClick={() =>
                                transitionWithdrawalMutation.mutate({
                                  id: w.withdrawalId,
                                  action: "complete",
                                  ...(payoutRefInput.trim()
                                    ? { payoutReference: payoutRefInput.trim() }
                                    : {}),
                                })
                              }
                            >
                              Mark Paid & Debit Ledger
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 text-[11px]"
                            onClick={() =>
                              transitionWithdrawalMutation.mutate({
                                id: w.withdrawalId,
                                action: "reject",
                              })
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent
          value="refunds"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-amber-300" />
            <h2 className="text-sm font-semibold text-white">Process Paystack Refund</h2>
          </div>
          {!canRefund ? (
            <p className="text-xs text-slate-400">
              You do not have refund execution permission (`pt.bank.refunds.process`).
            </p>
          ) : (
            <div className="grid gap-4 max-w-xl">
              <div>
                <Label className="text-xs text-slate-300">
                  Verified Paystack Transaction Reference
                </Label>
                <Input
                  value={rReference}
                  onChange={(e) => setRReference(e.target.value)}
                  placeholder="FC-TXN-..."
                  className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white font-mono"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-300">Partial Amount (Major) — Optional</Label>
                <Input
                  type="number"
                  value={rAmountMajor}
                  onChange={(e) => setRAmountMajor(e.target.value)}
                  placeholder="Leave blank for full refund"
                  className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-300">Refund Reason</Label>
                <Textarea
                  value={rReason}
                  onChange={(e) => setRReason(e.target.value)}
                  placeholder="Customer support resolution / verified billing adjustment..."
                  className="mt-1 border-white/10 bg-white/[0.04] text-sm text-white"
                />
              </div>
              <Button
                type="button"
                onClick={() => refundMutation.mutate()}
                disabled={refundMutation.isPending}
                className="w-fit bg-amber-600 text-white hover:bg-amber-500"
              >
                Execute Paystack Refund & Debit Ledger
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="expenses" className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-violet-400" />
              <h2 className="text-sm font-semibold text-white">Log Project Expense</h2>
            </div>
            {!canCreateExp ? (
              <p className="text-xs text-slate-400">Expense creation permission not assigned.</p>
            ) : (
              <>
                <div>
                  <Label className="text-xs text-slate-300">Expense Title</Label>
                  <Input
                    value={eTitle}
                    onChange={(e) => setETitle(e.target.value)}
                    placeholder="Railway Hosting & Bot Compute"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-slate-300">Category</Label>
                    <Input
                      value={eCategory}
                      onChange={(e) => setECategory(e.target.value)}
                      className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-300">Department</Label>
                    <Select value={eDept} onValueChange={setEDept}>
                      <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEFAULT_PROJECT_DEPARTMENTS.map((d) => (
                          <SelectItem key={d.departmentId} value={d.departmentId}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-slate-300">Amount (Major)</Label>
                    <Input
                      type="number"
                      min="1"
                      value={eAmountMajor}
                      onChange={(e) => setEAmountMajor(e.target.value)}
                      placeholder="5000"
                      className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-300">Currency</Label>
                    <Select
                      value={eCurrency}
                      onValueChange={(v) => setECurrency(v as SupportedCurrency)}
                    >
                      <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Vendor Name</Label>
                  <Input
                    value={eVendor}
                    onChange={(e) => setEVendor(e.target.value)}
                    placeholder="Railway Corp / Cloudflare"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Receipt Reference URL (Optional)</Label>
                  <Input
                    value={eReceiptUrl}
                    onChange={(e) => setEReceiptUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <Button
                  type="button"
                  onClick={() => createExpenseMutation.mutate()}
                  disabled={createExpenseMutation.isPending}
                  className="w-full bg-violet-600 text-white hover:bg-violet-500"
                >
                  Submit Expense Record
                </Button>
              </>
            )}
          </div>

          <div className="lg:col-span-3 rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Expense Register</h2>
            {expenses.length === 0 ? (
              <p className="text-xs text-slate-400">No expense records logged yet.</p>
            ) : (
              <div className="space-y-2.5">
                {expenses.map((exp) => (
                  <div
                    key={exp.expenseId}
                    className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-white">{exp.title}</span>
                      <span className="font-mono font-bold text-rose-300 tabular-nums">
                        {formatPriceMinor(exp.amountMinor, exp.currency)}
                      </span>
                    </div>
                    <div className="text-slate-400">
                      {exp.vendorName} · {exp.category} · Dept: {exp.departmentId} · Submitted by{" "}
                      {exp.submittedByEmail}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-slate-300">
                        Status: <strong>{exp.status}</strong>
                      </span>
                      {canApproveExp && exp.status === "pending" && (
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            className="h-7 bg-emerald-600 text-[11px] text-white hover:bg-emerald-500"
                            onClick={() =>
                              reviewExpenseMutation.mutate({
                                id: exp.expenseId,
                                decision: "approved",
                              })
                            }
                          >
                            Approve & Debit
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 text-[11px]"
                            onClick={() =>
                              reviewExpenseMutation.mutate({
                                id: exp.expenseId,
                                decision: "rejected",
                              })
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent
          value="access"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-300" />
            <h2 className="text-sm font-semibold text-white">
              Free City Bank Financial Access Levels
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Team Member</th>
                  <th className="py-2 pr-4">Role</th>
                  <th className="py-2 pr-4">Department</th>
                  <th className="py-2 pr-4">Financial Authority Level</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {financialAccessRoster.map((m) => (
                  <tr key={m.uid}>
                    <td className="py-2.5 pr-4 text-white font-medium">
                      {m.displayName}{" "}
                      <span className="text-slate-400 font-normal">({m.email})</span>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-300">{m.roleLabel}</td>
                    <td className="py-2.5 pr-4 text-slate-400">{m.departmentId}</td>
                    <td className="py-2.5 pr-4">
                      <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {FINANCE_LEVEL_LABELS[m.financeLevel]}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-300">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
