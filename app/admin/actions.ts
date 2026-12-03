"use server";

import { cookies } from "next/headers";
import {
  ADMIN_SESSION_COOKIE,
  verifyAdminSession,
} from "@/lib/admin-session";
import {
  buildAdminSession,
  sessionCookieOptions,
  type LoginResult as BuildResult,
} from "@/lib/create-admin-session";
import {
  createCustomToken,
  revokeRefreshTokens,
} from "@/lib/firebase-auth-workers";

export type LoginResult =
  | { ok: true }
  | { ok: false; error: "forbidden" | "server"; detail?: string };

// Mantido por compatibilidade; o login do painel usa POST /api/admin/session.
export async function createAdminSession(idToken: string): Promise<LoginResult> {
  const result: BuildResult = await buildAdminSession(idToken);
  if (!result.ok) return result;

  (await cookies()).set(
    ADMIN_SESSION_COOKIE,
    result.sessionCookie,
    sessionCookieOptions(result.maxAge),
  );
  return { ok: true };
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
