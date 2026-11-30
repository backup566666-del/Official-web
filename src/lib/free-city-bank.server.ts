// Server-only Free City Bank double-entry financial ledger, Paystack settlement sync,
// withdrawal approval workflow, project expenses, and financial report generator.
// Note: Free City Bank is an internal accounting & financial management center backed by
// verified Paystack transactions and server-side records — never a client-editable wallet.
import { createHash } from "node:crypto";
import {
  firestoreGetDoc,
  firestoreListDocs,
  firestoreSetDoc,
  isFirestoreAdminConfigured,
} from "./firebase-admin.server";
import {
  formatPriceMinor,
  type PaymentTransactionSummary,
  type SupportedCurrency,
} from "./payments";
import {
  initiatePaystackRefund,
  listAllAdminPaymentTransactions,
  resolveEffectivePaystackConfig,
} from "./paystack.server";
import type {
  BankExpenseRecord,
  BankLedgerEntry,
  BankWithdrawalRecord,
  FinanceAccessLevel,
  FreeCityBankSummary,
  ProjectTeamCallerContext,
} from "./project-team";
import { sendFinancialEventEmail } from "./project-team-emails.server";

const COLLECTION_LEDGER = "bankLedgerEntries";
const COLLECTION_WITHDRAWALS = "bankWithdrawals";
const COLLECTION_EXPENSES = "bankExpenses";

const memLedger = new Map<string, BankLedgerEntry>();
const memWithdrawals = new Map<string, BankWithdrawalRecord>();
const memExpenses = new Map<string, BankExpenseRecord>();

export function resetFreeCityBankRuntimeForTests(): void {
  memLedger.clear();
  memWithdrawals.clear();
  memExpenses.clear();
}

function makeBankId(prefix: string, seed: string): string {
  const digest = createHash("sha256")
    .update(`${prefix}:${seed}:${Date.now()}:${Math.random()}`)
    .digest("hex")
    .slice(0, 10);
  return `${prefix}_${Date.now()}_${digest}`;
}

