import "server-only";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE_MS,
  isAllowedAdmin,
} from "@/lib/admin-session";
import {
  createSessionCookie,
  verifyIdToken,
} from "@/lib/firebase-auth-workers";

export type LoginResult =
  | { ok: true; sessionCookie: string; maxAge: number }
  | { ok: false; error: "forbidden" | "server"; detail?: string };

// Troca o ID token do Firebase Auth por um session cookie httpOnly.
export async function buildAdminSession(idToken: string): Promise<LoginResult> {
  try {
    if (!idToken || typeof idToken !== "string") {
      return { ok: false, error: "server", detail: "id-token-ausente" };
    }

    const decoded = await verifyIdToken(idToken);

    if (!isAllowedAdmin(decoded.email)) {
      return {
        ok: false,
        error: "forbidden",
        detail: decoded.email ? "email-nao-autorizado" : "token-sem-email",
      };
    }

    // Só aceita login recente (recomendação do Firebase para session cookies).
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
      return { ok: false, error: "server", detail: "login-expirado" };
    }

    const sessionCookie = await createSessionCookie(idToken, ADMIN_SESSION_MAX_AGE_MS);
    return {
      ok: true,
      sessionCookie,
      maxAge: ADMIN_SESSION_MAX_AGE_MS / 1000,
    };
  } catch (error) {
    console.error("[admin] falha no login:", error);
    const detail =
      error instanceof Error ? error.message.slice(0, 180) : "erro-desconhecido";
    return { ok: false, error: "server", detail };
  }
}

export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export { ADMIN_SESSION_COOKIE };
