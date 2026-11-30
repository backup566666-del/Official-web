import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Gamepad2, LifeBuoy, Mail, Package, Plus, Send, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatPriceMinor } from "@/lib/payments";
import { hasProjectTeamPermission, type ProjectTeamCallerContext } from "@/lib/project-team";
import {
  actSupportReportClient,
  fetchCommunicationsCenterClient,
  fetchCommunityOperationsClient,
  fetchCustomerSupportClient,
  fetchGameOperationsClient,
  fetchProductsCatalogClient,
  resolveSupportRequestClient,
  saveCommunityEventClient,
  saveProductOverrideClient,
  sendProjectCommunicationClient,
  updateGameOpsOrderClient,
} from "@/lib/project-team-client";

export function ProductsSalesSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.products.manage");
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["pt-products", user.uid],
    queryFn: () => fetchProductsCatalogClient(user),
  });
  const [newName, setNewName] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [newDiscount, setNewDiscount] = useState("0");

  const saveProductMutation = useMutation({
    mutationFn: (payload: {
      productId?: string;
      catalogType?: "fc_topup" | "vip_subscription" | "custom";
      name: string;
      summary?: string;
      enabled?: boolean;
      discountPercent?: number;
    }) => saveProductOverrideClient(user, payload),
    onSuccess: () => {
      setNewName("");
      setNewSummary("");
      queryClient.invalidateQueries({ queryKey: ["pt-products"] });
      toast.success("Product catalog updated.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Product update failed."),
  });

  if (isLoading) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Unable to load Products and Sales."}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <Package className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Products & Sales Catalog
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {data.totals.enabledItems}/{data.totals.totalCatalogItems} catalog items active ·{" "}
          {data.totals.totalUnitsSold} verified units sold.
        </p>
      </div>

      {canManage && (
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Add Custom Store Offer</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Offer name..."
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
            <Input
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Short benefit summary..."
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
            <div className="flex gap-2">
              <Input
                type="number"
                min={0}
                max={80}
                value={newDiscount}
                onChange={(e) => setNewDiscount(e.target.value)}
                placeholder="Discount %"
                className="h-9 w-28 border-white/10 bg-white/[0.04] text-sm text-white"
              />
              <Button
                type="button"
                onClick={() =>
                  saveProductMutation.mutate({
                    catalogType: "custom",
                    name: newName,
                    summary: newSummary,
                    discountPercent: Number(newDiscount) || 0,
                    enabled: true,
                  })
                }
                disabled={saveProductMutation.isPending}
                className="h-9 bg-violet-600 text-white hover:bg-violet-500"
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Add
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-slate-400">
            <tr>
              <th className="py-2 pr-4">Product</th>
              <th className="py-2 pr-4">Type</th>
              <th className="py-2 pr-4 text-right">Base (NGN / USD)</th>
              <th className="py-2 pr-4 text-right">Discount</th>
              <th className="py-2 pr-4 text-right">Units Sold</th>
              <th className="py-2 text-right">Enabled</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {data.products.map((p) => (
              <tr key={p.productId}>
                <td className="py-2.5 pr-4">
                  <div className="font-semibold text-white">{p.name}</div>
                  <div className="text-slate-400 truncate max-w-xs">{p.summary}</div>
                </td>
                <td className="py-2.5 pr-4 text-slate-300">{p.catalogType}</td>
                <td className="py-2.5 pr-4 text-right font-mono text-slate-200 tabular-nums">
                  {formatPriceMinor(p.defaultPricesMinor.NGN, "NGN")} ·{" "}
                  {formatPriceMinor(p.defaultPricesMinor.USD, "USD")}
                </td>
                <td className="py-2.5 pr-4 text-right font-mono text-amber-300 tabular-nums">
                  {p.discountPercent}%
                </td>
                <td className="py-2.5 pr-4 text-right font-mono text-white tabular-nums">
                  {p.unitsSold}
                </td>
                <td className="py-2.5 text-right">
                  <Switch
                    checked={p.enabled}
                    disabled={!canManage}
                    onCheckedChange={(enabled) =>
                      saveProductMutation.mutate({
                        productId: p.productId,
                        catalogType: p.catalogType,
                        name: p.name,
                        summary: p.summary,
                        enabled,
                        discountPercent: p.discountPercent,
                      })
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CommunityOperationsSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.community.manage");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-community", user.uid],
    queryFn: () => fetchCommunityOperationsClient(user),
  });

  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [location, setLocation] = useState("Downtown Plaza · Server Main");
  const [description, setDescription] = useState("");

  const createEventMutation = useMutation({
    mutationFn: () => saveCommunityEventClient(user, { title, startsAt, location, description }),
    onSuccess: () => {
      setTitle("");
      setStartsAt("");
      setDescription("");
      queryClient.invalidateQueries({ queryKey: ["pt-community"] });
      toast.success("Community event published.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed creating event."),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <Users className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Community & Discord Operations
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {data.discordLinkedCount} Discord-linked accounts · {data.verifiedGuildMembersCount}{" "}
          verified guild citizens · Bot API: {data.botConfigured ? "Configured" : "Not Connected"}.
        </p>
      </div>

      {canManage && (
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Publish Official Community Event</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Event title..."
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
            <Input
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              placeholder="2026-12-05 20:00 UTC"
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
            <Input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="In-city location / Discord Stage"
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Event schedule, rewards, and participation instructions..."
            className="min-h-[64px] border-white/10 bg-white/[0.04] text-sm text-white"
          />
          <Button
            type="button"
            onClick={() => createEventMutation.mutate()}
            disabled={createEventMutation.isPending}
            className="bg-violet-600 text-white hover:bg-violet-500"
          >
            Publish Event
          </Button>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">
          Published Events ({data.events.length})
        </h2>
        {data.events.length === 0 ? (
          <p className="text-xs text-slate-400">No community events published yet.</p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {data.events.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-start justify-between gap-4">
                <div>
                  <div className="font-semibold text-white">{ev.title}</div>
                  <div className="text-slate-400">{ev.description}</div>
                </div>
                <span className="font-mono text-amber-300 shrink-0">{ev.startsAt}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GameOperationsSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.game_ops.manage");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-game-ops", user.uid],
    queryFn: () => fetchGameOperationsClient(user),
  });

  const orderMutation = useMutation({
    mutationFn: ({
      orderId,
      nextStatus,
    }: {
      orderId: string;
      nextStatus: "Processing" | "Delivered";
    }) =>
      updateGameOpsOrderClient(user, orderId, {
        nextStatus,
        deliveryEvidence: `Fulfilled via Project Team Game Ops (${caller.email})`,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["pt-game-ops"] });
      toast.success(`Order ${res.order.orderId} updated to ${res.order.deliveryStatus}.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Order update failed."),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <Gamepad2 className="h-5 w-5 text-amber-300" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Game Operations & In-Game Delivery Queue
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">{data.gameServerStatus.note}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 text-xs">
          <div className="text-slate-400">Game Server Bridge</div>
          <div className="mt-1 text-base font-bold text-amber-300">
            {data.gameServerStatus.statusLabel}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 text-xs">
          <div className="text-slate-400">Railway Discord Bot</div>
          <div className="mt-1 text-base font-bold text-white">
            {data.botIntegration.statusLabel}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 text-xs">
          <div className="text-slate-400">Pending In-Game Deliveries</div>
          <div className="mt-1 font-mono text-base font-bold text-white tabular-nums">
            {data.deliveryStats.awaitingDelivery} awaiting · {data.deliveryStats.delivered}{" "}
            delivered
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Verified Payment Delivery Queue</h2>
        {data.deliveryOrders.length === 0 ? (
          <p className="text-xs text-slate-400">No verified orders in queue.</p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {data.deliveryOrders.slice(0, 40).map((o) => (
              <div
                key={o.orderId}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="font-semibold text-white">
                    {o.orderId} · {o.purchasedItems}
                  </div>
                  <div className="text-slate-400">
                    Player: {o.inGameAccountId} · Email: {o.memberEmail} · Status:{" "}
                    <strong className="text-amber-300">{o.deliveryStatus}</strong>
                  </div>
                </div>
                {canManage &&
                  o.paymentStatus === "successful" &&
                  o.deliveryStatus !== "Delivered" && (
                    <div className="flex gap-1.5">
                      {o.deliveryStatus === "Awaiting Delivery" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() =>
                            orderMutation.mutate({ orderId: o.orderId, nextStatus: "Processing" })
                          }
                        >
                          Start Processing
                        </Button>
                      )}
                      <Button
                        size="sm"
                        className="h-7 bg-emerald-600 text-[11px] text-white hover:bg-emerald-500"
                        onClick={() =>
                          orderMutation.mutate({ orderId: o.orderId, nextStatus: "Delivered" })
                        }
                      >
                        Confirm Delivered
                      </Button>
                    </div>
                  )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CustomerSupportSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canResolve = hasProjectTeamPermission(caller.permissions, "pt.support.resolve");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-support", user.uid],
    queryFn: () => fetchCustomerSupportClient(user),
  });

  const resolveReqMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "rejected" }) =>
      resolveSupportRequestClient(user, id, {
        status,
        decisionNote: `Resolved via Project Team Customer Support by ${caller.email}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-support"] });
      toast.success("Support request resolved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Resolution failed."),
  });

  const actReportMutation = useMutation({
    mutationFn: ({ id, queueStatus }: { id: string; queueStatus: "action_taken" | "resolved" }) =>
      actSupportReportClient(user, id, { queueStatus }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-support"] });
      toast.success("Moderation report updated.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed."),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <LifeBuoy className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Customer Support, Appeals & Reports
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {data.requests.length} requests/appeals · {data.moderationReports.length} moderation
          reports · {data.staffOnlineCount} support staff online.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Support Requests & Appeals</h2>
          {data.requests.length === 0 ? (
            <p className="text-xs text-slate-400">No support requests or appeals open.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {data.requests.map((req) => (
                <div
                  key={req.requestId}
                  className="rounded-lg border border-white/10 bg-white/[0.02] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{req.title}</span>
                    <span className="text-amber-300">{req.status}</span>
                  </div>
                  <div className="text-slate-400">
                    {req.requesterEmail} · {req.details}
                  </div>
                  {canResolve && (req.status === "pending" || req.status === "under_review") && (
                    <div className="flex gap-1.5 pt-1">
                      <Button
                        size="sm"
                        className="h-7 bg-emerald-600 text-[11px] text-white"
                        onClick={() =>
                          resolveReqMutation.mutate({ id: req.requestId, status: "approved" })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 text-[11px]"
                        onClick={() =>
                          resolveReqMutation.mutate({ id: req.requestId, status: "rejected" })
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Moderation Reports Queue</h2>
          {data.moderationReports.length === 0 ? (
            <p className="text-xs text-slate-400">No moderation reports submitted.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {data.moderationReports.map((rep) => (
                <div
                  key={rep.reportId}
                  className="rounded-lg border border-white/10 bg-white/[0.02] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">
                      {rep.targetAuthorName || rep.targetId}
                    </span>
                    <span className="text-amber-300">{rep.queueStatus}</span>
                  </div>
                  <div className="text-slate-400">{rep.reason}</div>
                  {canResolve &&
                    (rep.queueStatus === "new" || rep.queueStatus === "under_review") && (
                      <div className="flex gap-1.5 pt-1">
                        <Button
                          size="sm"
                          className="h-7 bg-violet-600 text-[11px] text-white"
                          onClick={() =>
                            actReportMutation.mutate({
                              id: rep.reportId,
                              queueStatus: "action_taken",
                            })
                          }
                        >
                          Action Taken
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() =>
                            actReportMutation.mutate({ id: rep.reportId, queueStatus: "resolved" })
                          }
                        >
                          Mark Resolved
                        </Button>
                      </div>
                    )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CommunicationsSection({
  user,
  caller,
}: {
  user: User;
  caller: ProjectTeamCallerContext;
}) {
  const queryClient = useQueryClient();
  const canSend = hasProjectTeamPermission(caller.permissions, "pt.communications.send");
  const { data, isLoading } = useQuery({
    queryKey: ["pt-comms", user.uid],
    queryFn: () => fetchCommunicationsCenterClient(user),
  });

  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [category, setCategory] = useState("Official Announcement");

  const sendMutation = useMutation({
    mutationFn: () =>
      sendProjectCommunicationClient(user, { toEmail, subject, bodyText, category }),
    onSuccess: (res) => {
      setSubject("");
      setBodyText("");
      queryClient.invalidateQueries({ queryKey: ["pt-comms"] });
      toast.success(res.message || "Official communication processed.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed sending email."),
  });

  if (isLoading || !data) return <Skeleton className="h-80 rounded-xl bg-white/[0.04]" />;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          <Mail className="h-5 w-5 text-violet-400" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Official Communications & Automatic Email Logs
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Active email provider: {data.transport.activeProvider} (
          {data.transport.activeProvider !== "none" ? "Ready" : "Not Connected"}).
        </p>
      </div>

      {canSend && (
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Dispatch Official Free City Email</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs text-slate-300">Recipient Email</Label>
              <Input
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
                placeholder="citizen@example.com"
                className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
              />
            </div>
            <div>
              <Label className="text-xs text-slate-300">Category</Label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs text-slate-300">Subject</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Official Free City Project Team Update"
              className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
          <div>
            <Label className="text-xs text-slate-300">Message Body</Label>
            <Textarea
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="Write official notice..."
              className="mt-1 min-h-[84px] border-white/10 bg-white/[0.04] text-sm text-white"
            />
          </div>
          <Button
            type="button"
            onClick={() => sendMutation.mutate()}
            disabled={sendMutation.isPending}
            className="bg-violet-600 text-white hover:bg-violet-500"
          >
            <Send className="mr-1.5 h-3.5 w-3.5" /> Send Official Notice
          </Button>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">
          Automatic Welcome, Appointment & Financial Email Delivery Logs (
          {data.automaticEmailLogs.length})
        </h2>
        {data.automaticEmailLogs.length === 0 ? (
          <p className="text-xs text-slate-400">
            No automatic lifecycle emails logged yet. New user signups, Project Team appointments,
            and financial approvals log delivery attempts here.
          </p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {data.automaticEmailLogs.slice(0, 40).map((log) => (
              <div
                key={log.logId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div>
                  <div className="font-semibold text-white">{log.subject}</div>
                  <div className="text-slate-400">
                    To: {log.recipientEmail} · Type: {log.eventType} · Provider: {log.transport}
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className={
                      log.status === "sent"
                        ? "text-emerald-400 font-semibold"
                        : "text-amber-300 font-semibold"
                    }
                  >
                    {log.status}
                  </span>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {new Date(log.sentAt).toLocaleString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
