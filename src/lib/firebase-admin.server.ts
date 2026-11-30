// Server-only Firebase Auth ID token verifier & Firestore Admin REST client.
// Never import this file from client components.
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "jose";
import { readFileSync } from "node:fs";
import firebaseConfig from "../../firebase-applet-config.json";

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || "(default)";
const FIRESTORE_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type VerifiedFirebaseUser = {
  uid: string;
  email: string;
  emailVerified: boolean;
};

export const DEFAULT_OWNER_UID = "dmwcA0f3bcZ7IAGIYgc9rpKmWi72";
export const DEFAULT_OWNER_EMAIL = "michalmark496@gmail.com";
export const PROJECT_OWNER_EMAIL = "freecitysupportmail@gmail.com";

export function getDesignatedOwnerConfig(): { ownerUid: string; ownerEmail: string } {
  const ownerUid = process.env["FREE_CITY_OWNER_UID"]?.trim() || DEFAULT_OWNER_UID;
  const ownerEmail =
    process.env["FREE_CITY_OWNER_EMAIL"]?.trim().toLowerCase() || DEFAULT_OWNER_EMAIL;
  return { ownerUid, ownerEmail };
}

export function isDesignatedOwnerIdentityRecord(uid: string, email: string): boolean {
  const envUid = process.env["FREE_CITY_OWNER_UID"]?.trim();
  const envEmail = process.env["FREE_CITY_OWNER_EMAIL"]?.trim().toLowerCase();
  const actualUid = uid.trim();
  const actualEmail = email.trim().toLowerCase();

  if (envUid && envEmail) {
    return actualUid === envUid && actualEmail === envEmail;
  }
  if (envEmail) {
    return actualEmail === envEmail;
  }
  if (envUid) {
    return actualUid === envUid;
  }

  return (
    (actualUid === DEFAULT_OWNER_UID && actualEmail === DEFAULT_OWNER_EMAIL) ||
    actualEmail === PROJECT_OWNER_EMAIL
  );
}

export function isServerDesignatedOwner(user: VerifiedFirebaseUser | null | undefined): boolean {
  if (!user || !user.emailVerified) return false;
  return isDesignatedOwnerIdentityRecord(user.uid, user.email);
}

export async function verifyFirebaseIdTokenAllowUnverified(
  authorizationHeader: string | null,
): Promise<VerifiedFirebaseUser | null> {
  if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) return null;
  const token = authorizationHeader.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) return null;

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
      clockTolerance: 30,
    });
    const uid = typeof payload.sub === "string" ? payload.sub : "";
    const email = typeof payload["email"] === "string" ? payload["email"] : "";
    const emailVerified = payload["email_verified"] === true;
    if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return null;
    return { uid, email, emailVerified };
  } catch {
    return null;
  }
}

export async function verifyFirebaseIdToken(
  authorizationHeader: string | null,
): Promise<VerifiedFirebaseUser | null> {
  const verified = await verifyFirebaseIdTokenAllowUnverified(authorizationHeader);
  if (!verified || !verified.emailVerified) return null;
  return verified;
}

type ServiceAccountJson = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

function readServiceAccountFromEnv(): ServiceAccountJson | null {
  const inline = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"]?.trim();
  if (inline) {
    try {
      const parsed = JSON.parse(inline) as Partial<ServiceAccountJson>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, "\n"),
          ...(parsed.token_uri ? { token_uri: parsed.token_uri } : {}),
        };
      }
    } catch {
      console.error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON format.");
    }
  }

  const credPath = process.env["GOOGLE_APPLICATION_CREDENTIALS"]?.trim();
  if (credPath) {
    try {
      const raw = readFileSync(credPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<ServiceAccountJson>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, "\n"),
          ...(parsed.token_uri ? { token_uri: parsed.token_uri } : {}),
        };
      }
    } catch {
      // Ignore unreadable credentials path; fall back to metadata server if available.
    }
  }
  return null;
}

let cachedGoogleToken: { token: string; expiresAtMs: number } | null = null;

