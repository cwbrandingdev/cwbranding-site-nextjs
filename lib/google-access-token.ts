// JWT da service account → access token OAuth, via fetch (sem https do Node).
import "server-only";
import { SignJWT, importPKCS8 } from "jose";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

export function getFirebaseProjectId() {
  return requireEnv("FIREBASE_PROJECT_ID");
}

export function getServiceAccount() {
  const privateKey = requireEnv("FIREBASE_PRIVATE_KEY")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .trim();
  // Aspas acidentais no painel da Cloudflare quebram o PKCS8.
  const unquoted =
    (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
    (privateKey.startsWith("'") && privateKey.endsWith("'"))
      ? privateKey.slice(1, -1).replace(/\\n/g, "\n")
      : privateKey;
  return {
    projectId: requireEnv("FIREBASE_PROJECT_ID"),
    clientEmail: requireEnv("FIREBASE_CLIENT_EMAIL"),
    privateKey: unquoted,
  };
}

let cached: { value: string; expiresAt: number } | null = null;

export async function getGoogleAccessToken(
  scopes: string[] = [
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/datastore",
    "https://www.googleapis.com/auth/identitytoolkit",
    "https://www.googleapis.com/auth/firebase",
  ],
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.expiresAt > now + 60) return cached.value;

  const { clientEmail, privateKey } = getServiceAccount();
  const key = await importPKCS8(privateKey, "RS256");
  const assertion = await new SignJWT({ scope: scopes.join(" ") })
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
  cached = {
    value: data.access_token,
    expiresAt: now + (data.expires_in ?? 3600),
  };
  return data.access_token;
}
