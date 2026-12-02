"use server";

import { cookies } from "next/headers";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE_MS,
  isAllowedAdmin,
  verifyAdminSession,
} from "@/lib/admin-session";
import {
  createCustomToken,
  createSessionCookie,
  revokeRefreshTokens,
  verifyIdToken,
} from "@/lib/firebase-auth-workers";

export type LoginResult =
  | { ok: true }
  | { ok: false; error: "forbidden" | "server"; detail?: string };

// Recebe o ID token do login feito no navegador e cria o session cookie.
export async function createAdminSession(idToken: string): Promise<LoginResult> {
  try {
    const decoded = await verifyIdToken(idToken);

    if (!isAllowedAdmin(decoded.email)) return { ok: false, error: "forbidden" };

    // Só aceita login recente (recomendação do Firebase para session cookies).
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
      return { ok: false, error: "server", detail: "login-expirado" };
    }

    const sessionCookie = await createSessionCookie(idToken, ADMIN_SESSION_MAX_AGE_MS);

    (await cookies()).set(ADMIN_SESSION_COOKIE, sessionCookie, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: ADMIN_SESSION_MAX_AGE_MS / 1000,
    });

    return { ok: true };
  } catch (error) {
    console.error("[admin] falha no login:", error);
    const detail =
      error instanceof Error ? error.message.slice(0, 180) : "erro-desconhecido";
    return { ok: false, error: "server", detail };
  }
}

// Token para o navegador ler contact_submissions em tempo real.
// A claim `admin` é o que firestore.rules exige; só sai daqui com sessão válida.
export async function getRealtimeToken(): Promise<string | null> {
  const session = await verifyAdminSession();
  if (!session) return null;
  try {
    return await createCustomToken(session.uid, { admin: true });
  } catch (error) {
    console.error("[admin] falha ao gerar token de tempo real:", error);
    return null;
  }
}

export async function logoutAdmin() {
  const session = await verifyAdminSession();
  if (session) {
    // Invalida o cookie em qualquer dispositivo, não só neste navegador.
    await revokeRefreshTokens(session.uid).catch(() => {});
  }
  (await cookies()).delete(ADMIN_SESSION_COOKIE);
}