async function getGoogleAccessToken(): Promise<string | null> {
  if (cachedGoogleToken && cachedGoogleToken.expiresAtMs - Date.now() > 60_000) {
    return cachedGoogleToken.token;
  }

  const sa = readServiceAccountFromEnv();
  if (sa) {
    const key = await importPKCS8(sa.private_key, "RS256");
    const tokenUri = sa.token_uri || GOOGLE_TOKEN_URL;
    const assertion = await new SignJWT({
      scope: "https://www.googleapis.com/auth/datastore",
    })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(sa.client_email)
      .setSubject(sa.client_email)
      .setAudience(tokenUri)
      .setIssuedAt()
      .setExpirationTime("55m")
      .sign(key);

    const res = await fetch(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.error(`Google OAuth token exchange failed [${res.status}]: ${await res.text()}`);
      return null;
    }

    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) return null;
    cachedGoogleToken = {
      token: body.access_token,
      expiresAtMs: Date.now() + (body.expires_in ?? 3300) * 1000,
    };
    return cachedGoogleToken.token;
  }

  // Fallback: Cloud Run / GCE metadata server Application Default Credentials
  try {
    const res = await fetch(METADATA_TOKEN_URL, {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) return null;
    cachedGoogleToken = {
      token: body.access_token,
      expiresAtMs: Date.now() + (body.expires_in ?? 3000) * 1000,
    };
    return cachedGoogleToken.token;
  } catch {
    return null;
  }
}

let cachedAdcCheck: { ok: boolean; checkedAtMs: number } | null = null;

export async function isFirestoreAdminConfigured(): Promise<boolean> {
  if (readServiceAccountFromEnv()) return true;
  if (cachedAdcCheck && Date.now() - cachedAdcCheck.checkedAtMs < 60_000) {
    return cachedAdcCheck.ok;
  }
  const token = await getGoogleAccessToken();
  if (!token) {
    cachedAdcCheck = { ok: false, checkedAtMs: Date.now() };
    return false;
  }
  try {
    const res = await fetch(`${FIRESTORE_DOCUMENTS_BASE}/discordConnections/adc-health-probe`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    const ok = res.ok || res.status === 404;
    cachedAdcCheck = { ok, checkedAtMs: Date.now() };
    return ok;
  } catch {
    cachedAdcCheck = { ok: false, checkedAtMs: Date.now() };
    return false;
  }
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

const ISO_TIMESTAMP_FIELDS = new Set([
  "createdAt",
  "updatedAt",
  "connectedAt",
  "guildCheckedAt",
  "botSyncedAt",
  "verifiedAt",
  "processedAt",
  "startsAt",
  "expiresAt",
  "lastRequestAt",
  "deliveryDeadline",
  "deliveredAt",
  "emailSentAt",
  "discordDmSentAt",
  "deliveryConfirmationDmSentAt",
  "refundedAt",
  "assignedAt",
  "performedAt",
  "issuedAt",
  "appointedAt",
  "lastLoginAt",
  "suspendedUntil",
  "reviewedAt",
  "resolvedAt",
  "sentAt",
  "citizenVerifiedAt",
  "lastActiveAt",
  "amendedAt",
  "occurredAt",
  "firstApprovedAt",
  "secondApprovedAt",
  "completedAt",
  "publishedAt",
]);

function encodeValue(key: string, value: unknown): FirestoreValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return undefined;
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") {
    if (ISO_TIMESTAMP_FIELDS.has(key) && !Number.isNaN(Date.parse(value))) {
      return { timestampValue: new Date(value).toISOString() };
    }
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    const values = value
      .map((item) => encodeValue("", item))
      .filter((item): item is FirestoreValue => item !== undefined);
    return { arrayValue: { values } };
  }
  if (typeof value === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const encoded = encodeValue(k, v);
      if (encoded !== undefined) fields[k] = encoded;
    }
    return { mapValue: { fields } };
  }
  return undefined;
}

function decodeValue(v: FirestoreValue): unknown {
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in v) {
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(v.mapValue.fields ?? {})) {
      out[k] = decodeValue(child);
    }
    return out;
  }
  return undefined;
}

function encodeDocFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(data)) {
    const encoded = encodeValue(key, value);
    if (encoded !== undefined) fields[key] = encoded;
  }
  return fields;
}

function decodeDocFields<T extends Record<string, unknown>>(
  fields?: Record<string, FirestoreValue>,
): T {
  const out: Record<string, unknown> = {};
  if (!fields) return out as T;
  for (const [key, value] of Object.entries(fields)) {
    out[key] = decodeValue(value);
  }
  return out as T;
}

async function requireGoogleAccessToken(): Promise<string> {
  const token = await getGoogleAccessToken();
  if (!token) {
    throw new Error(
      "Server Firestore credentials are not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON on the backend or run on Google Cloud with Firestore access.",
    );
  }
  return token;
}

function formatFirestoreAdminError(op: string, status: number, bodyText: string): Error {
  if (status === 401 || status === 403) {
    return new Error(
      `Firestore ${op} denied [${status}]: the server runtime does not have Admin permissions for project ${PROJECT_ID}. Set FIREBASE_SERVICE_ACCOUNT_JSON on the server.`,
    );
  }
  return new Error(`Firestore ${op} failed [${status}]: ${bodyText}`);
}

export async function firestoreGetDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
): Promise<T | null> {
  const token = await requireGoogleAccessToken();
  const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw formatFirestoreAdminError("read", res.status, await res.text());
  }
  const body = (await res.json()) as { fields?: Record<string, FirestoreValue> };
  return decodeDocFields<T>(body.fields);
}

export async function firestoreSetDoc(
  collection: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const token = await requireGoogleAccessToken();
  const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: encodeDocFields(data) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw formatFirestoreAdminError("write", res.status, await res.text());
  }
}

export async function firestoreDeleteDoc(collection: string, docId: string): Promise<void> {
  const token = await requireGoogleAccessToken();
  const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return;
  if (!res.ok) {
    throw formatFirestoreAdminError("delete", res.status, await res.text());
  }
}

export async function firestoreQueryByField<T extends Record<string, unknown>>(
  collectionId: string,
  fieldPath: string,
  value: string | boolean,
  limit = 20,
): Promise<Array<T & { id: string }>> {
  const token = await requireGoogleAccessToken();
  const url = `${FIRESTORE_DOCUMENTS_BASE}:runQuery`;
  const restVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: restVal,
          },
        },
        limit,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw formatFirestoreAdminError("query", res.status, await res.text());
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  return rows
    .filter((row) => Boolean(row.document?.fields))
    .map((row) => {
      const fullName = row.document?.name ?? "";
      const id = fullName.split("/").pop() ?? "";
      return { id, ...decodeDocFields<T>(row.document?.fields) };
    });
}

// Strict caller-scoped Firestore REST reads using the member's own verified Firebase ID token
// (enforces firestore.rules ownership even when Admin SDK credentials are not present in local dev).
export async function firestoreGetDocWithUserToken<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  userIdToken: string | null,
): Promise<T | null> {
  const apiKey = encodeURIComponent(firebaseConfig.apiKey);
  const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}?key=${apiKey}`;
  const headers: Record<string, string> = {};
  if (userIdToken) headers["Authorization"] = `Bearer ${userIdToken}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) {
    throw new Error(`Firestore read failed [${res.status}].`);
  }
  const body = (await res.json()) as { fields?: Record<string, FirestoreValue> };
  return decodeDocFields<T>(body.fields);
}

export async function firestoreQueryByFieldWithUserToken<T extends Record<string, unknown>>(
  collectionId: string,
  fieldPath: string,
  value: string | boolean,
  userIdToken: string | null,
  limit = 20,
): Promise<Array<T & { id: string }>> {
  const apiKey = encodeURIComponent(firebaseConfig.apiKey);
  const url = `${FIRESTORE_DOCUMENTS_BASE}:runQuery?key=${apiKey}`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (userIdToken) headers["Authorization"] = `Bearer ${userIdToken}`;
  const restVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: restVal,
          },
        },
        limit,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 403 || res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`Firestore query failed [${res.status}].`);
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  return rows
    .filter((row) => Boolean(row.document?.fields))
    .map((row) => {
      const fullName = row.document?.name ?? "";
      const id = fullName.split("/").pop() ?? "";
      return { id, ...decodeDocFields<T>(row.document?.fields) };
    });
}

