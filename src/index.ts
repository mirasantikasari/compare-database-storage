import path from "node:path";
import { cors } from "@elysiajs/cors";
import { Elysia } from "elysia";
import { env } from "./config/env";
import { reconciliationRoutes } from "./routes/reconciliation";
import { storageRoutes } from "./routes/storage";

const dashboardHtml = Bun.file(path.join(import.meta.dir, "../public/index.html"));

const app = new Elysia()
  .use(cors())
  .onError({ as: "global" }, ({ error, code, set }) => {
    console.error("[onError]", code, error);
    if (code === "VALIDATION") {
      set.status = 400;
      return { status: false, message: error instanceof Error ? error.message : String(error) };
    }
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { status: false, message: "Not found" };
    }
    set.status = 500;
    return { status: false, message: error instanceof Error ? error.message : String(error) };
  })
  .get("/", () => dashboardHtml)
  .get("/api", () => ({ status: true, message: "Object Storage & MySQL Reconciler" }))
  .use(storageRoutes)
  .use(reconciliationRoutes)
  .listen({
    port: env.port,
    // Storage summary / reconciliation scans can run for a long time with no
    // response bytes written until they finish; Bun's default 10s idle timeout
    // would otherwise drop the connection mid-scan. 255 is the max Bun allows.
    idleTimeout: 255,
  });

console.log(`Server running at http://localhost:${env.port}`);
