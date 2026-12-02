// Auth do Admin no Cloudflare Worker. O firebase-admin/auth usa https do Node
// e falha aqui; este módulo fala com a API do Google via fetch + Web Crypto.
import "server-only";
import {
  SignJWT,
  createRemoteJWKSet,
  decodeProtectedHeader,
  importPKCS8,
  importX509,
  jwtVerify,
  type JWTPayload,
} from "jose";

const ID_TOKEN_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);

const SESSION_KEYS_URL =
  "https://www.googleapis.com/identitytoolkit/v3/relyingparty/publicKeys";

type ServiceAccount = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

function getServiceAccount(): ServiceAccount {
  return {
    projectId: requireEnv("FIREBASE_PROJECT_ID"),
    clientEmail: requireEnv("FIREBASE_CLIENT_EMAIL"),
    privateKey: requireEnv("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n"),
  };
}

async function getPrivateKey() {
  return importPKCS8(getServiceAccount().privateKey, "RS256");
}

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60) {
    return cachedAccessToken.value;
  }

  const { clientEmail } = getServiceAccount();
  const key = await getPrivateKey();
  const assertion = await new SignJWT({
    scope: [
      "https://www.googleapis.com/auth/cloud-platform",
      "https://www.googleapis.com/auth/identitytoolkit",
      "https://www.googleapis.com/auth/firebase",
    ].join(" "),
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(clientEmail)
    .setSubject(clientEmail)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(
      `Falha ao obter token Google: ${data.error_description || data.error || res.status}`,
    );
  }

  cachedAccessToken = {
    value: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600),
  };
  return data.access_token;
}

export type VerifiedAdminToken = {
  uid: string;
  email?: string;
  auth_time: number;
};

function toVerified(payload: JWTPayload): VerifiedAdminToken {
  const uid = typeof payload.sub === "string" ? payload.sub : null;
  if (!uid) throw new Error("Token sem uid");
  const authTime =
    typeof payload.auth_time === "number"
      ? payload.auth_time
      : typeof payload.iat === "number"
        ? payload.iat
        : 0;
  return {
    uid,
    email: typeof payload.email === "string" ? payload.email : undefined,
    auth_time: authTime,
  };
}

export async function verifyIdToken(idToken: string): Promise<VerifiedAdminToken> {
  const { projectId } = getServiceAccount();
  const { payload } = await jwtVerify(idToken, ID_TOKEN_JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });
  return toVerified(payload);
}

export async function createSessionCookie(
  idToken: string,
  expiresInMs: number,
): Promise<string> {
  const { projectId } = getServiceAccount();
  const accessToken = await getAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}:createSessionCookie`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idToken,
        validDuration: Math.floor(expiresInMs / 1000),
      }),
    },
  );
  const data = (await res.json()) as {
    sessionCookie?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.sessionCookie) {
    throw new Error(data.error?.message || `createSessionCookie HTTP ${res.status}`);
  }
  return data.sessionCookie;
}

export async function verifySessionCookie(
  sessionCookie: string,
): Promise<VerifiedAdminToken> {
  const { projectId } = getServiceAccount();
  const header = decodeProtectedHeader(sessionCookie);
  if (!header.kid) throw new Error("Session cookie sem kid");

  const res = await fetch(SESSION_KEYS_URL);
  if (!res.ok) throw new Error(`Falha ao buscar chaves de sessão: ${res.status}`);
  const certs = (await res.json()) as Record<string, string>;
  const pem = certs[header.kid];
  if (!pem) throw new Error("Chave de sessão desconhecida");

  const key = await importX509(pem, "RS256");
  const { payload } = await jwtVerify(sessionCookie, key, {
    issuer: `https://session.firebase.google.com/${projectId}`,
    audience: projectId,
  });
  return toVerified(payload);
}

export async function createCustomToken(
  uid: string,
  claims: Record<string, unknown> = {},
): Promise<string> {
  const { clientEmail } = getServiceAccount();
  const key = await getPrivateKey();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    uid,
    claims,
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(clientEmail)
    .setSubject(clientEmail)
    .setAudience(
      "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    )
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
}

export async function revokeRefreshTokens(uid: string): Promise<void> {
  const { projectId } = getServiceAccount();
  const accessToken = await getAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        localId: uid,
        validSince: String(Math.floor(Date.now() / 1000)),
      }),
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(data?.error?.message || `revokeRefreshTokens HTTP ${res.status}`);
  }
}
