import "server-only";
import { insertAuditLog, findActiveAdminTasks } from "../repositories/settings-repo";

export async function logAudit(data: Record<string, unknown>) {
  await insertAuditLog(data);
  return { success: true };
}

export async function getAdminTasks() {
  return findActiveAdminTasks();
}
