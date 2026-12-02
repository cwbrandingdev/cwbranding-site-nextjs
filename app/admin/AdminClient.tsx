"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { FirebaseWebConfig } from "@/lib/firebase-types";
import type { Post } from "@/app/blog/types";
import type { Submission } from "./submissions";

function AdminShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top_left,#0A4B48_0%,#04302E_55%,#032826_100%)] px-4 text-sm text-white/70">
      {children}
    </div>
  );
}

// Firebase Web SDK só no cliente — fora do Worker SSR (startup CPU).
const LoginForm = dynamic(
  () => import("./LoginForm").then((m) => ({ default: m.LoginForm })),
  { ssr: false, loading: () => <AdminShell>Carregando…</AdminShell> },
);

const AdminTabs = dynamic(
  () => import("./AdminTabs").then((m) => ({ default: m.AdminTabs })),
  { ssr: false, loading: () => <AdminShell>Carregando painel…</AdminShell> },
);

const AdminPanel = dynamic(
  () => import("./AdminPanel").then((m) => ({ default: m.AdminPanel })),
  { ssr: false },
);

const BlogManager = dynamic(
  () => import("./BlogManager").then((m) => ({ default: m.BlogManager })),
  { ssr: false },
);

export function AdminLoginClient({ firebase }: { firebase: FirebaseWebConfig }) {
  return <LoginForm firebase={firebase} />;
}

export function AdminAuthedClient({
  firebase,
  email,
  submissions,
  posts,
}: {
  firebase: FirebaseWebConfig;
  email: string;
  submissions: Submission[];
  posts: Post[];
}) {
  return (
    <AdminTabs
      firebase={firebase}
      leads={<AdminPanel email={email} initial={submissions} firebase={firebase} />}
      blog={<BlogManager posts={posts} />}
    />
  );
}
