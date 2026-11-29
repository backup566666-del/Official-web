// Client- and server-safe domain types & deterministic formatters for Free City's
// Discord-linked permanent Player ID, sequential transaction references, 3-channel receipts,
// 24-hour delivery queue, and immutable admin audit logs.

import type { SupportedCurrency } from "./payments";

export type OrderDeliveryStatus =
  | "Awaiting Payment"
  | "Payment Successful"
  | "Awaiting Delivery"
  | "Processing"
  | "Delivered"
  | "Failed"
  | "Refunded";

export type EmailDeliveryStatus = "pending" | "sent" | "pending_config" | "failed";

export type DiscordDmDeliveryStatus =
  "pending" | "sent" | "dm_disabled" | "not_linked" | "not_configured" | "failed";

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
export const DELIVERY_SLA_NOTICE = "Your purchase will be delivered in-game within 24 hours.";

/**
 * Generates the permanent, immutable Free City Player ID from a real Discord User ID.
 * Format: FC-{DISCORD_USER_ID} (e.g., FC-123456789012345678).
 */
export function formatFreeCityPlayerId(discordUserId?: string | null): string | null {
  const cleaned = (discordUserId ?? "").trim();
  if (!/^\d{5,30}$/.test(cleaned)) return null;
  return `FC-${cleaned}`;
}

export function isValidFreeCityPlayerId(value?: string | null): boolean {
  if (!value) return false;
  return /^FC-\d{5,30}$/.test(value.trim());
}

/**
 * Formats a sequential purchase reference: FC-TXN-000001, FC-TXN-000002, etc.
 */
export function formatSequentialTxnRef(sequenceNumber: number): string {
  const safeSeq = Math.max(1, Math.floor(sequenceNumber));
  return `FC-TXN-${String(safeSeq).padStart(6, "0")}`;
}

export type PlayerIdentityRecord = {
  userId: string;
  discordUserId: string;
  freeCityPlayerId: string;
  discordUsername?: string;
  locked: true;
  createdAt: string;
  updatedAt: string;
};

export type PaymentReceiptRecord = {
  receiptId: string;
  paymentReference: string;
  orderId: string;
  userId: string;
  memberEmail: string;
  discordUserId?: string;
  discordUsername?: string;
  freeCityPlayerId?: string;
  inGameAccountId: string;
  itemPurchased: string;
  packageId: string;
  catalogType: "fc_topup" | "vip_subscription";
  fcAmount: number;
  amountMinor: number;
  currency: SupportedCurrency;
  formattedAmount: string;
  paymentMethod: string;
  paymentMethodLabel: string;
  providerChannel?: string;
  paymentStatus: "PENDING" | "SUCCESSFUL" | "FAILED" | "REFUNDED";
  deliveryStatus: OrderDeliveryStatus;
  deliveryNotice: string;
  issuedAt: string;
  verifiedAt?: string;
  deliveryDeadline?: string;
  deliveredAt?: string;
  deliveryEvidence?: string;
  emailStatus: EmailDeliveryStatus;
  emailSentAt?: string;
  emailError?: string;
  discordDmStatus: DiscordDmDeliveryStatus;
  discordDmSentAt?: string;
  discordDmError?: string;
  deliveryConfirmationDmStatus?: DiscordDmDeliveryStatus;
  deliveryConfirmationDmSentAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type DeliveryOrderRecord = {
  orderId: string;
  paymentReference: string;
  receiptId?: string;
  userId: string;
  memberEmail: string;
  discordUserId?: string;
  discordUsername?: string;
  freeCityPlayerId?: string;
  inGameAccountId: string;
  packageId: string;
  purchasedItems: string;
  catalogType: "fc_topup" | "vip_subscription";
  fcAmount: number;
  amountMinor: number;
  currency: SupportedCurrency;
  paymentStatus: "pending" | "successful" | "failed" | "refunded";
  deliveryStatus: OrderDeliveryStatus;
  verifiedAt?: string;
  deliveryDeadline?: string;
  assignedAdminUid?: string;
  assignedAdminEmail?: string;
  assignedAt?: string;
  deliveredAt?: string;
  deliveredByUid?: string;
  deliveredByEmail?: string;
  deliveryEvidence?: string;
  adminNotes?: string;
  refundedAt?: string;
  refundReason?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type TopUpAuditAction =
  | "payment_initiated"
  | "payment_verified"
  | "payment_failed"
  | "receipt_email_sent"
  | "receipt_email_failed"
  | "receipt_dm_sent"
  | "receipt_dm_failed"
  | "order_assigned"
  | "order_processing"
  | "order_delivered"
  | "order_failed"
  | "order_refunded"
  | "receipt_resent"
  | "delivery_dm_sent"
  | "delivery_dm_failed";

export type TopUpAuditLogRecord = {
  logId: string;
  action: TopUpAuditAction;
  actorUid: string;
  actorEmail: string;
  actorRole: "system" | "member" | "admin";
  paymentReference: string;
  orderId?: string;
  freeCityPlayerId?: string;
  discordUserId?: string;
  summary: string;
  details?: string;
  performedAt: string;
};

export function isOrderOverdue(
  order: { deliveryDeadline?: string | undefined; deliveryStatus: OrderDeliveryStatus },
  nowMs = Date.now(),
): boolean {
  if (!order.deliveryDeadline) return false;
  if (
    order.deliveryStatus === "Delivered" ||
    order.deliveryStatus === "Failed" ||
    order.deliveryStatus === "Refunded" ||
    order.deliveryStatus === "Awaiting Payment"
  ) {
    return false;
  }
  const deadlineMs = Date.parse(order.deliveryDeadline);
  if (Number.isNaN(deadlineMs)) return false;
  return nowMs > deadlineMs;
}

export function formatDeliveryCountdown(
  deliveryDeadlineIso: string | undefined | null,
  status: OrderDeliveryStatus,
  nowMs = Date.now(),
): string {
  if (status === "Delivered") return "Delivered";
  if (status === "Failed") return "Failed / Cancelled";
  if (status === "Refunded") return "Refunded";
  if (status === "Awaiting Payment" || !deliveryDeadlineIso) {
    return "Starts once Paystack verifies payment";
  }

  const deadlineMs = Date.parse(deliveryDeadlineIso);
  if (Number.isNaN(deadlineMs)) return "Within 24 hours";

  const diffMs = deadlineMs - nowMs;
  const absMs = Math.abs(diffMs);
  const totalMinutes = Math.floor(absMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (diffMs >= 0) {
    if (hours >= 1) return `${hours}h ${minutes}m remaining`;
    if (minutes >= 1) return `${minutes}m remaining`;
    return "Less than 1m remaining";
  }
  if (hours >= 1) return `Overdue by ${hours}h ${minutes}m`;
  return `Overdue by ${Math.max(1, minutes)}m`;
}

export function toIsoStringMaybe(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}
