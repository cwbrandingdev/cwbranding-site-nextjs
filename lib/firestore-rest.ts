// Cliente Firestore via REST para o Worker. Substitui firebase-admin/firestore
// (gRPC/protobuf) que estoura o CPU na subida e quebra com Function().
import "server-only";
import { getFirebaseProjectId, getGoogleAccessToken } from "./google-access-token";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const SERVER_TIMESTAMP = Symbol("serverTimestamp");
const INCREMENT = Symbol("increment");

export const FieldValue = {
  serverTimestamp: () => ({ [SERVER_TIMESTAMP]: true as const }),
  increment: (n: number) => ({ [INCREMENT]: n }),
};

export class Timestamp {
  constructor(
    readonly seconds: number,
    readonly nanoseconds: number,
  ) {}

  static fromDate(date: Date) {
    const ms = date.getTime();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  static fromMillis(ms: number) {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  toDate() {
    return new Date(this.seconds * 1000 + this.nanoseconds / 1e6);
  }

  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  toISOString() {
    return this.toDate().toISOString();
  }
}

function isServerTimestamp(value: unknown): value is { [SERVER_TIMESTAMP]: true } {
  return !!value && typeof value === "object" && SERVER_TIMESTAMP in value;
}

function isIncrement(value: unknown): value is { [INCREMENT]: number } {
  return !!value && typeof value === "object" && INCREMENT in value;
}

function encodeValue(value: unknown): Json {
  if (value === null || value === undefined) return { nullValue: null };
  if (isServerTimestamp(value)) {
    // Não deve chegar aqui: serverTimestamp vira fieldTransform.
    return { timestampValue: new Date().toISOString() };
  }
  if (value instanceof Timestamp) return { timestampValue: value.toISOString() };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") {
    const fields: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || isIncrement(v) || isServerTimestamp(v)) continue;
      fields[k] = encodeValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function decodeValue(value: any): unknown {
  if (!value || typeof value !== "object") return value;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) {
    const date = new Date(value.timestampValue);
    return Timestamp.fromMillis(date.getTime());
  }
  if ("arrayValue" in value) {
    return (value.arrayValue.values ?? []).map(decodeValue);
  }
  if ("mapValue" in value) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value.mapValue.fields ?? {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return value;
}

function decodeFields(fields: Record<string, Json> | undefined) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields ?? {})) out[k] = decodeValue(v);
  return out;
}

function docIdFromName(name: string) {
  return name.split("/").pop() ?? name;
}

export class DocumentSnapshot {
  constructor(
    readonly id: string,
    readonly exists: boolean,
    private readonly dataValue: Record<string, unknown> | null,
  ) {}

  data() {
    return this.dataValue ? { ...this.dataValue } : undefined;
  }

  get(field: string) {
    return this.dataValue?.[field];
  }
}

export class QuerySnapshot {
  constructor(readonly docs: DocumentSnapshot[]) {}
}

export class AggregateQuerySnapshot {
  constructor(private readonly countValue: number) {}
  data() {
    return { count: this.countValue };
  }
}

type WhereOp = "==" | ">" | ">=" | "<" | "<=" | "in";

class Query {
  private filters: { field: string; op: WhereOp; value: unknown }[] = [];
  private order: { field: string; direction: "ASCENDING" | "DESCENDING" }[] = [];
  private limitCount: number | null = null;

  constructor(private readonly collectionId: string) {}

  where(field: string, op: WhereOp, value: unknown) {
    const next = new Query(this.collectionId);
    next.filters = [...this.filters, { field, op, value }];
    next.order = [...this.order];
    next.limitCount = this.limitCount;
    return next;
  }

  orderBy(field: string, direction: "asc" | "desc" = "asc") {
    const next = new Query(this.collectionId);
    next.filters = [...this.filters];
    next.order = [
      ...this.order,
      { field, direction: direction === "desc" ? "DESCENDING" : "ASCENDING" },
    ];
    next.limitCount = this.limitCount;
    return next;
  }

