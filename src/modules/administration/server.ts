import "server-only";

export {
  DEFAULT_DOMAINS,
  DEFAULT_GROUPS,
  DEFAULT_CUSTOM_GROUPS,
  type SystemSettings,
  type CustomGroup,
  type FreeTierQuotas,
} from "./types";

export {
  getSystemSettings,
  updateSystemSettings,
  getSettingByKey,
  updateSettingByKey,
} from "./services/settings-service";

export { logAudit, getAdminTasks } from "./services/audit-tasks-service";
export { getInfrastructureMetrics } from "./services/infrastructure-service";