export async function firestoreListDocs<T extends Record<string, unknown>>(
  collectionId: string,
  pageSize = 50,
): Promise<Array<T & { id: string }>> {
  const token = await requireGoogleAccessToken();
  const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodeURIComponent(collectionId)}?pageSize=${Math.min(Math.max(1, pageSize), 200)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw formatFirestoreAdminError("list", res.status, await res.text());
  }
  const body = (await res.json()) as {
    documents?: Array<{ name?: string; fields?: Record<string, FirestoreValue> }>;
  };
  return (body.documents ?? [])
    .filter((docItem) => Boolean(docItem.fields))
    .map((docItem) => {
      const fullName = docItem.name ?? "";
      const id = fullName.split("/").pop() ?? "";
      return { id, ...decodeDocFields<T>(docItem.fields) };
    });
}

export async function isServerAuthorizedAdmin(
  user: VerifiedFirebaseUser | null | undefined,
): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (isServerDesignatedOwner(user)) return true;
  if (!(await isFirestoreAdminConfigured())) return false;
  try {
    const rosterDoc = await firestoreGetDoc<{ role?: unknown; status?: unknown }>(
      "adminRoster",
      user.uid,
    );
    if (rosterDoc) {
      if (rosterDoc.status !== "active") return false;
      return rosterDoc.role === "founder" || rosterDoc.role === "head_administrator";
    }
    const adminDoc = await firestoreGetDoc<{ email?: unknown }>("admins", user.uid);
    if (adminDoc) return true;
    const profileDoc = await firestoreGetDoc<{ role?: unknown }>("users", user.uid);
    return profileDoc?.role === "administrator";
  } catch {
    return false;
  }
}

export async function firestoreFindConnectionByDiscordUserId(
  discordUserId: string,
): Promise<{ userId: string } | null> {
  const rows = await firestoreQueryByField<{ userId?: unknown }>(
    "discordConnections",
    "discordUserId",
    discordUserId,
    1,
  );
  const first = rows[0];
  return first && typeof first.userId === "string" ? { userId: first.userId } : null;
}

export async function firestoreIncrementCounter(counterId: string): Promise<number> {
  const token = await requireGoogleAccessToken();
  const docUrl = `${FIRESTORE_DOCUMENTS_BASE}/counters/${encodeURIComponent(counterId)}`;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const getRes = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });

    if (getRes.status === 404) {
      const nextVal = 1;
      const nowIso = new Date().toISOString();
      const createUrl = `${docUrl}?currentDocument.exists=false`;
      const createRes = await fetch(createUrl, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fields: encodeDocFields({ value: nextVal, updatedAt: nowIso }),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (createRes.ok) return nextVal;
      if (createRes.status === 409 || createRes.status === 412) continue;
      throw formatFirestoreAdminError("counter create", createRes.status, await createRes.text());
    }

    if (!getRes.ok) {
      throw formatFirestoreAdminError("counter read", getRes.status, await getRes.text());
    }

    const body = (await getRes.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreValue>;
    };
    const decoded = decodeDocFields<{ value?: unknown }>(body.fields);
    const current =
      typeof decoded.value === "number" && Number.isFinite(decoded.value) && decoded.value >= 0
        ? Math.floor(decoded.value)
        : 0;
    const nextVal = current + 1;
    const nowIso = new Date().toISOString();

    const precondition = body.updateTime
      ? `?currentDocument.updateTime=${encodeURIComponent(body.updateTime)}`
      : "";
    const patchRes = await fetch(`${docUrl}${precondition}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fields: encodeDocFields({ value: nextVal, updatedAt: nowIso }),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (patchRes.ok) return nextVal;
    if (patchRes.status === 409 || patchRes.status === 412) continue;
    throw formatFirestoreAdminError("counter update", patchRes.status, await patchRes.text());
  }

  throw new Error(`Firestore counter "${counterId}" failed after optimistic concurrency retries.`);
}
