# Manara runtime logs

Open **الإعدادات → سجل النظام** (`/runtime-logs`) in the Manara web dashboard as a super admin or system admin. Select the source and either actions or exceptions. Search uses the operation, status, error code or account ID. The date filter applies a rolling period, and dates in the table use Saudi Arabia time. Use **تصدير الصفحة** to download the displayed page as JSON.

| Source | What the page reads |
| --- | --- |
| Server | The current and previous action or exception JSONL files under `logs/runtime/`, including the last fatal Node error under exceptions |
| This browser | The action and exception stores in `manara-runtime-log` IndexedDB on this origin |
| Mobile | An on-demand clipboard export from **حسابي → نسخ سجل التشخيص** in the mobile app. Paste it into **استيراد سجل الموبايل** in the web dashboard to view it locally in that tab. |

The logger records operations and diagnostic metadata such as timestamps, status and duration. Server tRPC records include an authenticated account ID when available. Credentials, input and response bodies, cookies, query strings and raw error messages and stacks are excluded. The existing business audit is available for detailed history.

The browser and mobile each retain the last 256 entries per kind. The server retains the current and one previous file per kind, with a 4 MiB rotation limit. Use an absolute `MANARA_RUNTIME_LOG_DIR` to put the files on a persistent volume. Give each independent server process its own log directory. Server-side file reads run only when the protected dashboard API is requested.

Log writes are asynchronous during normal operation. Storage failures, overload or immediate process termination can drop pending entries. Browser and mobile logs do not transmit automatically.
