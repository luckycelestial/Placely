import "server-only";

import * as students from "@/modules/students/server";
import * as documents from "@/modules/documents/server";
import * as placements from "@/modules/placements/server";
import * as eligibility from "@/modules/eligibility/server";
import * as applications from "@/modules/applications/server";
import * as analytics from "@/modules/analytics/server";
import * as communications from "@/modules/communications/server";
import * as compliance from "@/modules/compliance/server";
import {
  getSystemSettings,
  updateSystemSettings,
  getSettingByKey,
  updateSettingByKey,
  logAudit,
  getAdminTasks,
  getInfrastructureMetrics,
} from "@/modules/administration/server";
import { enqueueJob } from "@/infrastructure/queue";
import { ensureJobHandlersRegistered } from "@/server/register-job-handlers";

// Ensure domain job handlers are registered into the infrastructure queue
ensureJobHandlersRegistered();

export const serverServices: Record<string, any> = {
  ...students,
  ...placements,
  ...eligibility,
  ...applications,
  ...analytics,
  ...communications,
  ...documents,
  ...compliance,
  getSystemSettings,
  updateSystemSettings,
  getSettingByKey,
  updateSettingByKey,
  logAudit,
  getAdminTasks,
  getInfrastructureMetrics,
  enqueueJob,
};
