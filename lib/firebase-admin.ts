// Compat: o painel e as APIs usavam firebase-admin. No Worker isso vira REST.
import "server-only";
export { adminDb, FieldValue, Timestamp } from "./firestore-rest";