  limit(n: number) {
    const next = new Query(this.collectionId);
    next.filters = [...this.filters];
    next.order = [...this.order];
    next.limitCount = n;
    return next;
  }

  count() {
    return {
      get: async () => {
        const body = {
          structuredAggregationQuery: {
            aggregations: [{ alias: "count", count: {} }],
            structuredQuery: this.toStructuredQuery(),
          },
        };
        const data = await firestoreFetch(
          `:runAggregationQuery`,
          { method: "POST", body: JSON.stringify(body) },
          true,
        );
        const result = Array.isArray(data) ? data[0] : data;
        const count = Number(
          result?.result?.aggregateFields?.count?.integerValue ??
            result?.aggregateFields?.count?.integerValue ??
            0,
        );
        return new AggregateQuerySnapshot(count);
      },
    };
  }

  private toStructuredQuery() {
    const from = [{ collectionId: this.collectionId }];
    const where =
      this.filters.length === 0
        ? undefined
        : this.filters.length === 1
          ? { fieldFilter: toFieldFilter(this.filters[0]) }
          : {
              compositeFilter: {
                op: "AND",
                filters: this.filters.map((f) => ({ fieldFilter: toFieldFilter(f) })),
              },
            };
    return {
      from,
      ...(where ? { where } : {}),
      orderBy: this.order.map((o) => ({
        field: { fieldPath: o.field },
        direction: o.direction,
      })),
      ...(this.limitCount != null ? { limit: this.limitCount } : {}),
    };
  }

  async get() {
    const body = { structuredQuery: this.toStructuredQuery() };
    const data = await firestoreFetch(`:runQuery`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const rows = Array.isArray(data) ? data : [];
    const docs = rows
      .filter((row: any) => row.document)
      .map((row: any) => {
        const id = docIdFromName(row.document.name);
        return new DocumentSnapshot(id, true, decodeFields(row.document.fields));
      });
    return new QuerySnapshot(docs);
  }
}

function toFieldFilter(filter: { field: string; op: WhereOp; value: unknown }) {
  const opMap: Record<WhereOp, string> = {
    "==": "EQUAL",
    ">": "GREATER_THAN",
    ">=": "GREATER_THAN_OR_EQUAL",
    "<": "LESS_THAN",
    "<=": "LESS_THAN_OR_EQUAL",
    in: "IN",
  };
  return {
    field: { fieldPath: filter.field },
    op: opMap[filter.op],
    value:
      filter.op === "in" && Array.isArray(filter.value)
        ? { arrayValue: { values: filter.value.map(encodeValue) } }
        : encodeValue(filter.value instanceof Date ? Timestamp.fromDate(filter.value) : filter.value),
  };
}

export class DocumentReference {
  constructor(
    readonly collectionId: string,
    readonly id: string,
  ) {}

  get path() {
    return `${this.collectionId}/${this.id}`;
  }

  async get() {
    try {
      const data = await firestoreFetch(`/documents/${this.path}`);
      return new DocumentSnapshot(this.id, true, decodeFields(data.fields));
    } catch (error) {
      if (error instanceof FirestoreHttpError && error.status === 404) {
        return new DocumentSnapshot(this.id, false, null);
      }
      throw error;
    }
  }

  async set(data: Record<string, unknown>, options?: { merge?: boolean }) {
    const fields = encodeFields(data);
    const transforms = fieldTransforms(data);
    const writes: unknown[] = [
      options?.merge
        ? {
            update: { name: documentName(this.path), fields },
            updateMask: { fieldPaths: Object.keys(fields) },
          }
        : { update: { name: documentName(this.path), fields } },
    ];
    if (transforms.length) {
      writes.push({
        transform: {
          document: documentName(this.path),
          fieldTransforms: transforms,
        },
      });
    }
    await commitWrites(writes);
  }

