import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { signOut } from "firebase/auth";
import { ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { CustomizationStudioSection } from "@/components/project-team/CustomizationStudioSection";
import { FreeCityBankSection } from "@/components/project-team/FreeCityBankSection";
import {
  CommunicationsSection,
  CommunityOperationsSection,
  CustomerSupportSection,
  GameOperationsSection,
  ProductsSalesSection,
} from "@/components/project-team/OperationsSections";
import { ProjectOverviewSection } from "@/components/project-team/ProjectOverviewSection";
import { ProjectRoadmapSection } from "@/components/project-team/ProjectRoadmapSection";
import { ProjectTeamShell } from "@/components/project-team/ProjectTeamShell";
import {
  DocumentsResourcesSection,
  FinancialReportsSection,
  GlobalAccountsSection,
  SecurityActivityLogsSection,
  TeamHistorySection,
  WorkspaceSettingsSection,
} from "@/components/project-team/RecordsControlSections";
import { TeamAndRolesSections } from "@/components/project-team/TeamAndRolesSections";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { PROJECT_TEAM_SECTIONS, type ProjectTeamSectionId } from "@/lib/project-team";
import { fetchProjectTeamMe } from "@/lib/project-team-client";

type ProjectTeamSearchParams = {
  section?: ProjectTeamSectionId;
};

const VALID_SECTIONS = new Set<string>(PROJECT_TEAM_SECTIONS.map((s) => s.id));

export const Route = createFileRoute("/_authenticated/project-team/")({
  validateSearch: (search: Record<string, unknown>): ProjectTeamSearchParams => {
    const raw = typeof search["section"] === "string" ? search["section"] : undefined;
    if (raw && VALID_SECTIONS.has(raw)) {
      return { section: raw as ProjectTeamSectionId };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Project Team Control Center — Free City Organization" },
      {
        name: "description",
        content:
          "Private executive and operational headquarters for the Free City Founder and Project Team.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProjectTeamControlCenterPage,
});

function ProjectTeamControlCenterPage() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ["pt-me", user.uid],
    queryFn: () => fetchProjectTeamMe(user),
    staleTime: 30_000,
    retry: false,
  });

  if (meQuery.isPending) {
    return (
      <div className="min-h-screen bg-[#07050c] p-6">
        <div className="mx-auto max-w-7xl space-y-4">
          <div className="h-16 animate-pulse rounded-2xl border border-white/10 bg-white/[0.03]" />
          <div className="h-[72vh] animate-pulse rounded-2xl border border-white/10 bg-white/[0.03]" />
        </div>
      </div>
    );
  }

  const caller = meQuery.data?.caller ?? null;

  if (meQuery.isError || !caller) {
    const handleSwitchAccount = async () => {
      await queryClient.cancelQueries();
      queryClient.clear();
      await signOut(auth);
      void navigate({ to: "/login", search: { workspace: "project-team" }, replace: true });
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#07050c] px-4 py-12">
        <div className="glass-obsidian max-w-lg rounded-3xl border border-rose-500/40 p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-4 font-display text-3xl font-black uppercase tracking-wide text-white">
            Restricted — Free City Project Team Only
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            The Project Team Control Center is reserved exclusively for the Founder and active
            appointed Project Team members. Regular members, VIPs, Verified Citizens, and ordinary
            administrators do not have access to this workspace.
          </p>
          <div className="mt-4 rounded-xl border border-white/10 bg-black/40 p-3 text-left text-xs text-slate-300">
            <div>
              Signed-in email:{" "}
              <span className="font-semibold text-white">{user.email || "Unknown"}</span>
            </div>
            <div className="mt-1">
              Email verified:{" "}
              <span className="font-semibold text-white">
                {user.emailVerified ? "Yes" : "No — verification required"}
              </span>
            </div>
            <div className="mt-1 break-all">
              Firebase UID: <code className="text-violet-300">{user.uid}</code>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button type="button" variant="neon" size="lg" onClick={() => void meQuery.refetch()}>
              Retry Verification
            </Button>
            <Button
              type="button"
              variant="gold"
              size="lg"
              onClick={() => void handleSwitchAccount()}
            >
              Switch Account
            </Button>
            <Button asChild variant="glass" size="lg">
              <Link to="/dashboard">Return to Member Portal</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const visibleSections = caller.visibleSections;
  const fallbackSection: ProjectTeamSectionId = visibleSections[0] ?? "overview";
  const activeSection: ProjectTeamSectionId =
    search.section && visibleSections.includes(search.section) ? search.section : fallbackSection;

  function handleSelectSection(nextSection: ProjectTeamSectionId) {
    if (!visibleSections.includes(nextSection)) {
      toast.error("Your assigned Project Team role does not grant access to that section.");
      return;
    }
    void navigate({
      to: "/project-team",
      search: nextSection === "overview" ? {} : { section: nextSection },
      replace: false,
    });
  }

  function renderActiveSection() {
    if (!caller) return null;
    switch (activeSection) {
      case "overview":
        return <ProjectOverviewSection user={user} onNavigateSection={handleSelectSection} />;
      case "bank":
        return <FreeCityBankSection user={user} caller={caller} />;
      case "roadmap":
        return <ProjectRoadmapSection user={user} caller={caller} />;
      case "customization":
        return <CustomizationStudioSection user={user} caller={caller} />;
      case "team":
        return <TeamAndRolesSections user={user} caller={caller} mode="team" />;
      case "roles":
        return <TeamAndRolesSections user={user} caller={caller} mode="roles" />;
      case "products":
        return <ProductsSalesSection user={user} caller={caller} />;
      case "community":
        return <CommunityOperationsSection user={user} caller={caller} />;
      case "game_ops":
        return <GameOperationsSection user={user} caller={caller} />;
      case "support":
        return <CustomerSupportSection user={user} caller={caller} />;
      case "communications":
        return <CommunicationsSection user={user} caller={caller} />;
      case "accounts":
        return <GlobalAccountsSection user={user} caller={caller} />;
      case "team_history":
        return <TeamHistorySection user={user} />;
      case "financial_reports":
        return <FinancialReportsSection user={user} />;
      case "security_logs":
        return <SecurityActivityLogsSection user={user} />;
      case "documents":
        return <DocumentsResourcesSection user={user} caller={caller} />;
      case "settings":
        return <WorkspaceSettingsSection user={user} caller={caller} />;
      default:
        return null;
    }
  }

  return (
    <ProjectTeamShell
      user={user}
      caller={caller}
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
    >
      {renderActiveSection()}
    </ProjectTeamShell>
  );
}
