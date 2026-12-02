// Firebase Web SDK (navegador). A configuração chega do servidor em cada
// pedido — ver lib/firebase-web-config.ts. Não leia NEXT_PUBLIC_ aqui:
// o next build gravaria o valor (vazio, no deploy) dentro do JavaScript.
import { getApp, getApps, initializeApp, type FirebaseOptions } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

export type FirebaseWebConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
};

function init(config: FirebaseWebConfig) {
  if (getApps().length) return getApp();
  const options: FirebaseOptions = {
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    storageBucket: config.storageBucket,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId,
  };
  if (config.measurementId) options.measurementId = config.measurementId;
  return initializeApp(options);
}

export function getClientAuth(config: FirebaseWebConfig) {
  return getAuth(init(config));
}

export function getClientDb(config: FirebaseWebConfig) {
  return getFirestore(init(config));
}
