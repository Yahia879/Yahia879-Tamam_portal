# Manara runtime audit

Web and mobile submit action and exception batches to their configured Manara backend. The backend records these alongside its own events. Normal requests do not wait for the diagnostic file or database writes.

| Record type | MySQL or MariaDB | Server file under `logs/runtime/` |
| --- | --- | --- |
| Actions | `sys_action_logs` | `action.jsonl` |
| Exceptions | `sys_exception_logs` | `exception.jsonl` |
| Change history | `sys_change_history` | `changes.jsonl` |

## Setup and verification

Apply the application schema first, then run `pnpm db:runtime-audit` with the deployment's `DATABASE_URL`. The command provisions the audit tables and installs the history triggers for existing Manara tables with primary keys. The configured database account needs table creation and trigger privileges during setup. The server also attempts setup in the background at startup, after the application's schema checks. Re-run the setup after applying a schema migration to install or update coverage for changed tables.

Open **الإعدادات → سجل النظام** (`/runtime-logs`) as a super admin or system admin. The action, exception and change history tabs support source filtering, date filtering, search, pagination, details and JSON export. The history tab also filters by create, update or delete and shows before and after values and the actor when available. All three tabs show the current account name beside its ID when the account still exists. Names are resolved from the database when the administrator requests a page and are not copied into the audit files. Mobile and web arrive automatically. The mobile clipboard option remains available for inspecting local diagnostics from an older build or an offline device.

History captures direct inserts, real updates and deletes in the committed database transaction. Failed or rolled-back writes leave no history. Logging uses the table's primary key, and business writes from web and mobile include the authenticated actor and procedure when available. Duplicate audit tables, credential stores and counters are excluded. Unchanged values and updates limited to technical sign-in or timestamp fields do not create history. MySQL foreign-key cascades and TRUNCATE do not invoke row triggers, so those indirect or administrative operations are outside this history. Audit snapshots redact confidential fields, documents and unstructured text. Runtime logs omit request bodies, response bodies, credentials, cookies, query strings and raw error messages.

Use **تتبّع الطلب** in the details dialog to filter by the request ID, then switch between actions and exceptions without clearing the filter. One HTTP batch shares a request ID. Responses that never reached a client have no client-side request ID. Successful financial and request PDF/Excel exports and authenticated tRPC permission denials are recorded as actions. Recovered OneDrive and notification provider failures use fixed error codes, with identical failure types limited to one record per 30 seconds and per operation in each process.

Known business actions show target type and, when verified by the input or output, target ID. Log-only client events and unsupported or bulk operations can leave the target blank. Exceptions show the service and a stage inferred from the recorded operation, code and diagnostic metadata.

Exception details include up to eight sanitized stack frames with file, line and column when available. The browser can report its browser family/version, operating system, device class and coarse processor/memory hints. A generic desktop classification does not identify a laptop model. Native apps report their device model when available, OS, JavaScript runtime and app version. Server reports include Node.js version, OS release and architecture, plus browser information when received with the request. File paths are shortened and raw URLs, full user agents, stack messages, device identifiers and user-assigned device names are excluded. Older records stay readable without a diagnostic payload. Production frames can point to a bundled JavaScript file and location. Original TypeScript lines require the source map from the matching build. Use **نسخ التشخيص** to copy an exception for support.

Payment allocation and disbursement settlement history includes the BOQ item ID and quantity only. A snapshot reports the total row count and includes up to 100 pairs. Older redacted snapshots remain redacted. Apply the audit setup after deployment to upgrade the request ID columns and update the BOQ history triggers.

The central dashboard reads the indexed database tables on demand. Action and exception writes use a separate pool and are buffered. History triggers add a local database write to changed rows without querying the before and after state over the network. The database record and the history row commit together, and a background worker mirrors history to disk. Retained diagnostic files are replayed into the database on startup and after a temporary database write failure. Set an absolute `MANARA_RUNTIME_LOG_DIR` on persistent storage to retain the rotated files.
