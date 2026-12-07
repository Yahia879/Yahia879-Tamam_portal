# Manara runtime logs

Action and exception logs are enabled at startup on the web, in the Expo app and on the server. Each surface saves its own records locally. The existing business audit remains available for detailed history.

| Surface | Where to read the records | What gets recorded |
| --- | --- | --- |
| Web | Browser DevTools, Application or Storage, IndexedDB, `manara-runtime-log`, `action` and `exception` | Route templates, tRPC mutations, uploads, unexpected RPC failures and JavaScript or React errors |
| Mobile | App-private AsyncStorage keys `manara.runtime.action.v1` and `manara.runtime.exception.v1` | Screen visits, RPC mutations, uploads, unexpected transport and server errors, and native or React errors |
| Server | `logs/runtime/action.jsonl` and `logs/runtime/exception.jsonl` on the server. Use an absolute `MANARA_RUNTIME_LOG_DIR` to place the files on a persistent volume. | tRPC mutations and server-side tRPC failures, REST writes and failed REST requests, and server startup errors |

Each entry has a source, kind, Unix timestamp in milliseconds and operation. API records include status and duration when available. The server records the authenticated account ID on tRPC calls when available. Credentials, inputs, cookies, query strings and raw error messages or stacks are excluded from these records.

The web and mobile stores retain the latest 256 entries per kind. The server rotates each file at 4 MiB and keeps one previous file. Give each independent server process its own log directory if multiple processes share a volume. The most recent fatal Node error is saved to `fatal-exception.jsonl`, with Node's normal exit behavior preserved.

Normal log writes are asynchronous and bounded. Storage failures, overload or immediate process termination can drop pending diagnostics. There are no telemetry requests or external destinations.
