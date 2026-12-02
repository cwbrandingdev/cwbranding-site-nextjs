// Lido no pedido, com as variáveis do Worker. Acesso por nome dinâmico de
// propósito: process.env.NEXT_PUBLIC_* direto é trocado no next build.
import "server-only";
import type { FirebaseWebConfig } from "./firebase-types";

function readEnv(name: string): string | undefined {
  const env = process.env;
  return env[name];
}

function requireEnv(name: string): string {
  const value = readEnv(name);
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

export function getFirebaseWebConfig(): FirebaseWebConfig {
  const measurementId = readEnv("NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID");
  return {
    apiKey: requireEnv("NEXT_PUBLIC_FIREBASE_API_KEY"),
    authDomain: requireEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN"),
    projectId: requireEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID"),
    storageBucket: requireEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: requireEnv("NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID"),
    appId: requireEnv("NEXT_PUBLIC_FIREBASE_APP_ID"),
    ...(measurementId ? { measurementId } : {}),
  };
}
