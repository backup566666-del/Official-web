import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  CalendarDays,
  CheckSquare,
  Kanban,
  Map,
  MessageSquarePlus,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
import {
  hasProjectTeamPermission,
  type ProjectTeamCallerContext,
  type RoadmapPriority,
  type RoadmapStatus,
} from "@/lib/project-team";
import {
  addRoadmapTaskCommentClient,
  deleteRoadmapTaskClient,
  fetchProjectRoadmapClient,
  saveRoadmapPhaseClient,
  saveRoadmapTaskClient,
} from "@/lib/project-team-client";

type Props = {
  user: User;
  caller: ProjectTeamCallerContext;
};

export function ProjectRoadmapSection({ user, caller }: Props) {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState("timeline");
  const canManage = hasProjectTeamPermission(caller.permissions, "pt.roadmap.manage");

  // New Task Form
  const [phaseId, setPhaseId] = useState("phase_3");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [departmentId, setDepartmentId] = useState("project_management");
  const [priority, setPriority] = useState<RoadmapPriority>("high");
  const [status, setStatus] = useState<RoadmapStatus>("in_progress");
  const [dueDate, setDueDate] = useState("");
  const [assigneeUid, setAssigneeUid] = useState("unassigned");

  // New Phase Form
  const [phaseTitle, setPhaseTitle] = useState("");
  const [phaseWindow, setPhaseWindow] = useState("Q1 Milestone");
  const [phaseProgress, setPhaseProgress] = useState("50");
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["pt-roadmap", user.uid],
    queryFn: () => fetchProjectRoadmapClient(user),
  });

  const createTaskMutation = useMutation({
    mutationFn: () => {
      const assignee =
        assigneeUid !== "unassigned"
          ? data?.assignees.find((a) => a.uid === assigneeUid)
          : undefined;
      return saveRoadmapTaskClient(user, {
        phaseId,
        title,
        description,
        departmentId,
        priority,
        status,
        dueDate: dueDate || null,
        assigneeUid: assignee ? assignee.uid : null,
        assigneeName: assignee ? assignee.displayName : null,
      });
    },
    onSuccess: () => {
      setTitle("");
      setDescription("");
      setDueDate("");
      queryClient.invalidateQueries({ queryKey: ["pt-roadmap"] });
      toast.success("Roadmap task saved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed saving task."),
  });

  const moveTaskStatusMutation = useMutation({
    mutationFn: (payload: {
      taskId: string;
      phaseId: string;
      title: string;
      description: string;
      departmentId: string;
      priority: RoadmapPriority;
      nextStatus: RoadmapStatus;
    }) =>
      saveRoadmapTaskClient(user, {
        taskId: payload.taskId,
        phaseId: payload.phaseId,
        title: payload.title,
        description: payload.description,
        departmentId: payload.departmentId,
        priority: payload.priority,
        status: payload.nextStatus,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-roadmap"] });
      toast.success("Task milestone status updated.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed."),
  });

  const savePhaseMutation = useMutation({
    mutationFn: () =>
      saveRoadmapPhaseClient(user, {
        title: phaseTitle,
        summary: "Custom project roadmap phase",
        status: Number(phaseProgress) >= 100 ? "completed" : "in_progress",
        targetWindow: phaseWindow,
        progressPercent: Number(phaseProgress) || 0,
      }),
    onSuccess: () => {
      setPhaseTitle("");
      queryClient.invalidateQueries({ queryKey: ["pt-roadmap"] });
      toast.success("Roadmap phase saved.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Phase save failed."),
  });

  const commentMutation = useMutation({
    mutationFn: ({ taskId, body }: { taskId: string; body: string }) =>
      addRoadmapTaskCommentClient(user, taskId, body),
    onSuccess: (_res, vars) => {
      setCommentInputs((prev) => ({ ...prev, [vars.taskId]: "" }));
      queryClient.invalidateQueries({ queryKey: ["pt-roadmap"] });
      toast.success("Comment posted.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Comment failed."),
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (taskId: string) => deleteRoadmapTaskClient(user, taskId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pt-roadmap"] });
      toast.success("Task removed.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed."),
  });

  if (isLoading) return <Skeleton className="h-96 rounded-xl bg-white/[0.04]" />;
  if (isError || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error instanceof Error ? error.message : "Failed to load Project Roadmap."}
      </div>
    );
  }

  const { phases, tasks, departments, assignees } = data;
  const chartData = phases.map((p) => ({
    name: p.title.split(":")[0] || p.phaseId,
    progress: p.progressPercent,
  }));

  const statusCols: RoadmapStatus[] = ["pending", "in_progress", "completed", "delayed"];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Free City Project Roadmap & Milestones
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Multi-phase execution tracker across Timeline, Kanban Board, Task List, and Schedule
          Calendar views.
        </p>
      </div>

      {/* Phase Completion Chart + Quick Phase Adder */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#0d0a17] p-5">
          <h2 className="text-sm font-semibold text-white mb-3">Phase Completion Progress (%)</h2>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0d0a17",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: "8px",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="progress" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {canManage && (
          <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-white">Add Roadmap Phase</h2>
            <div>
              <Label className="text-xs text-slate-300">Phase Title</Label>
              <Input
                value={phaseTitle}
                onChange={(e) => setPhaseTitle(e.target.value)}
                placeholder="Phase 7: Mobile Companion"
                className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs text-slate-300">Window</Label>
                <Input
                  value={phaseWindow}
                  onChange={(e) => setPhaseWindow(e.target.value)}
                  className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-300">Progress %</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={phaseProgress}
                  onChange={(e) => setPhaseProgress(e.target.value)}
                  className="mt-1 h-9 border-white/10 bg-white/[0.04] text-sm text-white"
                />
              </div>
            </div>
            <Button
              type="button"
              onClick={() => savePhaseMutation.mutate()}
              disabled={savePhaseMutation.isPending}
              className="w-full bg-violet-600 text-white hover:bg-violet-500"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Save Phase
            </Button>
          </div>
        )}
      </div>

      {/* Create Task Bar */}
      {canManage && (
        <div className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Create Milestone Task</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title..."
              className="h-9 border-white/10 bg-white/[0.04] text-sm text-white"
            />
            <Select value={phaseId} onValueChange={setPhaseId}>
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue placeholder="Phase" />
              </SelectTrigger>
              <SelectContent>
                {phases.map((p) => (
                  <SelectItem key={p.phaseId} value={p.phaseId}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue placeholder="Department" />
              </SelectTrigger>
              <SelectContent>
                {departments.map((d) => (
                  <SelectItem key={d.departmentId} value={d.departmentId}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={assigneeUid} onValueChange={setAssigneeUid}>
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue placeholder="Assign Member" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned">Unassigned</SelectItem>
                {assignees.map((a) => (
                  <SelectItem key={a.uid} value={a.uid}>
                    {a.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={priority} onValueChange={(v) => setPriority(v as RoadmapPriority)}>
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low Priority</SelectItem>
                <SelectItem value="medium">Medium Priority</SelectItem>
                <SelectItem value="high">High Priority</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => setStatus(v as RoadmapStatus)}>
              <SelectTrigger className="h-9 border-white/10 bg-white/[0.04] text-xs text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="delayed">Delayed</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="h-9 border-white/10 bg-white/[0.04] text-xs text-white"
            />
            <Button
              type="button"
              onClick={() => createTaskMutation.mutate()}
              disabled={createTaskMutation.isPending}
              className="h-9 bg-violet-600 text-white hover:bg-violet-500"
            >
              Add Roadmap Task
            </Button>
          </div>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Deliverables, technical scope, or acceptance criteria..."
            className="min-h-[60px] border-white/10 bg-white/[0.04] text-xs text-white"
          />
        </div>
      )}

      {/* Multi-View Tabs */}
      <Tabs value={viewMode} onValueChange={setViewMode} className="space-y-4">
        <TabsList className="bg-[#0d0a17] border border-white/10 p-1">
          <TabsTrigger value="timeline" className="text-xs">
            <Map className="mr-1.5 h-3.5 w-3.5" />
            Timeline
          </TabsTrigger>
          <TabsTrigger value="kanban" className="text-xs">
            <Kanban className="mr-1.5 h-3.5 w-3.5" />
            Kanban
          </TabsTrigger>
          <TabsTrigger value="list" className="text-xs">
            <CheckSquare className="mr-1.5 h-3.5 w-3.5" />
            Task List
          </TabsTrigger>
          <TabsTrigger value="calendar" className="text-xs">
            <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
            Calendar
          </TabsTrigger>
        </TabsList>

        <TabsContent value="timeline" className="space-y-3">
          {phases.map((p) => {
            const pTasks = tasks.filter((t) => t.phaseId === p.phaseId);
            return (
              <div
                key={p.phaseId}
                className="rounded-xl border border-white/10 bg-[#0d0a17] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{p.title}</div>
                    <div className="text-xs text-slate-400">{p.summary}</div>
                  </div>
                  <div className="text-right text-xs">
                    <span className="font-mono font-bold text-amber-300 tabular-nums">
                      {p.progressPercent}%
                    </span>
                    <span className="ml-2 text-slate-400">({p.targetWindow})</span>
                  </div>
                </div>
                {pTasks.length > 0 && (
                  <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                    {pTasks.map((t) => (
                      <span
                        key={t.taskId}
                        className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs text-slate-200"
                      >
                        {t.title} · <strong className="text-violet-300">{t.status}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </TabsContent>

        <TabsContent value="kanban" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {statusCols.map((colStatus) => {
            const colTasks = tasks.filter((t) => t.status === colStatus);
            return (
              <div
                key={colStatus}
                className="rounded-xl border border-white/10 bg-[#0d0a17] p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300">
                  <span>{colStatus.replace("_", " ")}</span>
                  <span className="font-mono text-slate-400">{colTasks.length}</span>
                </div>
                {colTasks.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center">No tasks</div>
                ) : (
                  colTasks.map((t) => (
                    <div
                      key={t.taskId}
                      className="rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-2 text-xs"
                    >
                      <div className="font-semibold text-white">{t.title}</div>
                      {t.description && (
                        <p className="text-slate-400 line-clamp-2">{t.description}</p>
                      )}
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>{t.priority.toUpperCase()}</span>
                        <span>{t.assigneeName || t.departmentId}</span>
                      </div>
                      {canManage && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {statusCols
                            .filter((s) => s !== colStatus)
                            .map((nextS) => (
                              <button
                                key={nextS}
                                type="button"
                                onClick={() =>
                                  moveTaskStatusMutation.mutate({
                                    taskId: t.taskId,
                                    phaseId: t.phaseId,
                                    title: t.title,
                                    description: t.description,
                                    departmentId: t.departmentId,
                                    priority: t.priority,
                                    nextStatus: nextS,
                                  })
                                }
                                className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                              >
                                → {nextS.replace("_", " ")}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </TabsContent>

        <TabsContent
          value="list"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5 space-y-3"
        >
          {tasks.length === 0 ? (
            <p className="text-xs text-slate-400">No roadmap tasks created yet.</p>
          ) : (
            tasks.map((t) => (
              <div
                key={t.taskId}
                className="rounded-lg border border-white/10 bg-white/[0.02] p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-white">{t.title}</span>
                    <span className="ml-2 text-slate-400">
                      ({t.departmentId} · {t.priority})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-amber-300">{t.status}</span>
                    {canManage && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-rose-400 hover:bg-rose-500/15"
                        onClick={() => deleteTaskMutation.mutate(t.taskId)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                {t.description && <p className="text-slate-400">{t.description}</p>}
                <div className="flex gap-2 pt-1">
                  <Input
                    value={commentInputs[t.taskId] ?? ""}
                    onChange={(e) =>
                      setCommentInputs((p) => ({ ...p, [t.taskId]: e.target.value }))
                    }
                    placeholder="Add team discussion comment..."
                    className="h-8 border-white/10 bg-white/[0.04] text-xs text-white"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs shrink-0"
                    onClick={() =>
                      commentMutation.mutate({
                        taskId: t.taskId,
                        body: commentInputs[t.taskId] ?? "",
                      })
                    }
                  >
                    <MessageSquarePlus className="mr-1 h-3.5 w-3.5" /> Comment
                  </Button>
                </div>
                {t.comments.length > 0 && (
                  <div className="pl-3 border-l border-white/10 space-y-1 text-[11px] text-slate-400">
                    {t.comments.map((c) => (
                      <div key={c.commentId}>
                        <strong className="text-slate-200">{c.authorName}:</strong> {c.body}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </TabsContent>

        <TabsContent
          value="calendar"
          className="rounded-xl border border-white/10 bg-[#0d0a17] p-5"
        >
          <h2 className="text-sm font-semibold text-white mb-3">Scheduled Milestone Dates</h2>
          {tasks.filter((t) => t.dueDate).length === 0 ? (
            <p className="text-xs text-slate-400">
              Assign a due date when creating or updating a task to track target delivery dates
              here.
            </p>
          ) : (
            <div className="divide-y divide-white/10 text-xs">
              {tasks
                .filter((t) => t.dueDate)
                .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""))
                .map((t) => (
                  <div key={t.taskId} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-white">{t.title}</span>
                    <span className="font-mono text-amber-300 tabular-nums">{t.dueDate}</span>
                  </div>
                ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
