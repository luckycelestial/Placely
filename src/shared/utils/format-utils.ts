export function formatPackageLpa(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  const str = String(raw).trim();
  if (!str || str === "N/A") return str;
  if (/lpa/i.test(str)) return str;
  if (/^\d+(\.\d+)?$/.test(str)) {
    return `${Number(str)} LPA`;
  }
  return `${str} LPA`;
}
