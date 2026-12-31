import crypto from "node:crypto";

if (!(crypto as any).hash) {
  (crypto as any).hash = function (
    algorithm: string,
    data: crypto.BinaryLike,
    outputEncoding?: crypto.BinaryToTextEncoding
  ) {
    const hash = crypto.createHash(algorithm).update(data);
    return outputEncoding ? hash.digest(outputEncoding) : hash.digest();
  };
}

try {
  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, "crypto", {
      value: crypto,
      configurable: true,
      writable: true,
    });
  }
} catch (e) {
  // Ignored if crypto is already defined with getter in Node.js
}

import "dotenv/config";
import { startCompletedProjectSurplusSettlement } from "../completed-project-surplus";
import express from "express";

// Detect if running the bundled build from dist
const isRunningFromDist =
  (import.meta.url && import.meta.url.replace(/\\/g, "/").includes("/dist/")) ||
  (process.argv[1] && process.argv[1].replace(/\\/g, "/").includes("/dist/"));

// Ensure NODE_ENV is set properly
if (isRunningFromDist) {
  process.env.NODE_ENV = "production";
} else if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "development";
}

import { createServer } from "http";
import net from "net";
import path from "path";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import uploadRouter from "../upload";
import { authFilesRouter } from "../modules/auth/auth.routes";
import { brandingRouter } from "../modules/branding/branding.routes";
import { supportTicketsUploadRouter } from "../modules/support-tickets/support-tickets.routes";
import { rexAudioRouter } from "../modules/siraj-agent/siraj-agent.routes";
import pdfRouter from "../pdf";
import { securityMiddleware } from "./security";
import { isOneDriveConfigured, getAccessToken } from "../storage";
import fs from "fs";
import axios from "axios";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { classifyRuntimeHttpException, installProcessExceptionLog, logHttpActivity, recordHandledException, recordServerException } from "./runtime-log";
import { runtimeErrorCode } from "../../shared/runtime-log";
import { ingestRuntimeLogs } from "./audit-ingest";
import { startRuntimeAudit } from "./audit-background";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use("/api", logHttpActivity);

  // Apply security headers & CORS policy validation globally
  app.use(securityMiddleware);

  app.post("/api/runtime-logs/events", express.json({ limit: "48kb" }), ingestRuntimeLogs);

  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Simple in-memory cache for OneDrive download URLs (valid for 30 minutes)
  const downloadUrlCache = new Map<string, { url: string; expiresAt: number }>();

  // Proxy files from OneDrive if configured, otherwise fallback to local files
  app.get("/uploads/:file(*)", async (req, res, next) => {
    const fileKey = req.params.file;
    
    // If the file exists locally, serve it directly from local storage
    const localFilePath = path.join(process.cwd(), "uploads", fileKey);
    if (fs.existsSync(localFilePath)) {
      next();
      return;
    }

    if (isOneDriveConfigured()) {
      try {
        // 1. Check in-memory cache first (cached for 50 minutes)
        const cached = downloadUrlCache.get(fileKey);
        if (cached && Date.now() < cached.expiresAt) {
          res.redirect(cached.url);
          return;
        }

        const token = await getAccessToken();
        const upn = process.env.ONEDRIVE_USER_PRINCIPAL_NAME;
        const metadataUrl = `https://graph.microsoft.com/v1.0/users/${upn}/drive/root:/${fileKey}`;
        
        // Use Axios to retrieve metadata to bypass native fetch/undici connection timeout issues
        const metadataResponse = await axios.get(metadataUrl, {
          headers: {
            "Authorization": `Bearer ${token}`,
          },
          timeout: 10000, // 10 seconds timeout
        });

        if (metadataResponse.status === 200) {
          const downloadUrl = metadataResponse.data["@microsoft.graph.downloadUrl"];
          
          if (downloadUrl) {
            // Cache the URL for 50 minutes (Microsoft signatures expire after 60 minutes)
            downloadUrlCache.set(fileKey, {
              url: downloadUrl,
              expiresAt: Date.now() + 50 * 60 * 1000
            });

            res.redirect(downloadUrl);
            return;
          }
        }
      } catch (error: any) {
        recordHandledException("onedrive.download", "ONEDRIVE_DOWNLOAD_FAILED", undefined, error);
        console.error(`Error redirecting file from OneDrive for "${fileKey}":`, error.message);
      }
    }
    next();
  });

  // Serve uploads statically
  app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

  // OAuth callback under /api/oauth/callback
  registerOAuthRoutes(app);
  // Upload endpoint
  app.use("/api", uploadRouter);
  app.use("/api", authFilesRouter);
  app.use("/api", brandingRouter);
  app.use("/api", supportTicketsUploadRouter);
  app.use("/api", rexAudioRouter);
  // PDF export endpoint
  app.use("/api", pdfRouter);
  // tRPC API
  app.use(
    "/api/trpc",
    (_req, res, next) => {
      res.locals.runtimeTrpcRequest = true;
      next();
    },
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path, type, ctx }) {
        const status = getHTTPStatusCodeFromError(error);
        const knownProcedure = path && Object.hasOwn(appRouter._def.procedures, path);
        if (status >= 500) {
          recordServerException({
            operation: knownProcedure ? path : "trpc.request",
            code: error.code,
            status,
            userId: ctx?.user?.id,
            userRole: ctx?.user?.role,
          }, error);
        }
        console.error(`[tRPC ${type || "request"} error on '${path}']:`, error);
      },
    })
  );

  // Return JSON for any unmatched API endpoints so frontend never receives HTML <!DOCTYPE>
  app.all("/api/*", (_req, res) => {
    res.status(404).json({
      error: "API endpoint not found",
      code: "NOT_FOUND"
    });
  });

  // Global error handler for /api to guarantee JSON response and prevent any HTML 500 error pages
  app.use("/api", (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[API Error Handler Caught]:", err);
    if (res.headersSent) return;
    const statusCode = err.status || err.statusCode || 500;
    if (statusCode >= 500) classifyRuntimeHttpException(res, "HTTP_SERVER_ERROR", err);
    const rawMsg = err.message || "";
    const isUnexpect = /unexpect|<|syntaxerror/i.test(rawMsg);
    res.status(statusCode).json({
      error: {
        message: isUnexpect ? "حدث خطأ حاول مرة أخرى" : (rawMsg || "حدث خطأ حاول مرة أخرى"),
        code: err.code || "INTERNAL_SERVER_ERROR",
      },
    });
  });

  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development" && !isRunningFromDist) {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    startCompletedProjectSurplusSettlement();
    startRuntimeAudit();
  });
}

installProcessExceptionLog();
startServer().catch(error => {
  recordServerException({ operation: "server.start", code: runtimeErrorCode(error) }, error);
  console.error(error);
});
