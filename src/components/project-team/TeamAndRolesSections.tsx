import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Building2, Plus, ShieldCheck, UserCheck, UserPlus, UsersRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";
import {
  ALL_PROJECT_TEAM_PERMISSIONS,
  ALL_ROLE_DIRECTORY_META,
  FINANCE_LEVEL_LABELS,
  PROJECT_TEAM_PERMISSION_META,
  hasProjectTeamPermission,
  type FinanceAccessLevel,
  type ProjectTeamCallerContext,
  type ProjectTeamPermissionKey,
} from "@/lib/project-team";
import {
  appointMemberToRoleClient,
  fetchProjectTeamRosterClient,
  saveCustomRoleClient,
  saveProjectDepartmentClient,
  updateTeamMemberClient,
} from "@/lib/project-team-client";

type Props = {
  user: User;
  caller: ProjectTeamCallerContext;
  mode: "team" | "roles";
};

export function TeamAndRolesSections({ user, caller, mode }: Props) {
  const queryClient = useQueryClient();
  const canAppoint = hasProjectTeamPermission(caller.permissions, "pt.roles.appoint");
  const canManageTeam = hasProjectTeamPermission(caller.permissions, "pt.team.manage");
  const canManageDepts = hasProjectTeamPermission(caller.permissions, "pt.departments.manage");
  const canCreateCustomRole = hasProjectTeamPermission(caller.permissions, "pt.roles.customize");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["pt-team-roster", user.uid],
    queryFn: () => fetchProjectTeamRosterClient(user),
  });

  // Appointment Form State
  const [targetIdentifier, setTargetIdentifier] = useState("");
  const [targetWorkspace, setTargetWorkspace] = useState<"project_team" | "admin_panel">(
    "project_team",
  );
  const [selectedRole, setSelectedRole] = useState("project_team_member");
  const [selectedCustomRoleId, setSelectedCustomRoleId] = useState("none");
  const [selectedDeptId, setSelectedDeptId] = useState("project_management");
  const [positionTitle, setPositionTitle] = useState("");
  const [responsibilities, setResponsibilities] = useState("");
  const [financeLevel, setFinanceLevel] = useState<FinanceAccessLevel>("none");
  const [customAllow, setCustomAllow] = useState<ProjectTeamPermissionKey[]>([]);

  // Department Form
  const [deptName, setDeptName] = useState("");
  const [deptDesc, setDeptDesc] = useState("");

  // Custom Role Form
  const [customRoleLabel, setCustomRoleLabel] = useState("");
  const [customRoleDesc, setCustomRoleDesc] = useState("");
  const [customRoleFinance, setCustomRoleFinance] = useState<FinanceAccessLevel>("none");
  const [customRolePerms, setCustomRolePerms] = useState<ProjectTeamPermissionKey[]>([
    "pt.overview.view",
  ]);

  const appointMutation = useMutation({
    mutationFn: () =>
      appointMemberToRoleClient(user, {
        targetIdentifier: targetIdentifier.trim(),
        targetWorkspace,
        role: selectedRole,
        ...(selectedCustomRoleId !== "none" ? { customRoleId: selectedCustomRoleId } : {}),
        departmentId: selectedDeptId,
        ...(positionTitle.trim() ? { positionTitle: positionTitle.trim() } : {}),
        ...(responsibilities.trim() ? { responsibilities: responsibilities.trim() } : {}),
        financeLevel,
        customAllowPermissions: customAllow,
      }),
    onSuccess: (res) => {
      setTargetIdentifier("");
      setPositionTitle("");
      setResponsibilities("");
      setCustomAllow([]);
      queryClient.invalidateQueries({ queryKey: ["pt-team-roster"] });
      toast.success(
        `Appointment saved (${res.targetWorkspace === "project_team" ? "Project Team Control Center" : "Member Portal + Administrator Panel"}). Welcome email status: ${res.emailStatus}.`,
      );
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Appointment failed."),
  });

  const updateMemberStatusMutation = useMutation({
    mutationFn: ({
      uid,
      status,
      workspace,
    }: {
      uid: string;
      status: "active" | "suspended" | "removed";
      workspace: "project_team" | "admin_panel";
    }) => updateTeamMemberClient(user, uid, { targetWorkspace: workspace, status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-team-roster"] });
      toast.success("Member role status updated. Original Free City account records preserved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed."),
  });

  const createDeptMutation = useMutation({
    mutationFn: () => saveProjectDepartmentClient(user, { name: deptName, description: deptDesc }),
    onSuccess: () => {
      setDeptName("");
      setDeptDesc("");
      queryClient.invalidateQueries({ queryKey: ["pt-team-roster"] });
      toast.success("Project department saved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Department save failed."),
  });

  const createCustomRoleMutation = useMutation({
    mutationFn: () =>
      saveCustomRoleClient(user, {
        label: customRoleLabel,
        description: customRoleDesc,
        workspaceTarget: "project_team",
        financeLevel: customRoleFinance,
        permissions: customRolePerms,
      }),
    onSuccess: () => {
      setCustomRoleLabel("");
      setCustomRoleDesc("");
      queryClient.invalidateQueries({ queryKey: ["pt-team-roster"] });
      toast.success("Custom Project Team role created.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Role save failed."),
  });

  if (isLoading) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Unable to load Project Team & Roles."}
      </div>
    );
  }

  const togglePerm = (
    list: ProjectTeamPermissionKey[],
    setter: (next: ProjectTeamPermissionKey[]) => void,
    perm: ProjectTeamPermissionKey,
  ) => {
    setter(list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm]);
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2.5">
          {mode === "team" ? (
            <UsersRound className="h-5 w-5 text-violet-400" />
          ) : (
            <UserCheck className="h-5 w-5 text-amber-300" />
          )}
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            {mode === "team"
              ? "Project Team & Departments Management"
              : "Appointment and Role Management"}
          </h1>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {mode === "team"
            ? "Manage official Project Team members, departments, and Administrator Panel assignments while preserving registered account histories."
            : "Appoint registered Free City accounts into scoped Project Team or Administrator Panel roles with granular permission overrides."}
        </p>
      </div>

      {/* Appointment Panel (Shown primarily in Roles mode or if allowed in Team mode) */}
      {(mode === "roles" || canAppoint) && canAppoint && (
        <div className="rounded-xl border border-violet-500/30 bg-[#0d0a17] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-amber-300" />
            <h2 className="text-sm font-semibold text-white">Appoint Registered Member to Role</h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label className="text-xs text-slate-300">Member UID or Registered Email</Label>
              <Input
                value={targetIdentifier}
                onChange={(e) => setTargetIdentifier(e.target.value)}
                placeholder="member@example.com or Firebase UID"
                list="registered-members-datalist"
                className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
              />
              <datalist id="registered-members-datalist">
                {data.registeredMembers.map((m) => (
                  <option key={m.uid} value={m.email}>
                    {m.fullName}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <Label className="text-xs text-slate-300">Account Workspace Experience</Label>
              <Select
                value={targetWorkspace}
                onValueChange={(v) => {
                  const nextW = v as "project_team" | "admin_panel";
                  setTargetWorkspace(nextW);
                  setSelectedRole(
                    nextW === "project_team" ? "project_team_member" : "administrator",
                  );
                }}
              >
                <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="project_team">Project Team Control Center Only</SelectItem>
                  <SelectItem value="admin_panel">Member Portal + Administrator Panel</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs text-slate-300">Assigned Role</Label>
              <Select value={selectedRole} onValueChange={setSelectedRole}>
                <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_ROLE_DIRECTORY_META.filter(
                    (r) => r.workspaceTarget === targetWorkspace && r.roleKey !== "founder",
                  ).map((r) => (
                    <SelectItem key={r.roleKey} value={r.roleKey}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {targetWorkspace === "project_team" && (
              <>
                <div>
                  <Label className="text-xs text-slate-300">Project Department</Label>
                  <Select value={selectedDeptId} onValueChange={setSelectedDeptId}>
                    <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {data.departments.map((d) => (
                        <SelectItem key={d.departmentId} value={d.departmentId}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs text-slate-300">Financial Access Level</Label>
                  <Select
                    value={financeLevel}
                    onValueChange={(v) => setFinanceLevel(v as FinanceAccessLevel)}
                  >
                    <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(FINANCE_LEVEL_LABELS) as FinanceAccessLevel[]).map((lvl) => (
                        <SelectItem key={lvl} value={lvl}>
                          {FINANCE_LEVEL_LABELS[lvl]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs text-slate-300">Custom Role Template (Optional)</Label>
                  <Select value={selectedCustomRoleId} onValueChange={setSelectedCustomRoleId}>
                    <SelectTrigger className="mt-1 h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Built-in Role Preset</SelectItem>
                      {data.customRoles.map((cr) => (
                        <SelectItem key={cr.roleId} value={cr.roleId}>
                          {cr.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              value={positionTitle}
              onChange={(e) => setPositionTitle(e.target.value)}
              placeholder="Position Title (e.g. Lead Treasury Analyst)"
              className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
            />
            <Input
              value={responsibilities}
              onChange={(e) => setResponsibilities(e.target.value)}
              placeholder="Role responsibilities & operational scope..."
              className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
            />
          </div>

          {targetWorkspace === "project_team" && (
            <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <div className="mb-2 text-xs font-medium text-slate-300">
                Additional Granular Permission Grants (Optional Overrides)
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {ALL_PROJECT_TEAM_PERMISSIONS.slice(0, 18).map((perm) => (
                  <label
                    key={perm}
                    className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer"
                  >
                    <Checkbox
                      checked={customAllow.includes(perm)}
                      onCheckedChange={() => togglePerm(customAllow, setCustomAllow, perm)}
                    />
                    <span className="truncate">{PROJECT_TEAM_PERMISSION_META[perm].label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <Button
            type="button"
            onClick={() => appointMutation.mutate()}
            disabled={appointMutation.isPending}
            className="bg-violet-600 text-white hover:bg-violet-500"
          >
            Confirm Official Appointment & Dispatch Email
          </Button>
        </div>
      )}

      {/* Project Team Active Roster */}
      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Project Team Roster ({data.roster.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-2 pr-4">Member</th>
                <th className="py-2 pr-4">Role & Title</th>
                <th className="py-2 pr-4">Department</th>
                <th className="py-2 pr-4">Finance Access</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {data.roster.map((m) => (
                <tr key={m.uid}>
                  <td className="py-2.5 pr-4">
                    <div className="font-semibold text-white">{m.displayName}</div>
                    <div className="text-slate-400">{m.email}</div>
                  </td>
                  <td className="py-2.5 pr-4 text-slate-200">{m.roleLabel}</td>
                  <td className="py-2.5 pr-4 text-slate-300">{m.departmentId}</td>
                  <td className="py-2.5 pr-4 text-amber-300">
                    {FINANCE_LEVEL_LABELS[m.financeLevel]}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-300">{m.status}</td>
                  <td className="py-2.5 text-right">
                    {m.role !== "founder" &&
                      (canManageTeam || canAppoint) &&
                      m.uid !== caller.uid && (
                        <div className="inline-flex gap-1.5">
                          {m.status !== "active" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() =>
                                updateMemberStatusMutation.mutate({
                                  uid: m.uid,
                                  status: "active",
                                  workspace: "project_team",
                                })
                              }
                            >
                              Restore
                            </Button>
                          )}
                          {m.status === "active" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() =>
                                  updateMemberStatusMutation.mutate({
                                    uid: m.uid,
                                    status: "suspended",
                                    workspace: "project_team",
                                  })
                                }
                              >
                                Suspend
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                className="h-7 text-[11px]"
                                onClick={() =>
                                  updateMemberStatusMutation.mutate({
                                    uid: m.uid,
                                    status: "removed",
                                    workspace: "project_team",
                                  })
                                }
                              >
                                Revoke Role
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Panel Roster */}
      <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-white">
            Administrators & Website Moderators (Member Portal + Administrator Panel)
          </h2>
        </div>
        {data.adminRoster.length === 0 ? (
          <p className="text-xs text-slate-400">
            No separate Administrators or Moderators currently appointed outside the Project Team.
          </p>
        ) : (
          <div className="divide-y divide-white/10 text-xs">
            {data.adminRoster.map((a) => (
              <div key={a.uid} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-semibold text-white">{a.fullName || a.email}</span>
                  <span className="ml-2 text-slate-400">({a.email})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sky-300">{a.adminRole}</span>
                  {canAppoint && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-7 text-[11px]"
                      onClick={() =>
                        updateMemberStatusMutation.mutate({
                          uid: a.uid,
                          status: "removed",
                          workspace: "admin_panel",
                        })
                      }
                    >
                      Revoke Admin
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Departments & Custom Roles Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-white">
              Project Departments ({data.departments.length})
            </h2>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {data.departments.map((d) => (
              <div
                key={d.departmentId}
                className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-xs"
              >
                <div className="font-semibold text-white">{d.name}</div>
                <div className="text-slate-400">{d.description}</div>
              </div>
            ))}
          </div>
          {canManageDepts && (
            <div className="pt-2 border-t border-white/10 space-y-2">
              <Input
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="New Department Name..."
                className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
              />
              <Input
                value={deptDesc}
                onChange={(e) => setDeptDesc(e.target.value)}
                placeholder="Department mission & responsibilities..."
                className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
              />
              <Button
                type="button"
                size="sm"
                onClick={() => createDeptMutation.mutate()}
                disabled={createDeptMutation.isPending}
                className="bg-violet-600 text-white hover:bg-violet-500"
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Create Department
              </Button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">
            Custom Role Templates ({data.customRoles.length})
          </h2>
          {canCreateCustomRole && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={customRoleLabel}
                  onChange={(e) => setCustomRoleLabel(e.target.value)}
                  placeholder="Role Title (e.g. Economy Auditor)"
                  className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
                />
                <Select
                  value={customRoleFinance}
                  onValueChange={(v) => setCustomRoleFinance(v as FinanceAccessLevel)}
                >
                  <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FINANCE_LEVEL_LABELS) as FinanceAccessLevel[]).map((lvl) => (
                      <SelectItem key={lvl} value={lvl}>
                        {FINANCE_LEVEL_LABELS[lvl]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Textarea
                value={customRoleDesc}
                onChange={(e) => setCustomRoleDesc(e.target.value)}
                placeholder="Custom role description..."
                className="min-h-[56px] border-white/10 bg-white/[0.04] text-xs text-white"
              />
              <div className="grid gap-1.5 sm:grid-cols-2 max-h-40 overflow-y-auto rounded-lg border border-white/10 p-2.5">
                {ALL_PROJECT_TEAM_PERMISSIONS.map((perm) => (
                  <label
                    key={perm}
                    className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer"
                  >
                    <Checkbox
                      checked={customRolePerms.includes(perm)}
                      onCheckedChange={() => togglePerm(customRolePerms, setCustomRolePerms, perm)}
                    />
                    <span className="truncate">{PROJECT_TEAM_PERMISSION_META[perm].label}</span>
                  </label>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => createCustomRoleMutation.mutate()}
                disabled={createCustomRoleMutation.isPending}
                className="bg-amber-600 text-white hover:bg-amber-500"
              >
                Save Custom Role
              </Button>
            </div>
          )}
          {data.customRoles.length > 0 && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              {data.customRoles.map((cr) => (
                <div
                  key={cr.roleId}
                  className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-xs"
                >
                  <div className="font-semibold text-white">{cr.label}</div>
                  <div className="text-slate-400">
                    {cr.permissions.length} permissions · Finance:{" "}
                    {FINANCE_LEVEL_LABELS[cr.financeLevel]}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
