import "server-only";
import { insertAuditLog, findActiveAdminTasks } from "../repositories/settings-repo";

export async function logAudit(data: Record<string, unknown>, trustedActorUserId?: string) {
  const sanitized: Record<string, unknown> = {
    actor_user_id: trustedActorUserId || null,
    entity_type: String(data.entity_type || data.resource || "system"),
    entity_id: String(data.entity_id || data.resource_id || "unknown"),
    action: String(data.action || "UPDATE"),
    new_data_json: data.new_data_json ?? data.details ?? undefined,
  };
  await insertAuditLog(sanitized);
  return { success: true };
}

export async function getAdminTasks() {
  return findActiveAdminTasks();
}
