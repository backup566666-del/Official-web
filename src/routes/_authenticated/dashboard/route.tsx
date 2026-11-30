import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { isDesignatedOwnerUser } from "@/lib/firebase";
import { fetchWorkspaceSession } from "@/lib/project-team-client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const canQueryWorkspace = typeof user.getIdToken === "function";
  const clientDesignatedOwner =
    typeof isDesignatedOwnerUser === "function" && isDesignatedOwnerUser(user);

  const sessionQuery = useQuery({
    queryKey: ["workspace-session", user.uid],
    enabled: canQueryWorkspace && !clientDesignatedOwner,
    queryFn: () => fetchWorkspaceSession(user),
    staleTime: 30_000,
    retry: 1,
  });

  const blockedFromCitizenPortal =
    clientDesignatedOwner ||
    (sessionQuery.data !== undefined && sessionQuery.data.canAccessCitizenPortal === false);

  useEffect(() => {
    if (blockedFromCitizenPortal) {
      void navigate({ to: "/project-team", replace: true });
    }
  }, [blockedFromCitizenPortal, navigate]);

  if (canQueryWorkspace && !clientDesignatedOwner && sessionQuery.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#06040b] px-4">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-purple-500 border-t-transparent" />
      </div>
    );
  }

  if (blockedFromCitizenPortal) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#06040b] px-4 text-center">
        <p className="text-sm text-slate-300">
          Routing to your Project Team Control Center workspace…
        </p>
      </div>
    );
  }

  if (canQueryWorkspace && sessionQuery.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#06040b] px-4 text-center">
        <div className="glass-obsidian max-w-md space-y-4 rounded-2xl border border-white/15 p-6">
          <p className="text-sm text-slate-200">
            Could not verify your workspace access right now.
          </p>
          <Button type="button" variant="neon" onClick={() => void sessionQuery.refetch()}>
            Retry Workspace Check
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DashboardShell user={user}>
      <Outlet />
    </DashboardShell>
  );
}
