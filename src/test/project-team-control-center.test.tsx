import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import type { User } from "firebase/auth";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROJECT_TEAM_SECTIONS } from "@/lib/project-team";

const memoryCollections = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string): Map<string, Record<string, unknown>> {
  let col = memoryCollections.get(name);
  if (!col) {
    col = new Map();
    memoryCollections.set(name, col);
  }
  return col;
}

const verifyFirebaseIdTokenMock = vi.fn();
const verifyFirebaseIdTokenAllowUnverifiedMock = vi.fn();
let counterSeq = 100;

vi.mock("@/lib/firebase-admin.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/firebase-admin.server")>();
  return {
    ...actual,
    verifyFirebaseIdToken: verifyFirebaseIdTokenMock,
    verifyFirebaseIdTokenAllowUnverified: verifyFirebaseIdTokenAllowUnverifiedMock,
    isFirestoreAdminConfigured: vi.fn().mockResolvedValue(true),
    isServerAuthorizedAdmin: vi.fn().mockResolvedValue(false),
    firestoreGetDoc: vi.fn(async (collection: string, docId: string) => {
      const val = getCol(collection).get(docId);
      return val ? structuredClone(val) : null;
    }),
    firestoreSetDoc: vi.fn(
      async (collection: string, docId: string, data: Record<string, unknown>) => {
        getCol(collection).set(docId, structuredClone(data));
      },
    ),
    firestoreDeleteDoc: vi.fn(async (collection: string, docId: string) => {
      getCol(collection).delete(docId);
    }),
    firestoreQueryByField: vi.fn(
      async (collection: string, fieldPath: string, value: string | boolean) => {
        const out: Array<Record<string, unknown> & { id: string }> = [];
        for (const [id, doc] of getCol(collection).entries()) {
          if (doc[fieldPath] === value) {
            out.push({ id, ...structuredClone(doc) });
          }
        }
        return out;
      },
    ),
    firestoreListDocs: vi.fn(async (collection: string, limit = 100) => {
      const out: Array<Record<string, unknown> & { id: string }> = [];
      for (const [id, doc] of getCol(collection).entries()) {
        out.push({ id, ...structuredClone(doc) });
        if (out.length >= limit) break;
      }
      return out;
    }),
    firestoreIncrementCounter: vi.fn(async () => counterSeq++),
  };
});

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
    useRouterState: ({
      select,
    }: {
      select: (state: { location: { pathname: string } }) => string;
    }) => select({ location: { pathname: "/dashboard" } }),
  };
});

vi.mock("@/lib/firebase", () => ({
  auth: { name: "mock-auth" },
  fetchMemberApplications: vi.fn().mockResolvedValue([]),
  fetchPublishedEvents: vi.fn().mockResolvedValue([]),
  fetchDiscordConnection: vi.fn().mockResolvedValue(null),
  formatFirestoreDate: vi.fn(() => "—"),
}));

const { handleProjectTeamApiRequest } = await import("@/lib/project-team-api.server");
const { handleAdminApiRequest } = await import("@/lib/admin-api.server");
const { resetAdminRuntimeMemoryForTests, seedAdminRuntimeMemberForTests } =
  await import("@/lib/admin.server");
const { resetProjectTeamRuntimeForTests } = await import("@/lib/project-team.server");
const { resetProjectTeamEmailLogsForTests } = await import("@/lib/project-team-emails.server");
const {
  computeFreeCityBankSummary,
  recordPaystackPaymentToLedger,
  recordPaystackRefundToLedger,
  resetFreeCityBankRuntimeForTests,
} = await import("@/lib/free-city-bank.server");
const { resetPaystackRuntimeMemoryForTests } = await import("@/lib/paystack.server");
const { DashboardShell } = await import("@/components/dashboard/DashboardShell");

const FOUNDER_USER = {
  uid: "dmwcA0f3bcZ7IAGIYgc9rpKmWi72",
  email: "michalmark496@gmail.com",
  emailVerified: true,
  name: "Free City Founder",
  picture: null,
};

