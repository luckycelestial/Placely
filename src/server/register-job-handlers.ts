import "server-only";
import { bulkCreateStudents } from "@/modules/students/server";
import { registerJobHandler } from "@/infrastructure/queue";

let handlersRegistered = false;

/**
 * Registers background job handlers without importing unrelated domain modules.
 * Safe to call repeatedly across isolated serverless entrypoints.
 */
export function ensureJobHandlersRegistered(): void {
  if (handlersRegistered) return;
  handlersRegistered = true;

  registerJobHandler("IMPORT_STUDENT_BATCH", async ({ records = [] }) => {
    if (records.length > 0) {
      const CHUNK_SIZE = 50;
      for (let i = 0; i < records.length; i += CHUNK_SIZE) {
        const chunk = records.slice(i, i + CHUNK_SIZE);
        await bulkCreateStudents(chunk);
      }
    }
  });
}

ensureJobHandlersRegistered();
