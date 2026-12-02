// Rota interna. O acesso público é só pelo endereço secreto (ADMIN_PATH),
// reescrito para cá pelo proxy.ts; /admin direto responde 404.
import type { Metadata } from "next";
import { verifyAdminSession } from "@/lib/admin-session";
import { adminDb } from "@/lib/firestore-rest";
import { getAllPosts } from "@/lib/posts";
import { getFirebaseWebConfig } from "@/lib/firebase-web-config";
import { AdminAuthedClient, AdminLoginClient } from "./AdminClient";
import { MAX_ROWS, toSubmission, type Submission } from "./submissions";

export const metadata: Metadata = {
  title: "Painel",
  robots: { index: false, follow: false, nocache: true },
};

// Lista inicial renderizada no servidor; o AdminPanel assume em tempo real.
async function getSubmissions(): Promise<Submission[]> {
  const snap = await adminDb()
    .collection("contact_submissions")
    .orderBy("createdAt", "desc")
    .limit(MAX_ROWS)
    .get();

  return snap.docs.map(toSubmission);
}

export default async function AdminPage() {
  const session = await verifyAdminSession();
  const firebase = getFirebaseWebConfig();
  if (!session) return <AdminLoginClient firebase={firebase} />;

  const [submissions, posts] = await Promise.all([getSubmissions(), getAllPosts()]);

  return (
    <AdminAuthedClient
      firebase={firebase}
      email={session.email}
      submissions={submissions}
      posts={posts}
    />
  );
}
