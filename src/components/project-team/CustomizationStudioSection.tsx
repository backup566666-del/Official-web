import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  Eye,
  History,
  Monitor,
  Paintbrush,
  Rocket,
  RotateCcw,
  Save,
  Smartphone,
} from "lucide-react";
import { useEffect, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  createDefaultWebsiteCustomizationConfig,
  hasProjectTeamPermission,
  type ProjectTeamCallerContext,
  type WebsiteCustomizationConfig,
  type WebsitePageOverrideKey,
} from "@/lib/project-team";
import {
  fetchCustomizationStudioClient,
  publishCustomizationClient,
  rollbackCustomizationClient,
  saveCustomizationDraftClient,
} from "@/lib/project-team-client";

type Props = {
  user: User;
  caller: ProjectTeamCallerContext;
};

const PAGE_LABELS: Record<WebsitePageOverrideKey, string> = {
  login: "Login Page",
  registration: "Registration Page",
  profile: "Citizen Profile Page",
  rules: "Official Server Rules Page",
  vip: "VIP Titans Page",
  applications: "Whitelist Applications Page",
  game: "Game Download & Info Page",
  top_up: "Game Top-Up Store Page",
  cash_top_up: "Cash Top-Up Store Page",
  events: "Community Events Page",
  settings: "Member Settings Page",
  support: "Member Support Page",
};

