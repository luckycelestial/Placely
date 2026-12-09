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
import { enqueueJob, registerJobHandler } from "@/infrastructure/queue";

// Register domain job handlers into the infrastructure queue
registerJobHandler("IMPORT_STUDENT_BATCH", async ({ records = [] }) => {
  if (records.length > 0) {
    const CHUNK_SIZE = 50;
    for (let i = 0; i < records.length; i += CHUNK_SIZE) {
      const chunk = records.slice(i, i + CHUNK_SIZE);
      await students.bulkCreateStudents(chunk);
    }
  }
});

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
