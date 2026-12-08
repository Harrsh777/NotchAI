import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { config } from "./config.js";
import { doc } from "./db.js";

/**
 * A tiny table abstraction shared by NotchShare and NotchMail: items addressed by (pk, sk), conditional writes,
 * and an optional "due" index used by the cleanup worker. DynamoDB in AWS; an in-memory twin for local
 * development and tests, so the same service code runs against both.
 */

export interface Item {
  pk: string;
  sk: string;
  [k: string]: any;
}

export interface Cond {
  attr: string;
  op: "eq" | "ne" | "lt" | "exists" | "notExists";
  value?: unknown;
}

export interface Change {
  set?: Record<string, unknown>;
  remove?: string[];
  add?: Record<string, number>;
}

export interface Table {
  get(pk: string, sk: string): Promise<Item | null>;
  /** Returns false when a condition failed. */
  put(item: Item, conds?: Cond[]): Promise<boolean>;
  /** Updates an existing item. Returns the new item, or null when it doesn't exist or a condition failed. */
  update(pk: string, sk: string, change: Change, conds?: Cond[]): Promise<Item | null>;
  query(pk: string, skPrefix?: string): Promise<Item[]>;
  /** Items scheduled (via dueAttrs) at or before `upTo`. */
  due(upTo: number, limit?: number): Promise<Item[]>;
  delete(pk: string, sk: string): Promise<void>;
}

export const DUE_PK = "DUE";
const pad = (ms: number) => String(Math.max(0, Math.floor(ms))).padStart(15, "0");
/** Attributes that put an item into the due index (spread them into `set`). */
export const dueAttrs = (atMs: number, tie = "") => ({ gsi1pk: DUE_PK, gsi1sk: `${pad(atMs)}#${tie}` });
export const NOT_DUE = ["gsi1pk", "gsi1sk"];

// ---------- DynamoDB ----------

function condExpr(conds: Cond[] | undefined, names: Record<string, string>, values: Record<string, unknown>, base?: string) {
  const parts: string[] = base ? [base] : [];
  (conds ?? []).forEach((c, i) => {
    names[`#c${i}`] = c.attr;
    const v = `:c${i}`;
    switch (c.op) {
      case "exists": parts.push(`attribute_exists(#c${i})`); break;
      case "notExists": parts.push(`attribute_not_exists(#c${i})`); break;
      case "eq": values[v] = c.value; parts.push(`#c${i} = ${v}`); break;
      case "ne": values[v] = c.value; parts.push(`#c${i} <> ${v}`); break;
      case "lt": values[v] = c.value; parts.push(`#c${i} < ${v}`); break;
    }
  });
  return parts.length ? parts.join(" AND ") : undefined;
}

export class DynamoTable implements Table {
  constructor(private name: string) {}

  async get(pk: string, sk: string) {
    const out = await doc.send(new GetCommand({ TableName: this.name, Key: { pk, sk }, ConsistentRead: true }));
    return (out.Item as Item | undefined) ?? null;
  }

  async put(item: Item, conds?: Cond[]) {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    const expr = condExpr(conds, names, values);
    try {
      await doc.send(
        new PutCommand({
          TableName: this.name,
          Item: item,
          ...(expr ? { ConditionExpression: expr, ExpressionAttributeNames: names, ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}) } : {}),
        }),
      );
      return true;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return false;
      throw err;
    }
  }

  async update(pk: string, sk: string, change: Change, conds?: Cond[]) {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    const sets: string[] = [];
    const removes: string[] = [];
    const adds: string[] = [];
    Object.entries(change.set ?? {}).forEach(([k, v], i) => {
      if (v === undefined) return;
      names[`#s${i}`] = k;
      values[`:s${i}`] = v;
      sets.push(`#s${i} = :s${i}`);
    });
    (change.remove ?? []).forEach((k, i) => {
      names[`#r${i}`] = k;
      removes.push(`#r${i}`);
    });
    Object.entries(change.add ?? {}).forEach(([k, v], i) => {
      names[`#a${i}`] = k;
      values[`:a${i}`] = v;
      adds.push(`#a${i} :a${i}`);
    });
    const update = [sets.length ? `SET ${sets.join(", ")}` : "", removes.length ? `REMOVE ${removes.join(", ")}` : "", adds.length ? `ADD ${adds.join(", ")}` : ""].filter(Boolean).join(" ");
    if (!update) return this.get(pk, sk);
    names["#pk"] = "pk";
    const cond = condExpr(conds, names, values, "attribute_exists(#pk)");
    try {
      const out = await doc.send(
        new UpdateCommand({
          TableName: this.name,
          Key: { pk, sk },
          UpdateExpression: update,
          ConditionExpression: cond,
          ExpressionAttributeNames: names,
          ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
          ReturnValues: "ALL_NEW",
        }),
      );
      return (out.Attributes as Item | undefined) ?? null;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return null;
      throw err;
    }
  }

  async query(pk: string, skPrefix?: string) {
    const items: Item[] = [];
    let key: Record<string, unknown> | undefined;
    do {
      const out = await doc.send(
        new QueryCommand({
          TableName: this.name,
          KeyConditionExpression: skPrefix ? "pk = :pk AND begins_with(sk, :p)" : "pk = :pk",
          ExpressionAttributeValues: skPrefix ? { ":pk": pk, ":p": skPrefix } : { ":pk": pk },
          ExclusiveStartKey: key,
        }),
      );
      items.push(...((out.Items ?? []) as Item[]));
      key = out.LastEvaluatedKey;
    } while (key);
    return items;
  }

  async due(upTo: number, limit = 100) {
    const out = await doc.send(
      new QueryCommand({
        TableName: this.name,
        IndexName: "byDue",
        KeyConditionExpression: "gsi1pk = :p AND gsi1sk <= :t",
        ExpressionAttributeValues: { ":p": DUE_PK, ":t": `${pad(upTo)}#~` },
        Limit: limit,
      }),
    );
    return (out.Items ?? []) as Item[];
  }

  async delete(pk: string, sk: string) {
    await doc.send(new DeleteCommand({ TableName: this.name, Key: { pk, sk } }));
  }
}

