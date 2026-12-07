# Manara runtime audit

Web and mobile submit action and exception batches to their configured Manara backend. The backend records these alongside its own events. Normal requests do not wait for the diagnostic file or database writes.

| Record type | MySQL or MariaDB | Server file under `logs/runtime/` |
| --- | --- | --- |
| Actions | `sys_action_logs` | `action.jsonl` |
| Exceptions | `sys_exception_logs` | `exception.jsonl` |
| Change history | `sys_change_history` | `changes.jsonl` |

## Setup and verification

Apply the application schema first, then run `pnpm db:runtime-audit` with the deployment's `DATABASE_URL`. The command provisions the audit tables and installs the history triggers for existing Manara tables with primary keys. The configured database account needs table creation and trigger privileges during setup. The server also attempts setup in the background at startup, after the application's schema checks. Re-run the setup after applying a schema migration to install or update coverage for changed tables.

Open **الإعدادات → سجل النظام** (`/runtime-logs`) as a super admin or system admin. The action, exception and change history tabs support source filtering, date filtering, search, pagination, details and JSON export. The history tab also filters by create, update or delete and shows before and after values and the actor when available. Mobile and web arrive automatically. The mobile clipboard option remains available for inspecting local diagnostics from an older build or an offline device.

History captures direct inserts, real updates and deletes in the committed database transaction. Failed or rolled-back writes leave no history. Logging uses the table's primary key, and business writes from web and mobile include the authenticated actor and procedure when available. Duplicate audit tables, credential stores and counters are excluded. Unchanged values and updates limited to technical sign-in or timestamp fields do not create history. MySQL foreign-key cascades and TRUNCATE do not invoke row triggers, so those indirect or administrative operations are outside this history. Audit snapshots redact confidential fields, documents and unstructured text. Runtime logs omit request bodies, response bodies, credentials, cookies, query strings and raw error messages and stacks.

The central dashboard reads the indexed database tables on demand. Action and exception writes use a separate pool and are buffered. History triggers add a local database write to changed rows without querying the before and after state over the network. The database record and the history row commit together, and a background worker mirrors history to disk. Retained diagnostic files are replayed into the database on startup and after a temporary database write failure. Set an absolute `MANARA_RUNTIME_LOG_DIR` on persistent storage to retain the rotated files.
