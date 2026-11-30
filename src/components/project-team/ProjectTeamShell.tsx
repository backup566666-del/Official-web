import type { User } from "firebase/auth";
import { signOut } from "firebase/auth";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  Crown,
  ExternalLink,
  FileText,
  Gamepad2,
  History,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  Map,
  Menu,
  Package,
  Paintbrush,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { auth } from "@/lib/firebase";
import {
  PROJECT_TEAM_SECTIONS,
  type ProjectTeamCallerContext,
  type ProjectTeamSectionGroup,
  type ProjectTeamSectionId,
} from "@/lib/project-team";

const SECTION_ICONS: Record<ProjectTeamSectionId, LucideIcon> = {
  overview: LayoutDashboard,
  bank: Landmark,
  roadmap: Map,
  customization: Paintbrush,
  team: UsersRound,
  roles: UserCheck,
  products: Package,
  community: Users,
  game_ops: Gamepad2,
  support: LifeBuoy,
  communications: Mail,
  accounts: ShieldCheck,
  team_history: History,
  financial_reports: BarChart3,
  security_logs: Activity,
  documents: FileText,
  settings: Settings,
};

const GROUPS: ProjectTeamSectionGroup[] = ["WORKSPACE", "OPERATIONS", "RECORDS AND CONTROL"];

type Props = {
  user: User;
  caller: ProjectTeamCallerContext;
  activeSection: ProjectTeamSectionId;
  onSelectSection: (section: ProjectTeamSectionId) => void;
  children: ReactNode;
};

export function ProjectTeamShell({
  user,
  caller,
  activeSection,
  onSelectSection,
  children,
}: Props) {
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navQuery, setNavQuery] = useState("");

  const visibleSet = useMemo(() => new Set(caller.visibleSections), [caller.visibleSections]);

  const groupedSections = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    return GROUPS.map((group) => {
      const items = PROJECT_TEAM_SECTIONS.filter(
        (sec) =>
          sec.group === group &&
          visibleSet.has(sec.id) &&
          (!q || sec.label.toLowerCase().includes(q) || sec.shortLabel.toLowerCase().includes(q)),
      );
      return { group, items };
    }).filter((g) => g.items.length > 0);
  }, [navQuery, visibleSet]);

  const currentSectionMeta =
    PROJECT_TEAM_SECTIONS.find((s) => s.id === activeSection) ?? PROJECT_TEAM_SECTIONS[0]!;

  const initials = (caller.displayName || caller.email || "FC").slice(0, 2).toUpperCase();

  const handleSelect = (id: ProjectTeamSectionId) => {
    onSelectSection(id);
    setMobileOpen(false);
  };

  const handleSignOut = async () => {
    await signOut(auth);
    await navigate({ to: "/login", search: { workspace: "project-team" }, replace: true });
  };

  const SidebarInner = (
    <div className="flex h-full flex-col bg-[#080610] text-slate-100">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/35 bg-gradient-to-br from-violet-600/35 via-indigo-600/25 to-amber-500/25 text-amber-300">
            <Crown className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold tracking-wide text-white">
              FREE CITY
            </div>
            <div className="truncate text-[11px] font-medium text-violet-300/80">
              Project Team Control Center
            </div>
          </div>
        </div>

        <div className="mt-3 relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Filter workspace sections..."
            className="h-8 border-white/10 bg-white/[0.04] pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus-visible:ring-violet-500"
          />
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groupedSections.map(({ group, items }) => (
          <div key={group}>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-[0.12em] text-slate-500">
              {group}
            </div>
            <div className="space-y-0.5">
              {items.map((sec) => {
                const Icon = SECTION_ICONS[sec.id] ?? LayoutDashboard;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => handleSelect(sec.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? "border border-violet-500/40 bg-violet-600/20 text-white"
                        : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? "text-amber-300" : "text-slate-400"}`}
                    />
                    <span className="truncate">{sec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3 space-y-2.5 bg-[#06040b]">
        <div className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
          <Avatar className="h-8 w-8 shrink-0 border border-white/15">
            <AvatarImage
              src={caller.avatarUrl || user.photoURL || undefined}
              alt={caller.displayName}
            />
            <AvatarFallback className="bg-violet-950 text-xs text-violet-200">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-white">{caller.displayName}</div>
            <div className="truncate text-[11px] text-amber-300/90">
              {caller.isDesignatedOwner ? "Founder / Owner" : caller.roleLabel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="flex-1 h-8 border-white/15 bg-white/[0.03] text-xs text-slate-200 hover:bg-white/[0.08] whitespace-nowrap"
          >
            <Link to="/">
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
              Public Site
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            className="h-8 px-2.5 text-xs text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 whitespace-nowrap shrink-0"
          >
            <LogOut className="mr-1 h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#06040b] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 border-r border-white/10 sticky top-0 h-screen">
        {SidebarInner}
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#080610]/95 backdrop-blur-md">
          <div className="flex h-14 items-center justify-between gap-4 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="lg:hidden h-8 w-8 border-white/15 bg-white/[0.04] text-slate-200"
                    aria-label="Open Project Team Navigation"
                  >
                    <Menu className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[280px] p-0 border-white/10 bg-[#080610]">
                  {SidebarInner}
                </SheetContent>
              </Sheet>

              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="hidden sm:inline">{currentSectionMeta.group}</span>
                  <span className="hidden sm:inline text-slate-600">/</span>
                  <span className="truncate font-semibold text-white">
                    {currentSectionMeta.label}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden md:inline-flex items-center rounded-md border border-violet-400/30 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-200 whitespace-nowrap">
                {caller.isDesignatedOwner
                  ? "Executive Authority · All Departments"
                  : `${caller.roleLabel} · ${caller.financeLevel.replace(/_/g, " ")}`}
              </span>
              <span className="inline-flex items-center rounded-md border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 whitespace-nowrap">
                Private Workspace
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