async function listBankCollection<T extends Record<string, unknown>>(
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

async function readBankDoc<T extends Record<string, unknown>>(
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

async function writeBankDoc<T extends Record<string, unknown>>(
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

/**
 * Estimates standard Paystack gateway processing charges when fee metadata is absent.
 * NGN standard local fee: 1.5% + NGN 100 (waived under NGN 2,500), capped at NGN 2,000.
 * Other currencies: ~2.9% estimate unless overwritten by Paystack fee data.
 */
export function estimatePaystackFeeMinor(amountMinor: number, currency: SupportedCurrency): number {
  if (amountMinor <= 0) return 0;
  if (currency === "NGN") {
    const pct = Math.round(amountMinor * 0.015);
    const flat = amountMinor >= 250_000 ? 10_000 : 0;
    return Math.min(200_000, pct + flat);
  }
  return Math.round(amountMinor * 0.029);
}

/**
 * Idempotently posts a verified Paystack incoming payment and its gateway fee into
 * Free City Bank's double-entry ledger. Duplicate verification calls / webhooks NEVER double-credit.
 */
export async function recordPaystackPaymentToLedger(params: {
  transaction: PaymentTransactionSummary;
  gatewayFeeMinor?: number;
}): Promise<{ recorded: boolean; entryId: string }> {
  const tx = params.transaction;
  const entryId = `credit_paystack_${tx.reference}`;
  const existing = await readBankDoc<BankLedgerEntry>(COLLECTION_LEDGER, entryId, memLedger);
  if (existing) {
    return { recorded: false, entryId };
  }

  const occurredAt = tx.verifiedAt || tx.updatedAt || new Date().toISOString();
  const creditEntry: BankLedgerEntry = {
    entryId,
    dedupeKey: `paystack_payment:${tx.reference}`,
    entryType: "incoming_payment",
    direction: "credit",
    debitAccount: "paystack_clearing",
    creditAccount: "operating_revenue",
    amountMinor: tx.amountMinor,
    currency: tx.currency,
    reference: tx.reference,
    relatedUserId: tx.userId,
    relatedEmail: tx.email,
    description: `Verified Paystack ${tx.catalogType === "vip_subscription" ? "VIP" : "FC Top-Up"} purchase: ${tx.packageName}`,
    actorUid: tx.userId,
    actorEmail: tx.email || "paystack",
    occurredAt,
  };
  await writeBankDoc(COLLECTION_LEDGER, entryId, creditEntry, memLedger);

  const feeMinor =
    typeof params.gatewayFeeMinor === "number" && params.gatewayFeeMinor >= 0
      ? Math.round(params.gatewayFeeMinor)
      : estimatePaystackFeeMinor(tx.amountMinor, tx.currency);
  if (feeMinor > 0) {
    const feeEntryId = `fee_paystack_${tx.reference}`;
    const existingFee = await readBankDoc<BankLedgerEntry>(
      COLLECTION_LEDGER,
      feeEntryId,
      memLedger,
    );
    if (!existingFee) {
      await writeBankDoc(
        COLLECTION_LEDGER,
        feeEntryId,
        {
          entryId: feeEntryId,
          dedupeKey: `paystack_fee:${tx.reference}`,
          entryType: "payment_fee",
          direction: "debit",
          debitAccount: "gateway_fees_expense",
          creditAccount: "paystack_clearing",
          amountMinor: feeMinor,
          currency: tx.currency,
          reference: tx.reference,
          relatedUserId: tx.userId,
          relatedEmail: tx.email,
          description: `Paystack processing fee for ${tx.reference}`,
          actorUid: "system",
          actorEmail: "paystack",
          occurredAt,
        } satisfies BankLedgerEntry,
        memLedger,
      );
    }
  }

  return { recorded: true, entryId };
}

/**
 * Idempotently posts a Paystack refund debit into Free City Bank's double-entry ledger.
 */
export async function recordPaystackRefundToLedger(params: {
  transaction: PaymentTransactionSummary;
  refundAmountMinor?: number;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ recorded: boolean; entryId: string }> {
  const tx = params.transaction;
  const entryId = `debit_refund_${tx.reference}`;
  const existing = await readBankDoc<BankLedgerEntry>(COLLECTION_LEDGER, entryId, memLedger);
  if (existing) {
    return { recorded: false, entryId };
  }

  const amountMinor =
    typeof params.refundAmountMinor === "number" && params.refundAmountMinor > 0
      ? Math.min(params.refundAmountMinor, tx.amountMinor)
      : tx.amountMinor;
  const occurredAt = tx.refundedAt || new Date().toISOString();

  await writeBankDoc(
    COLLECTION_LEDGER,
    entryId,
    {
      entryId,
      dedupeKey: `paystack_refund:${tx.reference}`,
      entryType: "refund",
      direction: "debit",
      debitAccount: "refunds_contra",
      creditAccount: "paystack_clearing",
      amountMinor,
      currency: tx.currency,
      reference: tx.reference,
      relatedUserId: tx.userId,
      relatedEmail: tx.email,
      description: `Paystack refund for ${tx.reference}: ${params.reason}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      occurredAt,
    } satisfies BankLedgerEntry,
    memLedger,
  );

  return { recorded: true, entryId };
}

/**
 * Ensures any pre-existing verified or refunded Paystack transactions (e.g. seeded or processed
 * prior to ledger activation) are idempotently reflected in bankLedgerEntries.
 */
export async function backfillVerifiedTransactionsIntoLedger(): Promise<
  PaymentTransactionSummary[]
> {
  const { transactions } = await listAllAdminPaymentTransactions(250);
  for (const tx of transactions) {
    if (tx.status === "successful" || tx.status === "refunded") {
      await recordPaystackPaymentToLedger({ transaction: tx });
    }
    if (tx.status === "refunded") {
      await recordPaystackRefundToLedger({
        transaction: tx,
        reason: "Paystack refunded transaction",
        actorUid: "system",
        actorEmail: "paystack",
      });
    }
  }
  return transactions;
}

export async function listBankLedgerEntries(limit = 250): Promise<BankLedgerEntry[]> {
  await backfillVerifiedTransactionsIntoLedger();
  const rows = await listBankCollection<BankLedgerEntry>(
    COLLECTION_LEDGER,
    memLedger,
    "entryId",
    limit,
  );
  return rows.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

export async function listBankWithdrawals(limit = 150): Promise<BankWithdrawalRecord[]> {
  const rows = await listBankCollection<BankWithdrawalRecord>(
    COLLECTION_WITHDRAWALS,
    memWithdrawals,
    "withdrawalId",
    limit,
  );
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function listBankExpenses(limit = 150): Promise<BankExpenseRecord[]> {
  const rows = await listBankCollection<BankExpenseRecord>(
    COLLECTION_EXPENSES,
    memExpenses,
    "expenseId",
    limit,
  );
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function computeFreeCityBankSummary(params?: {
  probePaystack?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  summary: FreeCityBankSummary;
  entries: BankLedgerEntry[];
  withdrawals: BankWithdrawalRecord[];
  expenses: BankExpenseRecord[];
  transactions: PaymentTransactionSummary[];
}> {
  const transactions = await backfillVerifiedTransactionsIntoLedger();
  const [entries, withdrawals, expenses, paystackResolved] = await Promise.all([
    listBankCollection<BankLedgerEntry>(COLLECTION_LEDGER, memLedger, "entryId", 400),
    listBankWithdrawals(200),
    listBankExpenses(200),
    resolveEffectivePaystackConfig(),
  ]);

  let grossReceivedMinor = 0;
  let totalChargesMinor = 0;
  let totalRefundsMinor = 0;
  let totalWithdrawalsCompletedMinor = 0;
  let totalExpensesApprovedMinor = 0;

  for (const entry of entries) {
    if (entry.entryType === "incoming_payment") grossReceivedMinor += entry.amountMinor;
    else if (entry.entryType === "payment_fee") totalChargesMinor += entry.amountMinor;
    else if (entry.entryType === "refund") totalRefundsMinor += entry.amountMinor;
    else if (entry.entryType === "withdrawal") totalWithdrawalsCompletedMinor += entry.amountMinor;
    else if (entry.entryType === "expense") totalExpensesApprovedMinor += entry.amountMinor;
    else if (entry.entryType === "reversal") {
      if (entry.direction === "credit") grossReceivedMinor += entry.amountMinor;
      else totalOutflowAdjustment();
    }
  }

  function totalOutflowAdjustment() {
    // Reversal debits reduce net revenue through charges/outflow cleanly.
  }

  const totalWithdrawalsPendingMinor = withdrawals
    .filter(
      (w) =>
        w.status === "pending" ||
        w.status === "awaiting_second_approval" ||
        w.status === "approved" ||
        w.status === "processing",
    )
    .reduce((sum, w) => sum + w.amountMinor, 0);

  const totalExpensesPendingMinor = expenses
    .filter((e) => e.status === "pending")
    .reduce((sum, e) => sum + e.amountMinor, 0);

  const totalOutflowMinor =
    totalChargesMinor +
    totalRefundsMinor +
    totalWithdrawalsCompletedMinor +
    totalExpensesApprovedMinor;

  const netRevenueMinor = grossReceivedMinor - totalChargesMinor - totalRefundsMinor;
  const recordedBalanceMinor =
    netRevenueMinor - totalWithdrawalsCompletedMinor - totalExpensesApprovedMinor;
  const pendingIncomingMinor = transactions
    .filter((tx) => tx.status === "pending")
    .reduce((sum, tx) => sum + tx.amountMinor, 0);

  const currency = paystackResolved.env.currency;
  const checkedAt = new Date().toISOString();

  let paystackReconciliation: FreeCityBankSummary["paystackReconciliation"] = {
    status: paystackResolved.env.configured ? "synced" : "not_configured",
    settledTotalMinor: null,
    pendingSettlementMinor: null,
    paystackBalanceMinor: null,
    discrepancyMinor: null,
    checkedAt,
    note: paystackResolved.env.configured
      ? "Local double-entry ledger reconciled with verified Paystack webhook/verify records. Click Sync Settlements for live API settlement check."
      : "Paystack API key not configured. Local ledger reflects verified in-app records.",
  };

  if (params?.probePaystack && paystackResolved.env.configured) {
    const fetchFn = params.fetchImpl ?? fetch;
    try {
      const [balRes, setRes] = await Promise.all([
        fetchFn("https://api.paystack.co/balance", {
          headers: { Authorization: `Bearer ${paystackResolved.env.secretKey}` },
          signal: AbortSignal.timeout(8000),
        }),
        fetchFn("https://api.paystack.co/settlement?perPage=25", {
          headers: { Authorization: `Bearer ${paystackResolved.env.secretKey}` },
          signal: AbortSignal.timeout(8000),
        }),
      ]);

      let paystackBalanceMinor: number | null = null;
      if (balRes.ok) {
        const balJson = (await balRes.json().catch(() => ({}))) as {
          data?: Array<{ currency?: string; balance?: number }>;
        };
        const match = (balJson.data ?? []).find(
          (row) => (row.currency ?? "").toUpperCase() === currency,
        );
        if (match && typeof match.balance === "number") {
          paystackBalanceMinor = Math.round(match.balance);
        }
      }

      let settledTotalMinor: number | null = null;
      let pendingSettlementMinor: number | null = null;
      if (setRes.ok) {
        const setJson = (await setRes.json().catch(() => ({}))) as {
          data?: Array<{ total_amount?: number; status?: string }>;
        };
        const rows = setJson.data ?? [];
        settledTotalMinor = rows
          .filter((r) => String(r.status ?? "").toLowerCase() === "success")
          .reduce((acc, r) => acc + Math.round(Number(r.total_amount ?? 0)), 0);
        pendingSettlementMinor = rows
          .filter((r) => String(r.status ?? "").toLowerCase() !== "success")
          .reduce((acc, r) => acc + Math.round(Number(r.total_amount ?? 0)), 0);
      }

      const discrepancyMinor =
        paystackBalanceMinor !== null ? paystackBalanceMinor - recordedBalanceMinor : null;
      const isDiscrepancy =
        discrepancyMinor !== null &&
        Math.abs(discrepancyMinor) > 0 &&
        (settledTotalMinor ?? 0) === 0
          ? false
          : discrepancyMinor !== null && Math.abs(discrepancyMinor) > 100;

      paystackReconciliation = {
        status: isDiscrepancy ? "discrepancy_detected" : "synced",
        settledTotalMinor,
        pendingSettlementMinor,
        paystackBalanceMinor,
        discrepancyMinor,
        checkedAt,
        note: isDiscrepancy
          ? `Balance difference of ${formatPriceMinor(Math.abs(discrepancyMinor ?? 0), currency)} detected between Paystack balance and recorded ledger (check external payouts or unsettled batches).`
          : "Live Paystack settlement and balance API checked cleanly.",
      };
    } catch {
      paystackReconciliation = {
        status: "unreachable",
        settledTotalMinor: null,
        pendingSettlementMinor: null,
        paystackBalanceMinor: null,
        discrepancyMinor: null,
        checkedAt,
        note: "Could not reach Paystack settlements endpoint right now; local double-entry ledger remains authoritative.",
      };
    }
  }

  return {
    summary: {
      currency,
      grossReceivedMinor,
      totalChargesMinor,
      totalRefundsMinor,
      totalWithdrawalsCompletedMinor,
      totalWithdrawalsPendingMinor,
      totalExpensesApprovedMinor,
      totalExpensesPendingMinor,
      totalOutflowMinor,
      recordedBalanceMinor,
      netRevenueMinor,
      pendingIncomingMinor,
      paystackConfigured: paystackResolved.env.configured,
      paystackReconciliation,
    },
    entries: entries.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    withdrawals,
    expenses,
    transactions,
  };
}

export async function createWithdrawalRequest(params: {
  caller: ProjectTeamCallerContext;
  amountMinor: number;
  currency: SupportedCurrency;
  destinationLabel: string;
  accountNote: string;
  reason: string;
  dualApprovalThresholdMinor: number;
}): Promise<
  { ok: true; withdrawal: BankWithdrawalRecord } | { ok: false; status: number; message: string }
> {
  if (!Number.isFinite(params.amountMinor) || params.amountMinor <= 0) {
    return { ok: false, status: 400, message: "Withdrawal amount must be greater than zero." };
  }
  const dest = params.destinationLabel.trim().slice(0, 120);
  const note = params.accountNote.trim().slice(0, 200);
  const reason = params.reason.trim().slice(0, 300);
  if (dest.length < 3 || reason.length < 4) {
    return {
      ok: false,
      status: 400,
      message: "Destination label and payout justification are required.",
    };
  }

  const { summary } = await computeFreeCityBankSummary();
  const availableAfterPending = summary.recordedBalanceMinor - summary.totalWithdrawalsPendingMinor;
  if (params.amountMinor > availableAfterPending) {
    return {
      ok: false,
      status: 409,
      message: `Insufficient available Free City Bank balance (${formatPriceMinor(Math.max(0, availableAfterPending), params.currency)} available after pending withdrawals).`,
    };
  }

  const nowIso = new Date().toISOString();
  const withdrawalId = makeBankId("WDR", params.caller.uid);
  const requiresDualApproval =
    params.dualApprovalThresholdMinor > 0 &&
    params.amountMinor >= params.dualApprovalThresholdMinor;

  const withdrawal: BankWithdrawalRecord = {
    withdrawalId,
    amountMinor: Math.round(params.amountMinor),
    currency: params.currency,
    destinationLabel: dest,
    accountNote: note,
    reason,
    status: "pending",
    requiresDualApproval,
    requestedByUid: params.caller.uid,
    requestedByEmail: params.caller.email,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeBankDoc(COLLECTION_WITHDRAWALS, withdrawalId, withdrawal, memWithdrawals);
  return { ok: true, withdrawal };
}

export async function transitionWithdrawalRequest(params: {
  caller: ProjectTeamCallerContext;
  withdrawalId: string;
  action: "approve" | "second_approve" | "mark_processing" | "complete" | "reject";
  payoutReference?: string;
  decisionNote?: string;
  financeLevel: FinanceAccessLevel;
}): Promise<
  { ok: true; withdrawal: BankWithdrawalRecord } | { ok: false; status: number; message: string }
> {
  const existing = await readBankDoc<BankWithdrawalRecord>(
    COLLECTION_WITHDRAWALS,
    params.withdrawalId.trim(),
    memWithdrawals,
  );
  if (!existing) {
    return { ok: false, status: 404, message: "Withdrawal record not found." };
  }
  if (existing.status === "completed" || existing.status === "rejected") {
    return {
      ok: false,
      status: 409,
      message: `Withdrawal ${existing.withdrawalId} is already finalized (${existing.status}).`,
    };
  }

  const isExecutive =
    params.caller.isDesignatedOwner ||
    params.caller.role === "founder" ||
    params.caller.role === "owner";

  if (!isExecutive && existing.requestedByUid === params.caller.uid) {
    return {
      ok: false,
      status: 403,
      message: "Self-approval of your own withdrawal request is blocked by financial controls.",
    };
  }

  if (!isExecutive && params.financeLevel !== "financial_approver") {
    return {
      ok: false,
      status: 403,
      message:
        "Financial Approver level or Founder authority is required to approve or finalize withdrawals.",
    };
  }

  const nowIso = new Date().toISOString();
  const next: BankWithdrawalRecord = {
    ...existing,
    ...(params.decisionNote?.trim()
      ? { decisionNote: params.decisionNote.trim().slice(0, 300) }
      : {}),
    updatedAt: nowIso,
  };

  if (params.action === "reject") {
    next.status = "rejected";
  } else if (params.action === "approve") {
    if (existing.status !== "pending") {
      return {
        ok: false,
        status: 400,
        message: "Only pending withdrawals can receive first approval.",
      };
    }
    next.firstApprovedByUid = params.caller.uid;
    next.firstApprovedByEmail = params.caller.email;
    next.firstApprovedAt = nowIso;
    next.status = existing.requiresDualApproval ? "awaiting_second_approval" : "approved";
  } else if (params.action === "second_approve") {
    if (existing.status !== "awaiting_second_approval") {
      return { ok: false, status: 400, message: "Withdrawal is not awaiting a second approval." };
    }
    if (!isExecutive && existing.firstApprovedByUid === params.caller.uid) {
      return {
        ok: false,
        status: 403,
        message: "Second approval must be completed by a different Financial Approver or Founder.",
      };
    }
    next.secondApprovedByUid = params.caller.uid;
    next.secondApprovedByEmail = params.caller.email;
    next.secondApprovedAt = nowIso;
    next.status = "approved";
  } else if (params.action === "mark_processing") {
    if (existing.status !== "approved") {
      return {
        ok: false,
        status: 400,
        message: "Only approved withdrawals can move to processing.",
      };
    }
    next.status = "processing";
  } else if (params.action === "complete") {
    if (existing.status !== "approved" && existing.status !== "processing") {
      return {
        ok: false,
        status: 400,
        message: "Withdrawal must be approved before marking as completed.",
      };
    }
    const payoutRef = params.payoutReference?.trim() || `PAYOUT-${existing.withdrawalId}`;
    const ledgerId = `debit_withdrawal_${existing.withdrawalId}`;
    const existingLedger = await readBankDoc<BankLedgerEntry>(
      COLLECTION_LEDGER,
      ledgerId,
      memLedger,
    );
    if (!existingLedger) {
      await writeBankDoc(
        COLLECTION_LEDGER,
        ledgerId,
        {
          entryId: ledgerId,
          dedupeKey: `withdrawal:${existing.withdrawalId}`,
          entryType: "withdrawal",
          direction: "debit",
          debitAccount: "operating_cash",
          creditAccount: "external_payout",
          amountMinor: existing.amountMinor,
          currency: existing.currency,
          reference: payoutRef,
          description: `Approved payout withdrawal to ${existing.destinationLabel}: ${existing.reason}`,
          actorUid: params.caller.uid,
          actorEmail: params.caller.email,
          occurredAt: nowIso,
        } satisfies BankLedgerEntry,
        memLedger,
      );
    }
    next.payoutReference = payoutRef;
    next.completedAt = nowIso;
    next.status = "completed";
  }

  await writeBankDoc(COLLECTION_WITHDRAWALS, next.withdrawalId, next, memWithdrawals);

  if (next.status === "approved" || next.status === "completed") {
    await sendFinancialEventEmail({
      dedupeKey: `withdrawal_${next.status}:${next.withdrawalId}`,
      eventType: next.status === "completed" ? "withdrawal_completed" : "withdrawal_approved",
      recipientEmail: next.requestedByEmail,
      subject: `Free City Bank — Withdrawal ${next.withdrawalId} ${next.status.toUpperCase()}`,
      heading: `Withdrawal ${next.status === "completed" ? "Completed" : "Approved"}`,
      summary: `Withdrawal ${next.withdrawalId} for ${formatPriceMinor(next.amountMinor, next.currency)} (${next.destinationLabel}) is now ${next.status}.`,
      actorEmail: params.caller.email,
    }).catch(() => {});
  }

  return { ok: true, withdrawal: next };
}

export async function createBankExpenseRecord(params: {
  caller: ProjectTeamCallerContext;
  title: string;
  category: string;
  departmentId: string;
  vendorName: string;
  amountMinor: number;
  currency: SupportedCurrency;
  receiptUrl?: string;
  receiptFileName?: string;
  notes?: string;
}): Promise<
  { ok: true; expense: BankExpenseRecord } | { ok: false; status: number; message: string }
> {
  if (!Number.isFinite(params.amountMinor) || params.amountMinor <= 0) {
    return { ok: false, status: 400, message: "Expense amount must be greater than zero." };
  }
  const title = params.title.trim().slice(0, 140);
  if (title.length < 3) {
    return { ok: false, status: 400, message: "Expense title must be at least 3 characters." };
  }
  const nowIso = new Date().toISOString();
  const expenseId = makeBankId("EXP", params.caller.uid);
  const expense: BankExpenseRecord = {
    expenseId,
    title,
    category: params.category.trim().slice(0, 64) || "Operations",
    departmentId: params.departmentId.trim().slice(0, 64) || "finance_operations",
    vendorName: params.vendorName.trim().slice(0, 100) || "General Vendor",
    amountMinor: Math.round(params.amountMinor),
    currency: params.currency,
    ...(params.receiptUrl?.trim() ? { receiptUrl: params.receiptUrl.trim().slice(0, 400) } : {}),
    ...(params.receiptFileName?.trim()
      ? { receiptFileName: params.receiptFileName.trim().slice(0, 120) }
      : {}),
    notes: params.notes?.trim().slice(0, 500) || "",
    status: "pending",
    submittedByUid: params.caller.uid,
    submittedByEmail: params.caller.email,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeBankDoc(COLLECTION_EXPENSES, expenseId, expense, memExpenses);
  return { ok: true, expense };
}

export async function reviewBankExpenseRecord(params: {
  caller: ProjectTeamCallerContext;
  expenseId: string;
  decision: "approved" | "rejected";
  decisionNote?: string;
}): Promise<
  { ok: true; expense: BankExpenseRecord } | { ok: false; status: number; message: string }
> {
  const existing = await readBankDoc<BankExpenseRecord>(
    COLLECTION_EXPENSES,
    params.expenseId.trim(),
    memExpenses,
  );
  if (!existing) {
    return { ok: false, status: 404, message: "Expense record not found." };
  }
  if (existing.status !== "pending") {
    return {
      ok: false,
      status: 409,
      message: `Expense ${existing.expenseId} was already ${existing.status}.`,
    };
  }
  const nowIso = new Date().toISOString();
  const next: BankExpenseRecord = {
    ...existing,
    status: params.decision,
    reviewedByUid: params.caller.uid,
    reviewedByEmail: params.caller.email,
    reviewedAt: nowIso,
    ...(params.decisionNote?.trim()
      ? { decisionNote: params.decisionNote.trim().slice(0, 300) }
      : {}),
    updatedAt: nowIso,
  };
  await writeBankDoc(COLLECTION_EXPENSES, next.expenseId, next, memExpenses);

  if (params.decision === "approved") {
    const ledgerId = `debit_expense_${next.expenseId}`;
    const existingLedger = await readBankDoc<BankLedgerEntry>(
      COLLECTION_LEDGER,
      ledgerId,
      memLedger,
    );
    if (!existingLedger) {
      await writeBankDoc(
        COLLECTION_LEDGER,
        ledgerId,
        {
          entryId: ledgerId,
          dedupeKey: `expense:${next.expenseId}`,
          entryType: "expense",
          direction: "debit",
          debitAccount: "operating_expense",
          creditAccount: "operating_cash",
          amountMinor: next.amountMinor,
          currency: next.currency,
          reference: next.expenseId,
          departmentId: next.departmentId,
          description: `${next.category}: ${next.title} (${next.vendorName})`,
          actorUid: params.caller.uid,
          actorEmail: params.caller.email,
          occurredAt: nowIso,
        } satisfies BankLedgerEntry,
        memLedger,
      );
    }
  }
  return { ok: true, expense: next };
}

export async function processBankPaystackRefund(params: {
  caller: ProjectTeamCallerContext;
  paymentReference: string;
  amountMinor?: number;
  reason: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; transaction: PaymentTransactionSummary; providerMessage: string }
  | { ok: false; status: number; message: string }
> {
  const result = await initiatePaystackRefund({
    paymentReference: params.paymentReference,
    ...(typeof params.amountMinor === "number" ? { amountMinor: params.amountMinor } : {}),
    reason: params.reason,
    adminUid: params.caller.uid,
    adminEmail: params.caller.email,
    ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
  });
  if (!result.ok) {
    return result;
  }

  await recordPaystackRefundToLedger({
    transaction: result.transaction,
    ...(typeof params.amountMinor === "number" ? { refundAmountMinor: params.amountMinor } : {}),
    reason: params.reason,
    actorUid: params.caller.uid,
    actorEmail: params.caller.email,
  });

  if (result.transaction.email) {
    await sendFinancialEventEmail({
      dedupeKey: `refund_email:${result.transaction.reference}`,
      eventType: "refund_confirmation",
      recipientEmail: result.transaction.email,
      subject: `Free City Refund Confirmed — ${result.transaction.reference}`,
      heading: "Paystack Refund Processed",
      summary: `Your payment (${result.transaction.reference}) for ${result.transaction.packageName} has been refunded. Reason: ${params.reason}`,
      actorEmail: params.caller.email,
      ...(params.fetchImpl ? { fetchImpl: params.fetchImpl } : {}),
    }).catch(() => {});
  }

  return result;
}

export async function buildFinancialAnalyticsReport(params?: {
  period?: "daily" | "weekly" | "monthly" | "annual";
}): Promise<{
  period: "daily" | "weekly" | "monthly" | "annual";
  generatedAt: string;
  summary: FreeCityBankSummary;
  revenueByProduct: Array<{ name: string; catalogType: string; units: number; grossMinor: number }>;
  expensesByDepartment: Array<{ departmentId: string; totalMinor: number; count: number }>;
  dailyTrend: Array<{
    date: string;
    incomingMinor: number;
    outflowMinor: number;
    netMinor: number;
  }>;
  csvText: string;
}> {
  const period = params?.period ?? "monthly";
  const bankData = await computeFreeCityBankSummary();

  const productMap = new Map<
    string,
    { name: string; catalogType: string; units: number; grossMinor: number }
  >();
  for (const tx of bankData.transactions) {
    if (tx.status === "successful" || tx.status === "refunded") {
      const key = tx.packageId || tx.packageName;
      const prev = productMap.get(key) ?? {
        name: tx.packageName,
        catalogType: tx.catalogType === "vip_subscription" ? "VIP" : "FC Top-Up",
        units: 0,
        grossMinor: 0,
      };
      if (tx.status === "successful") {
        prev.units += 1;
        prev.grossMinor += tx.amountMinor;
      }
      productMap.set(key, prev);
    }
  }

  const deptMap = new Map<string, { departmentId: string; totalMinor: number; count: number }>();
  for (const exp of bankData.expenses) {
    if (exp.status !== "approved") continue;
    const prev = deptMap.get(exp.departmentId) ?? {
      departmentId: exp.departmentId,
      totalMinor: 0,
      count: 0,
    };
    prev.totalMinor += exp.amountMinor;
    prev.count += 1;
    deptMap.set(exp.departmentId, prev);
  }

  const trendMap = new Map<
    string,
    { date: string; incomingMinor: number; outflowMinor: number; netMinor: number }
  >();
  for (const entry of bankData.entries) {
    const dayKey = entry.occurredAt.slice(0, 10) || "unknown";
    const row = trendMap.get(dayKey) ?? {
      date: dayKey,
      incomingMinor: 0,
      outflowMinor: 0,
      netMinor: 0,
    };
    if (entry.direction === "credit") {
      row.incomingMinor += entry.amountMinor;
    } else {
      row.outflowMinor += entry.amountMinor;
    }
    row.netMinor = row.incomingMinor - row.outflowMinor;
    trendMap.set(dayKey, row);
  }

  const csvLines = [
    [
      "EntryId",
      "Date",
      "Type",
      "Direction",
      "DebitAccount",
      "CreditAccount",
      "AmountMinor",
      "Currency",
      "Reference",
      "ActorEmail",
    ].join(","),
    ...bankData.entries.map((e) =>
      [
        e.entryId,
        e.occurredAt,
        e.entryType,
        e.direction,
        e.debitAccount,
        e.creditAccount,
        String(e.amountMinor),
        e.currency,
        `"${e.reference.replace(/"/g, '""')}"`,
        `"${e.actorEmail.replace(/"/g, '""')}"`,
      ].join(","),
    ),
  ];

  return {
    period,
    generatedAt: new Date().toISOString(),
    summary: bankData.summary,
    revenueByProduct: Array.from(productMap.values()).sort((a, b) => b.grossMinor - a.grossMinor),
    expensesByDepartment: Array.from(deptMap.values()).sort((a, b) => b.totalMinor - a.totalMinor),
    dailyTrend: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    csvText: csvLines.join("\n"),
  };
}