  async create(data: Record<string, unknown>) {
    const fields = encodeFields(data);
    const transforms = fieldTransforms(data);
    await firestoreFetch(
      `/documents/${this.collectionId}?documentId=${encodeURIComponent(this.id)}`,
      {
        method: "POST",
        body: JSON.stringify({ fields }),
      },
    );
    if (transforms.length) {
      await commitWrites([
        {
          transform: {
            document: documentName(this.path),
            fieldTransforms: transforms,
          },
        },
      ]);
    }
  }

  async update(data: Record<string, unknown>) {
    const fields = encodeFields(data);
    const transforms = fieldTransforms(data);
    const writes: unknown[] = [];
    if (Object.keys(fields).length) {
      writes.push({
        update: { name: documentName(this.path), fields },
        updateMask: { fieldPaths: Object.keys(fields) },
        currentDocument: { exists: true },
      });
    }
    if (transforms.length) {
      writes.push({
        transform: {
          document: documentName(this.path),
          fieldTransforms: transforms,
        },
      });
    }
    if (!writes.length) return;
    await commitWrites(writes);
  }

  async delete() {
    await firestoreFetch(`/documents/${this.path}`, { method: "DELETE" });
  }
}

class CollectionReference extends Query {
  constructor(readonly id: string) {
    super(id);
  }

  doc(docId?: string) {
    return new DocumentReference(this.id, docId ?? crypto.randomUUID().replace(/-/g, "").slice(0, 20));
  }

  async add(data: Record<string, unknown>) {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
}

function encodeFields(data: Record<string, unknown>) {
  const fields: Record<string, Json> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || isIncrement(v) || isServerTimestamp(v)) continue;
    fields[k] = encodeValue(v);
  }
  return fields;
}

function fieldTransforms(data: Record<string, unknown>) {
  const transforms: any[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (isIncrement(v)) {
      transforms.push({
        fieldPath: k,
        increment: { integerValue: String(v[INCREMENT]) },
      });
    } else if (isServerTimestamp(v)) {
      transforms.push({
        fieldPath: k,
        setToServerValue: "REQUEST_TIME",
      });
    }
  }
  return transforms;
}

function documentName(path: string) {
  return `projects/${getFirebaseProjectId()}/databases/(default)/documents/${path}`;
}

class FirestoreHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function firestoreFetch(
  path: string,
  init: RequestInit = {},
  aggregation = false,
): Promise<any> {
  const projectId = getFirebaseProjectId();
  const token = await getGoogleAccessToken();
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)`;
  const url = path.startsWith(":")
    ? `${base}/documents${path}`
    : path.startsWith("/documents")
      ? `${base}${path}`
      : `${base}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new FirestoreHttpError(
      res.status,
      data?.error?.message || `Firestore HTTP ${res.status}`,
    );
  }
  return data;
}

async function commitWrites(writes: unknown[]) {
  await firestoreFetch(`:commit`, {
    method: "POST",
    body: JSON.stringify({ writes }),
  });
}

class Firestore {
  collection(id: string) {
    return new CollectionReference(id);
  }

  async runTransaction<T>(
    updateFunction: (tx: {
      get: (ref: DocumentReference) => Promise<DocumentSnapshot>;
      set: (ref: DocumentReference, data: Record<string, unknown>) => void;
    }) => Promise<T>,
  ): Promise<T> {
    // Worker: transação otimista simples (read + write), suficiente para rate limit.
    const pending: { ref: DocumentReference; data: Record<string, unknown> }[] = [];
    const tx = {
      get: (ref: DocumentReference) => ref.get(),
      set: (ref: DocumentReference, data: Record<string, unknown>) => {
        pending.push({ ref, data });
      },
    };
    const result = await updateFunction(tx);
    for (const write of pending) await write.ref.set(write.data);
    return result;
  }
}

export const adminDb = () => new Firestore();