// ---------- in-memory ----------

function passes(item: Item | undefined, conds: Cond[] | undefined) {
  for (const c of conds ?? []) {
    const v = item?.[c.attr];
    const ok =
      c.op === "exists" ? v !== undefined
      : c.op === "notExists" ? v === undefined
      : c.op === "eq" ? v === c.value
      : c.op === "ne" ? v !== c.value
      : v !== undefined && Number(v) < Number(c.value);
    if (!ok) return false;
  }
  return true;
}

export class MemoryTable implements Table {
  private rows = new Map<string, Item>();
  private k = (pk: string, sk: string) => `${pk}\u0000${sk}`;

  async get(pk: string, sk: string) {
    const r = this.rows.get(this.k(pk, sk));
    return r ? structuredClone(r) : null;
  }
  async put(item: Item, conds?: Cond[]) {
    if (!passes(this.rows.get(this.k(item.pk, item.sk)), conds)) return false;
    this.rows.set(this.k(item.pk, item.sk), structuredClone(item));
    return true;
  }
  async update(pk: string, sk: string, change: Change, conds?: Cond[]) {
    const cur = this.rows.get(this.k(pk, sk));
    if (!cur || !passes(cur, conds)) return null;
    const next = structuredClone(cur);
    for (const [a, v] of Object.entries(change.set ?? {})) if (v !== undefined) next[a] = structuredClone(v);
    for (const a of change.remove ?? []) delete next[a];
    for (const [a, v] of Object.entries(change.add ?? {})) next[a] = Number(next[a] ?? 0) + v;
    this.rows.set(this.k(pk, sk), next);
    return structuredClone(next);
  }
  async query(pk: string, skPrefix?: string) {
    return [...this.rows.values()].filter((r) => r.pk === pk && (!skPrefix || r.sk.startsWith(skPrefix))).sort((a, b) => a.sk.localeCompare(b.sk)).map((r) => structuredClone(r));
  }
  async due(upTo: number, limit = 100) {
    const max = `${pad(upTo)}#~`;
    return [...this.rows.values()]
      .filter((r) => r.gsi1pk === DUE_PK && String(r.gsi1sk) <= max)
      .sort((a, b) => String(a.gsi1sk).localeCompare(String(b.gsi1sk)))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }
  async delete(pk: string, sk: string) {
    this.rows.delete(this.k(pk, sk));
  }
  clear() {
    this.rows.clear();
  }
}

// ---------- selection ----------

const memoryShare = new MemoryTable();
const memoryMail = new MemoryTable();
let overrides: { share?: Table; mail?: Table } = {};

/** Tests inject their own tables (or reset them). */
export function setTables(t: { share?: Table; mail?: Table }) {
  overrides = t;
}

let dynShare: DynamoTable | null = null;
let dynMail: DynamoTable | null = null;

export function shareTable(): Table {
  if (overrides.share) return overrides.share;
  if (!config.tables.share) return memoryShare;
  return (dynShare ??= new DynamoTable(config.tables.share));
}

export function mailTable(): Table {
  if (overrides.mail) return overrides.mail;
  if (!config.tables.mail) return memoryMail;
  return (dynMail ??= new DynamoTable(config.tables.mail));
}

export function resetMemoryTables() {
  memoryShare.clear();
  memoryMail.clear();
}
