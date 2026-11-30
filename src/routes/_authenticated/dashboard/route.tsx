import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { fetchWorkspaceSession } from "@/lib/project-team-client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: DashboardLayout,
});

function DashboardLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const canQueryWorkspace = typeof user.getIdToken === "function";

  const sessionQuery = useQuery({
    queryKey: ["workspace-session", user.uid],
    enabled: canQueryWorkspace,
    queryFn: () => fetchWorkspaceSession(user),
    staleTime: 30_000,
    retry: false,
  });

  const blockedFromCitizenPortal =
    sessionQuery.data !== undefined && sessionQuery.data.canAccessCitizenPortal === false;

  useEffect(() => {
    if (blockedFromCitizenPortal) {
      void navigate({ to: "/project-team", replace: true });
    }
  }, [blockedFromCitizenPortal, navigate]);

  if (canQueryWorkspace && sessionQuery.isPending) {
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

  return (
    <DashboardShell user={user}>
      <Outlet />
    </DashboardShell>
  );
}
