import "server-only";
import { findSettingByKey, upsertSettingByKey } from "../repositories/settings-repo";
import type { SystemSettings } from "../types";

export async function getSystemSettings(): Promise<SystemSettings> {
  try {
    const data = await findSettingByKey<SystemSettings>("academic_year_completion");
    if (data) return data;
    return { isAcademicYearCompleted: false };
  } catch (e) {
    console.error("Error fetching settings:", e);
    return { isAcademicYearCompleted: false };
  }
}

export async function updateSystemSettings(settings: SystemSettings): Promise<void> {
  const payload: SystemSettings = {
    isAcademicYearCompleted: settings.isAcademicYearCompleted,
    updated_at: new Date().toISOString(),
  };

  try {
    await upsertSettingByKey("academic_year_completion", payload);
  } catch (e) {
    console.error("Failed to sync settings to Supabase:", e);
  }
}

export async function getSettingByKey<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const data = await findSettingByKey<T>(key);
    if (data !== null && data !== undefined) {
      return data;
    }
    return defaultValue;
  } catch (e) {
    console.error(`Error fetching setting key ${key}:`, e);
    return defaultValue;
  }
}

export async function updateSettingByKey<T>(key: string, value: T): Promise<void> {
  try {
    await upsertSettingByKey(key, value);
  } catch (e) {
    console.error(`Failed to sync setting ${key} to Supabase:`, e);
  }
}