export function CustomizationStudioSection({ user, caller }: Props) {
  const queryClient = useQueryClient();
  const canEdit = hasProjectTeamPermission(caller.permissions, "pt.customization.edit");
  const canPublish = hasProjectTeamPermission(caller.permissions, "pt.customization.publish");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["pt-customization", user.uid],
    queryFn: () => fetchCustomizationStudioClient(user),
  });

  const [draft, setDraft] = useState<WebsiteCustomizationConfig>(
    createDefaultWebsiteCustomizationConfig(),
  );
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [publishNote, setPublishNote] = useState("");
  const [selectedPageKey, setSelectedPageKey] = useState<WebsitePageOverrideKey>("login");

  useEffect(() => {
    if (data?.draft) {
      setDraft(data.draft);
    }
  }, [data?.draft]);

  const saveDraftMutation = useMutation({
    mutationFn: () => saveCustomizationDraftClient(user, draft),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-customization"] });
      toast.success("Website customization draft saved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed saving draft."),
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      await saveCustomizationDraftClient(user, draft);
      return publishCustomizationClient(user, publishNote || undefined);
    },
    onSuccess: (res) => {
      setPublishNote("");
      queryClient.invalidateQueries({ queryKey: ["pt-customization"] });
      queryClient.invalidateQueries({ queryKey: ["site-customization"] });
      toast.success(`Published live Website Customization v${res.version}.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Publish failed."),
  });

  const rollbackMutation = useMutation({
    mutationFn: (historyDocId: string) => rollbackCustomizationClient(user, historyDocId),
    onSuccess: (res) => {
      setDraft(res.published);
      queryClient.invalidateQueries({ queryKey: ["pt-customization"] });
      queryClient.invalidateQueries({ queryKey: ["site-customization"] });
      toast.success("Rolled back website customization cleanly.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed."),
  });

  if (isLoading) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Unable to load Website Customization Studio."}
      </div>
    );
  }

  const pagePatch = draft.pages[selectedPageKey];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Paintbrush className="h-5 w-5 text-violet-400" />
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Website Customization Studio
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Customize homepage messaging, branding colors, section visibility, and page headers with
            draft/publish safety & rollback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 font-mono tabular-nums">
            Live v{data.published.version}
          </span>
          {canEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => saveDraftMutation.mutate()}
              disabled={saveDraftMutation.isPending}
              className="border-white/15 bg-white/[0.04] text-slate-100 hover:bg-white/[0.08]"
            >
              <Save className="mr-1.5 h-3.5 w-3.5" /> Save Draft
            </Button>
          )}
          {canPublish && (
            <Button
              type="button"
              size="sm"
              onClick={() => publishMutation.mutate()}
              disabled={publishMutation.isPending}
              className="bg-violet-600 text-white hover:bg-violet-500"
            >
              <Rocket className="mr-1.5 h-3.5 w-3.5" /> Publish Live
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Editor Panels */}
        <div className="xl:col-span-7 space-y-4">
          <Tabs defaultValue="homepage" className="space-y-4">
            <TabsList className="bg-[#0d0a17] border border-white/10 p-1">
              <TabsTrigger value="homepage" className="text-xs">
                Homepage & Hero
              </TabsTrigger>
              <TabsTrigger value="branding" className="text-xs">
                Branding & Theme
              </TabsTrigger>
              <TabsTrigger value="pages" className="text-xs">
                Page Overrides
              </TabsTrigger>
              <TabsTrigger value="history" className="text-xs">
                Version History
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="homepage"
              className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs text-slate-300">Hero Eyebrow</Label>
                  <Input
                    value={draft.homepage.heroEyebrow}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        homepage: { ...d.homepage, heroEyebrow: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Hero Headline</Label>
                  <Input
                    value={draft.homepage.heroHeadline}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        homepage: { ...d.homepage, heroHeadline: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Hero Highlight Word</Label>
                  <Input
                    value={draft.homepage.heroHighlight}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        homepage: { ...d.homepage, heroHighlight: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Hero Subheadline</Label>
                  <Input
                    value={draft.homepage.heroSubheadline}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        homepage: { ...d.homepage, heroSubheadline: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs text-slate-300">Hero Narrative Description</Label>
                <Textarea
                  value={draft.homepage.heroDescription}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      homepage: { ...d.homepage, heroDescription: e.target.value },
                    }))
                  }
                  className="mt-1 border-white/10 bg-white/[0.04] text-sm text-white"
                />
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-white">Live Announcement Banner</Label>
                  <Switch
                    checked={draft.homepage.announcementBannerEnabled}
                    onCheckedChange={(checked) =>
                      setDraft((d) => ({
                        ...d,
                        homepage: { ...d.homepage, announcementBannerEnabled: checked },
                      }))
                    }
                  />
                </div>
                <Input
                  value={draft.homepage.announcementBannerText}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      homepage: { ...d.homepage, announcementBannerText: e.target.value },
                    }))
                  }
                  placeholder="Optional sitewide announcement text..."
                  className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {(
                  [
                    ["showStatsSection", "Show City Stats Bar"],
                    ["showPillarsSection", "Show Core Pillars"],
                    ["showHighlightsSection", "Show City Highlights"],
                    ["showAnnouncementsSection", "Show Announcements Feed"],
                    ["showGetStartedSection", "Show Get Started CTA"],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs"
                  >
                    <span className="text-slate-200">{label}</span>
                    <Switch
                      checked={draft.homepage[key]}
                      onCheckedChange={(checked) =>
                        setDraft((d) => ({
                          ...d,
                          homepage: { ...d.homepage, [key]: checked },
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent
              value="branding"
              className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs text-slate-300">Website Title</Label>
                  <Input
                    value={draft.branding.siteTitle}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        branding: { ...d.branding, siteTitle: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Organization Tagline</Label>
                  <Input
                    value={draft.branding.organizationTagline}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        branding: { ...d.branding, organizationTagline: e.target.value },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs text-slate-300">Primary Accent (Hex)</Label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.branding.accentPrimary}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentPrimary: e.target.value },
                        }))
                      }
                      className="h-9 w-10 rounded border border-white/10 bg-transparent cursor-pointer"
                    />
                    <Input
                      value={draft.branding.accentPrimary}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentPrimary: e.target.value },
                        }))
                      }
                      className="h-9 border-white/10 bg-white/[0.04] font-mono text-xs text-white"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Secondary Accent (Hex)</Label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.branding.accentSecondary}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentSecondary: e.target.value },
                        }))
                      }
                      className="h-9 w-10 rounded border border-white/10 bg-transparent cursor-pointer"
                    />
                    <Input
                      value={draft.branding.accentSecondary}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentSecondary: e.target.value },
                        }))
                      }
                      className="h-9 border-white/10 bg-white/[0.04] font-mono text-xs text-white"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Gold Accent (Hex)</Label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.branding.accentGold}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentGold: e.target.value },
                        }))
                      }
                      className="h-9 w-10 rounded border border-white/10 bg-transparent cursor-pointer"
                    />
                    <Input
                      value={draft.branding.accentGold}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          branding: { ...d.branding, accentGold: e.target.value },
                        }))
                      }
                      className="h-9 border-white/10 bg-white/[0.04] font-mono text-xs text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs text-slate-300">Logo Asset Path / HTTPS URL</Label>
                  <Input
                    value={draft.branding.logoUrl}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        branding: { ...d.branding, logoUrl: e.target.value },
                      }))
                    }
                    placeholder="/assets/images/freecity_logo_emblem.jpg"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Publish Release Summary</Label>
                  <Input
                    value={publishNote}
                    onChange={(e) => setPublishNote(e.target.value)}
                    placeholder="e.g. Updated Season 2 announcement banner"
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="pages"
              className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4"
            >
              <div>
                <Label className="text-xs text-slate-300">Select Public Page</Label>
                <Select
                  value={selectedPageKey}
                  onValueChange={(v) => setSelectedPageKey(v as WebsitePageOverrideKey)}
                >
                  <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PAGE_LABELS) as WebsitePageOverrideKey[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {PAGE_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-slate-200">Page Publicly Visible</Label>
                  <Switch
                    checked={pagePatch.visible}
                    onCheckedChange={(checked) =>
                      setDraft((d) => ({
                        ...d,
                        pages: {
                          ...d.pages,
                          [selectedPageKey]: { ...d.pages[selectedPageKey], visible: checked },
                        },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Custom Page Headline</Label>
                  <Input
                    value={pagePatch.headline}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        pages: {
                          ...d.pages,
                          [selectedPageKey]: {
                            ...d.pages[selectedPageKey],
                            headline: e.target.value,
                          },
                        },
                      }))
                    }
                    className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-300">Page Notice / Highlight</Label>
                  <Textarea
                    value={pagePatch.notice}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        pages: {
                          ...d.pages,
                          [selectedPageKey]: {
                            ...d.pages[selectedPageKey],
                            notice: e.target.value,
                          },
                        },
                      }))
                    }
                    className="mt-1 border-white/10 bg-white/[0.04] text-sm text-white"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="history"
              className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-amber-300" />
                <h2 className="text-sm font-semibold text-white">Published Versions & Rollback</h2>
              </div>
              {data.history.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No published customization snapshots recorded yet. Publishing your first update
                  creates a restorable checkpoint.
                </p>
              ) : (
                <div className="divide-y divide-white/10 text-xs">
                  {data.history.map((item) => (
                    <div
                      key={item.docId}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          Version v{item.version} · {item.summary}
                        </div>
                        <div className="text-slate-400">
                          Published by {item.publishedByEmail} on{" "}
                          {new Date(item.publishedAt).toLocaleString()}
                        </div>
                      </div>
                      {canPublish && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px] shrink-0"
                          onClick={() => rollbackMutation.mutate(item.docId)}
                          disabled={rollbackMutation.isPending}
                        >
                          <RotateCcw className="mr-1 h-3 w-3" /> Rollback
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Live Desktop / Mobile Preview */}
        <div className="xl:col-span-5 rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Eye className="h-4 w-4 text-violet-400" />
              Live Preview ({previewDevice === "desktop" ? "Desktop" : "Mobile"})
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setPreviewDevice("desktop")}
                className={`rounded px-2 py-1 text-xs ${
                  previewDevice === "desktop" ? "bg-violet-600 text-white" : "text-slate-400"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice("mobile")}
                className={`rounded px-2 py-1 text-xs ${
                  previewDevice === "mobile" ? "bg-violet-600 text-white" : "text-slate-400"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div
            className={`mx-auto overflow-hidden rounded-xl border border-white/15 bg-[#06040b] transition-all ${
              previewDevice === "mobile" ? "max-w-[340px]" : "w-full"
            }`}
          >
            {draft.homepage.announcementBannerEnabled && draft.homepage.announcementBannerText && (
              <div
                className="px-3 py-1.5 text-center text-[11px] font-medium text-white"
                style={{ backgroundColor: draft.branding.accentPrimary }}
              >
                {draft.homepage.announcementBannerText}
              </div>
            )}
            <div className="border-b border-white/10 px-4 py-3 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-white">
                {draft.branding.siteTitle}
              </span>
              <span className="text-[10px] text-slate-400">
                {draft.branding.organizationTagline}
              </span>
            </div>
            <div className="p-5 space-y-3">
              <div
                className="text-[11px] font-semibold uppercase tracking-widest"
                style={{ color: draft.branding.accentGold }}
              >
                {draft.homepage.heroEyebrow}
              </div>
              <h3 className="font-display text-2xl font-bold leading-tight text-white">
                {draft.homepage.heroHeadline}{" "}
                <span style={{ color: draft.branding.accentPrimary }}>
                  {draft.homepage.heroHighlight}
                </span>
              </h3>
              <div
                className="text-sm font-semibold"
                style={{ color: draft.branding.accentSecondary }}
              >
                {draft.homepage.heroSubheadline}
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                {draft.homepage.heroDescription}
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <span
                  className="rounded-md px-3 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: draft.branding.accentPrimary }}
                >
                  Enter Free City
                </span>
                <span className="rounded-md border border-white/20 px-3 py-1.5 text-xs text-slate-200">
                  VIP & Top-Up Store
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