const FINANCE_MEMBER = {
  uid: "pt-finance-001",
  email: "finance.officer@freecity.org",
  emailVerified: true,
  name: "Clara Vance",
  picture: null,
};

const WEBDEV_MEMBER = {
  uid: "pt-webdev-001",
  email: "webdev.lead@freecity.org",
  emailVerified: true,
  name: "Marcus Sol",
  picture: null,
};

const ADMIN_MEMBER = {
  uid: "admin-panel-001",
  email: "head.admin@freecity.org",
  emailVerified: true,
  name: "Elena Cross",
  picture: null,
};

const CITIZEN_VIP_MEMBER = {
  uid: "citizen-vip-001",
  email: "vip.citizen@freecity.org",
  emailVerified: true,
  name: "Dante Lux",
  picture: null,
};

function makeApiRequest(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {},
): Request {
  const headers = new Headers();
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  return new Request(`https://freecity.org${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

describe("Free City Project Team Control Center — End-to-End 7 Scenarios", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    memoryCollections.clear();
    resetAdminRuntimeMemoryForTests();
    resetProjectTeamRuntimeForTests();
    resetProjectTeamEmailLogsForTests();
    resetFreeCityBankRuntimeForTests();
    resetPaystackRuntimeMemoryForTests();
    counterSeq = 100;

    process.env["RESEND_API_KEY"] = "re_test_key";
    process.env["OFFICIAL_EMAIL_FROM"] = "noreply@freecity.org";

    const usersByToken: Record<string, typeof FOUNDER_USER> = {
      "token-founder": FOUNDER_USER,
      "token-finance": FINANCE_MEMBER,
      "token-webdev": WEBDEV_MEMBER,
      "token-admin": ADMIN_MEMBER,
      "token-citizen": CITIZEN_VIP_MEMBER,
    };

    verifyFirebaseIdTokenMock.mockImplementation(async (authHeader: string | null) => {
      const token = authHeader?.replace(/^Bearer\s+/i, "").trim() ?? "";
      return usersByToken[token] ?? null;
    });
    verifyFirebaseIdTokenAllowUnverifiedMock.mockImplementation(
      async (authHeader: string | null) => {
        const token = authHeader?.replace(/^Bearer\s+/i, "").trim() ?? "";
        return usersByToken[token] ?? null;
      },
    );

    const baseProfiles = [
      { user: FOUNDER_USER, role: "founder" as const },
      { user: FINANCE_MEMBER, role: "member" as const },
      { user: WEBDEV_MEMBER, role: "member" as const },
      { user: ADMIN_MEMBER, role: "member" as const },
      { user: CITIZEN_VIP_MEMBER, role: "member" as const },
    ];
    for (const entry of baseProfiles) {
      seedAdminRuntimeMemberForTests({
        profile: {
          uid: entry.user.uid,
          email: entry.user.email,
          fullName: entry.user.name,
          role: entry.role,
          createdAt: "2026-01-15T00:00:00.000Z",
          updatedAt: "2026-01-15T00:00:00.000Z",
        },
        governance:
          entry.user.uid === CITIZEN_VIP_MEMBER.uid
            ? { citizenStatus: "verified_citizen", memberCategory: "vip_supporter" }
            : { citizenStatus: "none", memberCategory: "website_member" },
      });
    }

    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ id: "resend_msg_001" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("Scenario 1: Grants Founder/Owner full Project Team Control Center access & blocks citizen portal", async () => {
    const sessionRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-founder" }),
    );
    expect(sessionRes?.status).toBe(200);
    const sessionBody = (await sessionRes!.json()) as {
      session: {
        experience: string;
        primaryPath: string;
        canAccessProjectTeam: boolean;
        canAccessCitizenPortal: boolean;
        projectTeamCaller: { visibleSections: string[] };
      };
    };
    expect(sessionBody.session.experience).toBe("founder");
    expect(sessionBody.session.primaryPath).toBe("/project-team");
    expect(sessionBody.session.canAccessProjectTeam).toBe(true);
    expect(sessionBody.session.canAccessCitizenPortal).toBe(false);
    expect(sessionBody.session.projectTeamCaller.visibleSections).toHaveLength(
      PROJECT_TEAM_SECTIONS.length,
    );

    const overviewRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/overview", { token: "token-founder" }),
    );
    expect(overviewRes?.status).toBe(200);
  });

  it("Scenario 2: Enforces scoped Project Team permissions (Finance vs Web Dev) & blocks citizen portal even with VIP", async () => {
    // Appoint Clara as Finance Officer & Marcus (who holds Gold VIP) as Web Dev Manager
    const appointFin = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-founder",
        body: {
          targetIdentifier: FINANCE_MEMBER.email,
          targetWorkspace: "project_team",
          role: "finance_officer",
          departmentId: "finance",
          financeLevel: "finance_officer",
        },
      }),
    );
    expect(appointFin?.status).toBe(200);

    const appointWeb = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-founder",
        body: {
          targetIdentifier: WEBDEV_MEMBER.email,
          targetWorkspace: "project_team",
          role: "web_dev_manager",
          departmentId: "website_development",
          financeLevel: "none",
        },
      }),
    );
    expect(appointWeb?.status).toBe(200);

    // Marcus cannot re-enter citizen portal via Gold VIP secondary status
    const webSessionRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-webdev" }),
    );
    const webSession = (await webSessionRes!.json()) as {
      session: { experience: string; canAccessCitizenPortal: boolean; primaryPath: string };
    };
    expect(webSession.session.experience).toBe("project_team");
    expect(webSession.session.primaryPath).toBe("/project-team");
    expect(webSession.session.canAccessCitizenPortal).toBe(false);

    // Finance Officer can view bank and create expenses, but CANNOT appoint Project Team members or publish site customizations
    const bankRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/bank", { token: "token-finance" }),
    );
    expect(bankRes?.status).toBe(200);

    const expenseRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/bank/expenses", {
        method: "POST",
        token: "token-finance",
        body: {
          title: "Hosting invoice",
          category: "infrastructure",
          amountMinor: 150_000,
          currency: "NGN",
        },
      }),
    );
    expect(expenseRes?.status).toBe(200);

    const finAppointBlocked = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-finance",
        body: {
          targetIdentifier: CITIZEN_VIP_MEMBER.email,
          targetWorkspace: "project_team",
          role: "project_team_member",
        },
      }),
    );
    expect(finAppointBlocked?.status).toBe(403);

    const finCustomizeBlocked = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/customization/publish", {
        method: "POST",
        token: "token-finance",
        body: {},
      }),
    );
    expect(finCustomizeBlocked?.status).toBe(403);

    // Web Dev Manager can edit & publish website customization, but gets 403 on bank endpoints
    const draftRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/customization/draft", {
        method: "PUT",
        token: "token-webdev",
        body: { homepage: { heroSubheadline: "Season Two Live" } },
      }),
    );
    expect(draftRes?.status).toBe(200);

    const pubRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/customization/publish", {
        method: "POST",
        token: "token-webdev",
        body: { summary: "Updated homepage tagline" },
      }),
    );
    expect(pubRes?.status).toBe(200);

    const webBankBlocked = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/bank", { token: "token-webdev" }),
    );
    expect(webBankBlocked?.status).toBe(403);
  });

  it("Scenario 3: Administrator retains Member Portal + Administrator Panel sidebar link & is blocked from Project Team", async () => {
    const appointAdminRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-founder",
        body: {
          targetIdentifier: ADMIN_MEMBER.email,
          targetWorkspace: "admin_panel",
          role: "administrator",
        },
      }),
    );
    expect(appointAdminRes?.status).toBe(200);

    const sessionRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-admin" }),
    );
    const body = (await sessionRes!.json()) as {
      session: {
        experience: string;
        primaryPath: string;
        canAccessCitizenPortal: boolean;
        canAccessAdminPanel: boolean;
        canAccessProjectTeam: boolean;
      };
    };
    expect(body.session.experience).toBe("administrator");
    expect(body.session.primaryPath).toBe("/dashboard");
    expect(body.session.canAccessCitizenPortal).toBe(true);
    expect(body.session.canAccessAdminPanel).toBe(true);
    expect(body.session.canAccessProjectTeam).toBe(false);

    // Blocked from Project Team endpoints
    const ptBlocked = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/overview", { token: "token-admin" }),
    );
    expect(ptBlocked?.status).toBe(403);

    // Render DashboardShell with mocked fetch returning the Administrator workspace session
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/workspace/session")) {
        return new Response(JSON.stringify({ ok: true, session: body.session }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const mockAdminAuthUser = {
      uid: ADMIN_MEMBER.uid,
      email: ADMIN_MEMBER.email,
      emailVerified: true,
      displayName: ADMIN_MEMBER.name,
      photoURL: null,
      getIdToken: async () => "token-admin",
    } as unknown as User;

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DashboardShell user={mockAdminAuthUser}>
          <div>Member Home</div>
        </DashboardShell>
      </QueryClientProvider>,
    );

    const desktopNav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    await waitFor(() => {
      expect(within(desktopNav).getByRole("link", { name: "Administrator Panel" })).toHaveAttribute(
        "href",
        "/admin",
      );
    });
  });

  it("Scenario 4: Regular VIP + Verified Citizen gets zero Admin Panel & zero Project Team privileges", async () => {
    const sessionRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-citizen" }),
    );
    const body = (await sessionRes!.json()) as {
      session: {
        experience: string;
        canAccessCitizenPortal: boolean;
        canAccessAdminPanel: boolean;
        canAccessProjectTeam: boolean;
      };
    };
    expect(body.session.experience).toBe("member");
    expect(body.session.canAccessCitizenPortal).toBe(true);
    expect(body.session.canAccessAdminPanel).toBe(false);
    expect(body.session.canAccessProjectTeam).toBe(false);

    const ptBlocked = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/overview", { token: "token-citizen" }),
    );
    expect(ptBlocked?.status).toBe(403);

    const adminBlocked = await handleAdminApiRequest(
      makeApiRequest("/api/admin/overview", { token: "token-citizen" }),
    );
    expect(adminBlocked?.status).toBe(403);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/workspace/session")) {
        return new Response(JSON.stringify({ ok: true, session: body.session }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const mockCitizenAuthUser = {
      uid: CITIZEN_VIP_MEMBER.uid,
      email: CITIZEN_VIP_MEMBER.email,
      emailVerified: true,
      displayName: CITIZEN_VIP_MEMBER.name,
      photoURL: null,
      getIdToken: async () => "token-citizen",
    } as unknown as User;

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DashboardShell user={mockCitizenAuthUser}>
          <div>Member Home</div>
        </DashboardShell>
      </QueryClientProvider>,
    );

    const desktopNav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    await waitFor(() => {
      expect(within(desktopNav).queryByRole("link", { name: "Administrator Panel" })).toBeNull();
    });
  });

  it("Scenario 5: Removing a Project Team member cleanly restores regular member portal while preserving UID & payment records", async () => {
    getCol("paymentTransactions").set("fc_preserved_001", {
      reference: "fc_preserved_001",
      userId: FINANCE_MEMBER.uid,
      email: FINANCE_MEMBER.email,
      catalogType: "vip_subscription",
      packageId: "vip-gold",
      packageName: "VIP Gold",
      fcAmount: 0,
      currency: "NGN",
      amountMinor: 1_500_000,
      playerIdentifier: FINANCE_MEMBER.uid,
      paymentMethod: "paystack_card_bank",
      provider: "paystack",
      status: "successful",
      deliveryStatus: "delivered",
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:01:00.000Z",
      verifiedAt: "2026-02-01T00:01:00.000Z",
    });

    await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-founder",
        body: {
          targetIdentifier: FINANCE_MEMBER.email,
          targetWorkspace: "project_team",
          role: "finance_officer",
        },
      }),
    );

    const revokeRes = await handleProjectTeamApiRequest(
      makeApiRequest(`/api/project-team/team/members/${FINANCE_MEMBER.uid}`, {
        method: "PATCH",
        token: "token-founder",
        body: { status: "removed" },
      }),
    );
    expect(revokeRes?.status).toBe(200);

    const sessionRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-finance" }),
    );
    const body = (await sessionRes!.json()) as {
      session: {
        experience: string;
        canAccessCitizenPortal: boolean;
        canAccessProjectTeam: boolean;
      };
    };
    expect(body.session.experience).toBe("member");
    expect(body.session.canAccessCitizenPortal).toBe(true);
    expect(body.session.canAccessProjectTeam).toBe(false);

    // Payment & dossier records remain completely preserved
    const dossierRes = await handleProjectTeamApiRequest(
      makeApiRequest(`/api/project-team/accounts/${FINANCE_MEMBER.uid}`, {
        token: "token-founder",
      }),
    );
    expect(dossierRes?.status).toBe(200);
    const dossierData = (await dossierRes!.json()) as {
      dossier: { paymentHistory: { transactions: Array<{ reference: string }> } };
    };
    expect(
      dossierData.dossier.paymentHistory.transactions.some(
        (t) => t.reference === "fc_preserved_001",
      ),
    ).toBe(true);
  });

  it("Scenario 6: Dispatches Welcome to Free City! (deduplicated) and Welcome to the Free City Project Team. with required wording", async () => {
    const sentPayloads: Array<{ to: string[]; subject: string; text: string }> = [];
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) {
        sentPayloads.push(
          JSON.parse(String(init.body)) as { to: string[]; subject: string; text: string },
        );
      }
      return new Response(JSON.stringify({ id: "resend_msg_002" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const welcome1 = await handleProjectTeamApiRequest(
      makeApiRequest("/api/auth/welcome-email", {
        method: "POST",
        token: "token-citizen",
        body: { displayName: CITIZEN_VIP_MEMBER.name },
      }),
    );
    expect(welcome1?.status).toBe(200);
    const w1Body = (await welcome1!.json()) as { deduplicated: boolean };
    expect(w1Body.deduplicated).toBe(false);

    // Repeat call deduplicated — must not re-send email
    const welcome2 = await handleProjectTeamApiRequest(
      makeApiRequest("/api/auth/welcome-email", {
        method: "POST",
        token: "token-citizen",
        body: { displayName: CITIZEN_VIP_MEMBER.name },
      }),
    );
    expect(welcome2?.status).toBe(200);
    const w2Body = (await welcome2!.json()) as { deduplicated: boolean };
    expect(w2Body.deduplicated).toBe(true);

    // Appoint Project Team member and verify appointment email subject & exact required copy
    const appointRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/team/appoint", {
        method: "POST",
        token: "token-founder",
        body: {
          targetIdentifier: WEBDEV_MEMBER.email,
          targetWorkspace: "project_team",
          role: "web_dev_manager",
          departmentId: "website_development",
        },
      }),
    );
    expect(appointRes?.status).toBe(200);

    const welcomeMail = sentPayloads.find((m) => m.subject === "Welcome to Free City!");
    expect(welcomeMail).toBeDefined();
    expect(sentPayloads.filter((m) => m.subject === "Welcome to Free City!")).toHaveLength(1);

    const ptMail = sentPayloads.find((m) => m.subject === "Welcome to the Free City Project Team.");
    expect(ptMail).toBeDefined();
    expect(ptMail!.text).toContain(
      "You have been officially appointed to join the Free City Project Team.",
    );

    const commsRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/communications", { token: "token-founder" }),
    );
    const commsData = (await commsRes!.json()) as {
      automaticEmailLogs: Array<{ subject: string; status: string }>;
    };
    expect(commsData.automaticEmailLogs.some((l) => l.subject === "Welcome to Free City!")).toBe(
      true,
    );
    expect(
      commsData.automaticEmailLogs.some(
        (l) => l.subject === "Welcome to the Free City Project Team.",
      ),
    ).toBe(true);
  });

  it("Scenario 7: Enforces Free City Bank double-entry ledger math & Paystack webhook/verification deduplication", async () => {
    const sampleTx = {
      reference: "fc_bank_ref_001",
      userId: CITIZEN_VIP_MEMBER.uid,
      email: CITIZEN_VIP_MEMBER.email,
      catalogType: "fc_topup" as const,
      packageId: "fc_2000",
      packageName: "2,000 FC Pack",
      fcAmount: 2000,
      currency: "NGN" as const,
      amountMinor: 1_000_000, // ₦10,000
      playerIdentifier: CITIZEN_VIP_MEMBER.uid,
      paymentMethod: "paystack_card_bank" as const,
      provider: "paystack" as const,
      status: "successful" as const,
      deliveryStatus: "delivered" as const,
      createdAt: "2026-03-01T10:00:00.000Z",
      updatedAt: "2026-03-01T10:00:10.000Z",
      verifiedAt: "2026-03-01T10:00:10.000Z",
    };
    getCol("paymentTransactions").set(sampleTx.reference, sampleTx);

    const post1 = await recordPaystackPaymentToLedger({
      transaction: sampleTx,
      gatewayFeeMinor: 25_000,
    });
    const post2 = await recordPaystackPaymentToLedger({
      transaction: sampleTx,
      gatewayFeeMinor: 25_000,
    });
    expect(post1.recorded).toBe(true);
    expect(post2.recorded).toBe(false);

    // Record an expense + approve it via API
    const expCreateRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/bank/expenses", {
        method: "POST",
        token: "token-founder",
        body: {
          title: "Cloud Infrastructure",
          category: "hosting",
          departmentId: "infrastructure_hosting",
          vendorName: "Railway Corp",
          amountMinor: 100_000,
          currency: "NGN",
        },
      }),
    );
    expect(expCreateRes?.status).toBe(200);
    const expCreated = (await expCreateRes!.json()) as { expense: { expenseId: string } };
    const expApproveRes = await handleProjectTeamApiRequest(
      makeApiRequest(`/api/project-team/bank/expenses/${expCreated.expense.expenseId}`, {
        method: "PATCH",
        token: "token-founder",
        body: { decision: "approved" },
      }),
    );
    expect(expApproveRes?.status).toBe(200);

    // Request withdrawal + approve + mark completed via API
    const wdCreateRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/project-team/bank/withdrawals", {
        method: "POST",
        token: "token-founder",
        body: {
          destinationLabel: "Free City Reserve Account",
          accountNote: "Operating Reserve Batch",
          amountMinor: 200_000,
          currency: "NGN",
          reason: "Operations payout",
        },
      }),
    );
    expect(wdCreateRes?.status).toBe(200);
    const wdCreated = (await wdCreateRes!.json()) as { withdrawal: { withdrawalId: string } };

    const wdApproveRes = await handleProjectTeamApiRequest(
      makeApiRequest(`/api/project-team/bank/withdrawals/${wdCreated.withdrawal.withdrawalId}`, {
        method: "PATCH",
        token: "token-founder",
        body: { action: "approve" },
      }),
    );
    expect(wdApproveRes?.status).toBe(200);

    const wdCompleteRes = await handleProjectTeamApiRequest(
      makeApiRequest(`/api/project-team/bank/withdrawals/${wdCreated.withdrawal.withdrawalId}`, {
        method: "PATCH",
        token: "token-founder",
        body: { action: "complete", payoutReference: "PSTK_TRF_001" },
      }),
    );
    expect(wdCompleteRes?.status).toBe(200);

    // Also test idempotent refund ledger posting (partial ₦1,000 refund = 100,000 minor)
    const ref1 = await recordPaystackRefundToLedger({
      transaction: sampleTx,
      refundAmountMinor: 100_000,
      reason: "Partial adjustment",
      actorUid: FOUNDER_USER.uid,
      actorEmail: FOUNDER_USER.email,
    });
    const ref2 = await recordPaystackRefundToLedger({
      transaction: sampleTx,
      refundAmountMinor: 100_000,
      reason: "Duplicate webhook retry",
      actorUid: FOUNDER_USER.uid,
      actorEmail: FOUNDER_USER.email,
    });
    expect(ref1.recorded).toBe(true);
    expect(ref2.recorded).toBe(false);

    const bankResult = await computeFreeCityBankSummary();
    expect(bankResult.summary.grossReceivedMinor).toBe(1_000_000);
    expect(bankResult.summary.totalChargesMinor).toBe(25_000);
    expect(bankResult.summary.totalRefundsMinor).toBe(100_000);
    expect(bankResult.summary.totalExpensesApprovedMinor).toBe(100_000);
    expect(bankResult.summary.totalWithdrawalsCompletedMinor).toBe(200_000);
    expect(bankResult.summary.recordedBalanceMinor).toBe(575_000);
    expect(bankResult.summary.netRevenueMinor).toBe(875_000);
  });

  it("Scenario 8: Recognizes verified Project Owner email, env-only owner email override, and rejects unverified owner access", async () => {
    const { isServerDesignatedOwner } = await import("@/lib/firebase-admin.server");

    expect(
      isServerDesignatedOwner({
        uid: "any-firebase-uid-for-project-owner",
        email: "freecitysupportmail@gmail.com",
        emailVerified: true,
      }),
    ).toBe(true);

    expect(
      isServerDesignatedOwner({
        uid: FOUNDER_USER.uid,
        email: FOUNDER_USER.email,
        emailVerified: true,
      }),
    ).toBe(true);

    expect(
      isServerDesignatedOwner({
        uid: "any-firebase-uid-for-project-owner",
        email: "freecitysupportmail@gmail.com",
        emailVerified: false,
      }),
    ).toBe(false);

    // Env-only email override works independently of DEFAULT_OWNER_UID
    process.env["FREE_CITY_OWNER_EMAIL"] = "custom.founder@freecity.org";
    delete process.env["FREE_CITY_OWNER_UID"];
    expect(
      isServerDesignatedOwner({
        uid: "new-env-owner-uid",
        email: "custom.founder@freecity.org",
        emailVerified: true,
      }),
    ).toBe(true);
    delete process.env["FREE_CITY_OWNER_EMAIL"];

    verifyFirebaseIdTokenAllowUnverifiedMock.mockImplementation(
      async (authHeader: string | null) => {
        const token = authHeader?.replace(/^Bearer\s+/i, "").trim() ?? "";
        if (token === "token-project-owner") {
          return {
            uid: "project-owner-uid-999",
            email: "freecitysupportmail@gmail.com",
            emailVerified: true,
          };
        }
        if (token === "token-unverified-owner") {
          return {
            uid: "project-owner-uid-999",
            email: "freecitysupportmail@gmail.com",
            emailVerified: false,
          };
        }
        return null;
      },
    );
    verifyFirebaseIdTokenMock.mockImplementation(async (authHeader: string | null) => {
      const token = authHeader?.replace(/^Bearer\s+/i, "").trim() ?? "";
      if (token === "token-project-owner") {
        return {
          uid: "project-owner-uid-999",
          email: "freecitysupportmail@gmail.com",
          emailVerified: true,
        };
      }
      return null;
    });

    const verifiedRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-project-owner" }),
    );
    expect(verifiedRes?.status).toBe(200);
    const verifiedBody = (await verifiedRes!.json()) as {
      session: {
        experience: string;
        primaryPath: string;
        canAccessProjectTeam: boolean;
        canAccessCitizenPortal: boolean;
        emailVerified?: boolean;
      };
    };
    expect(verifiedBody.session.experience).toBe("founder");
    expect(verifiedBody.session.primaryPath).toBe("/project-team");
    expect(verifiedBody.session.canAccessProjectTeam).toBe(true);
    expect(verifiedBody.session.canAccessCitizenPortal).toBe(false);
    expect(verifiedBody.session.emailVerified).toBe(true);

    const unverifiedRes = await handleProjectTeamApiRequest(
      makeApiRequest("/api/workspace/session", { token: "token-unverified-owner" }),
    );
    expect(unverifiedRes?.status).toBe(200);
    const unverifiedBody = (await unverifiedRes!.json()) as {
      session: {
        primaryPath: string;
        canAccessProjectTeam: boolean;
        emailVerified?: boolean;
      };
    };
    expect(unverifiedBody.session.primaryPath).toBe("/dashboard");
    expect(unverifiedBody.session.canAccessProjectTeam).toBe(false);
    expect(unverifiedBody.session.emailVerified).toBe(false);
  });
});
