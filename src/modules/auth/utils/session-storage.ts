const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string | null | undefined): boolean {
  if (!id) return false;
  return UUID_REGEX.test(id.trim());
}

export function getActiveStudentId(): string {
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem("active_student_id");
    if (saved && isValidUuid(saved)) {
      return saved.trim();
    }
    if (saved) {
      localStorage.removeItem("active_student_id");
    }
  }
  return "";
}

export function setLoggedStudentId(id: string) {
  if (!id || id.trim() === "") {
    if (typeof window !== "undefined") {
      localStorage.removeItem("active_student_id");
    }
    return;
  }
  if (isValidUuid(id)) {
    if (typeof window !== "undefined") {
      localStorage.setItem("active_student_id", id.trim());
    }
  } else {
    console.warn("[auth] Rejected invalid UUID for student ID:", id);
  }
}
