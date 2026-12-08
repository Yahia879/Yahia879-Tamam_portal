import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool, PoolConnection, QueryOptions } from "mysql2/promise";
import type { LogSource } from "../../shared/runtime-log";


type Actor = { userId: number | null; role: string | null; source: LogSource; operation: string };
export const auditActor = new AsyncLocalStorage<Actor>();
export const runtimeRequestContext = new AsyncLocalStorage<{
  requestId: string;
  userAgent?: string;
  actor?: { userId: number; userRole?: string };
}>();

export function clientLogSource(client: unknown): LogSource {
  if (client === "mobile" || client === "web") return client;
  return "backend";
}

// Only write statements need a session context. The SELECT path uses the pool as before.
const writes = /^\s*(?:\/\*[\s\S]*?\*\/\s*)*(insert|update|delete|replace|call|with)\b/i;
function isWrite(query: string | QueryOptions) {
  return writes.test(typeof query === "string" ? query : query.sql ?? "");
}

function execute(client: Pool | PoolConnection, method: "query" | "execute", query: string | QueryOptions, values?: unknown[]) {
  return client[method](typeof query === "string" ? { sql: query } : query, values);
}

export function withAuditContext(pool: Pool): Pool {
  const actors = new WeakMap<object, { value: string | null; ready: Promise<unknown> }>();

  function prepare(connection: PoolConnection) {
    const physical = (connection as PoolConnection & { connection?: object }).connection ?? connection;
    const actor = auditActor.getStore();
    const requestId = runtimeRequestContext.getStore()?.requestId;
    const value = actor || requestId ? JSON.stringify({ ...actor, requestId }) : null;
    const previous = actors.get(physical);
    if (previous?.value === value || (!previous && value === null)) return previous?.ready;

    const ready = connection.query("SET @manara_audit_actor = ?", [value]).catch(error => {
      actors.delete(physical);
      throw error;
    });
    actors.set(physical, { value, ready });
    return ready;
  }

  function scopedConnection(connection: PoolConnection): PoolConnection {
    return new Proxy(connection, {
      get(target, key) {
        if (key === "query" || key === "execute") {
          return async (query: string | QueryOptions, values?: unknown[]) => {
            if (isWrite(query)) await prepare(target);
            return execute(target, key, query, values);
          };
        }
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  return new Proxy(pool, {
    get(target, key) {
      if (key === "getConnection") return async () => scopedConnection(await target.getConnection());
      if (key === "query" || key === "execute") {
        return async (query: string | QueryOptions, values?: unknown[]) => {
          if (!isWrite(query)) return execute(target, key, query, values);
          const connection = await target.getConnection();
          try {
            await prepare(connection);
            return await execute(connection, key, query, values);
          } finally {
            connection.release();
          }
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
