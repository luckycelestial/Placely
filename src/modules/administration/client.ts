import { apiCall } from "@/shared/api-client";
import type { SystemSettings } from "./types";

export async function getSystemSettings(): Promise<SystemSettings> {
  try {
    const data = await apiCall<SystemSettings>("getSystemSettings");
    if (data) {
      if (typeof window !== "undefined") {
        localStorage.setItem("academic_year_completion", JSON.stringify(data));
      }
      return data;
    }
  } catch {
    if (typeof window !== "undefined") {
      const local = localStorage.getItem("academic_year_completion");
      if (local) {
        try {
          return JSON.parse(local);
        } catch {}
      }
    }
  }
  return { isAcademicYearCompleted: false };
}

export async function updateSystemSettings(settings: SystemSettings): Promise<void> {
  if (typeof window !== "undefined") {
    localStorage.setItem("academic_year_completion", JSON.stringify(settings));
  }
  await apiCall("updateSystemSettings", settings);
}

export async function getSettingByKey<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const data = await apiCall<T>("getSettingByKey", key, defaultValue);
    if (data !== undefined && data !== null) {
      if (typeof window !== "undefined") {
        localStorage.setItem(`setting_${key}`, JSON.stringify(data));
      }
      return data;
    }
  } catch {
    if (typeof window !== "undefined") {
      const local = localStorage.getItem(`setting_${key}`);
      if (local) {
        try {
          return JSON.parse(local) as T;
        } catch {}
      }
    }
  }
  return defaultValue;
}

export async function updateSettingByKey<T>(key: string, value: T): Promise<void> {
  if (typeof window !== "undefined") {
    localStorage.setItem(`setting_${key}`, JSON.stringify(value));
  }
  await apiCall("updateSettingByKey", key, value);
}
