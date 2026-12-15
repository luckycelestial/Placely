"use client";

import { 
  LuArrowUpDown, 
  LuArrowUp, 
  LuArrowDown 
} from "react-icons/lu";
import { cn } from "@/shared/utils/cn";
import { formatPackageLpa } from "@/shared/utils/format-utils";
import { Sk } from "@/shared/components/ui/skeleton";
import type { AdminStudent, SortField } from "../../types";

interface StudentTableProps {
  students: AdminStudent[];
  visibleStudents: AdminStudent[];
  loading: boolean;
  sortField: SortField | null;
  sortDirection: 'asc' | 'desc';
  onSort: (field: SortField) => void;
  onViewStudent: (student: AdminStudent) => void;
}

export function StudentTable({
  students,
  visibleStudents,
  loading,
  sortField,
  sortDirection,
  onSort,
  onViewStudent,
}: StudentTableProps) {

  return (
    <div className="bg-surface rounded-3xl border border-border-subtle shadow-soft overflow-hidden">
      {/* Mobile Card List */}
      <div className="md:hidden divide-y divide-border-subtle">
        {loading ? (
          <div className="p-4 space-y-3">
            <Sk.Block className="h-24 w-full rounded-2xl" />
            <Sk.Block className="h-24 w-full rounded-2xl" />
            <Sk.Block className="h-24 w-full rounded-2xl" />
          </div>
        ) : students.length === 0 ? (
          <div className="px-4 py-12 text-center text-muted font-bold text-sm">
            No students found matching your criteria.
          </div>
        ) : (
          visibleStudents.map((student) => (
            <div
              key={student.id}
              onClick={() => onViewStudent(student)}
              className="p-4 space-y-3 active:bg-primary/[0.03] transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-black text-xs shrink-0">
                    {student.name.split(' ').map((n: string) => n[0]).join('')}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-foreground truncate">{student.name}</p>
                    <p className="text-muted text-[11px] font-medium uppercase tracking-wider truncate">{student.regNo}</p>
                  </div>
                </div>
                {student.jdMatch && (
                  <span className="inline-flex items-center rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-[11px] font-black text-primary shrink-0">
                    {student.jdMatch.matchPercent}% Match
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-background/60 px-3 py-2 border border-border-subtle/50">
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted">Dept &amp; Batch</p>
                  <p className="font-bold text-foreground truncate mt-0.5">
                    {student.dept} {student.section ? `• ${student.section}` : ""} ({student.year})
                  </p>
                </div>
                <div className="rounded-xl bg-background/60 px-3 py-2 border border-border-subtle/50">
                  <p className="text-[10px] font-black uppercase tracking-wider text-muted">CGPA / LC</p>
                  <p className="font-bold text-foreground mt-0.5">
                    <span className={cn(
                      "font-black",
                      student.cgpa >= 8.5 ? "text-emerald-600" :
                      student.cgpa >= 7.5 ? "text-blue-600" :
                      "text-amber-600"
                    )}>
                      {Number(student.cgpa).toFixed(2)}
                    </span>
                    <span className="text-muted mx-1.5">•</span>
                    <span>LC {student.leetcode || 0}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 min-w-0">
                  {student.status === "Placed" ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 truncate">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                      Placed {student.company ? `• ${student.company}` : ""}
                    </span>
                  ) : student.eligible ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500 shrink-0" />
                      Available
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 truncate">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                      Not Eligible
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-black uppercase tracking-wider text-muted shrink-0">
                  {student.missing_fields?.length ? `Missing: ${student.missing_fields.slice(0, 2).join(", ")}${student.missing_fields.length > 2 ? ` +${student.missing_fields.length - 2}` : ""}` : "All details"}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-subtle bg-background/50 select-none">
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted">
                <button onClick={() => onSort('name')} className="flex items-center gap-1.5 hover:text-foreground transition-colors group/th">
                  STUDENT
                  {sortField === 'name' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted">
                <button onClick={() => onSort('dept')} className="flex items-center gap-1.5 hover:text-foreground transition-colors group/th">
                  DEPT &amp; BATCH
                  {sortField === 'dept' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted text-center">
                <button onClick={() => onSort('cgpa')} className="flex items-center justify-center gap-1.5 w-full hover:text-foreground transition-colors group/th">
                  CGPA
                  {sortField === 'cgpa' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted">
                <button onClick={() => onSort('technical')} className="flex items-center gap-1.5 hover:text-foreground transition-colors group/th">
                  TECHNICAL
                  {sortField === 'technical' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted">
                <button onClick={() => onSort('profile')} className="flex items-center gap-1.5 hover:text-foreground transition-colors group/th">
                  PROFILE
                  {sortField === 'profile' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
              <th className="px-6 py-4 text-[11px] font-black uppercase tracking-widest text-muted">
                <button onClick={() => onSort('status')} className="flex items-center gap-1.5 hover:text-foreground transition-colors group/th">
                  STATUS
                  {sortField === 'status' ? (
                    sortDirection === 'asc' ? <LuArrowUp size={13} className="text-primary" /> : <LuArrowDown size={13} className="text-primary" />
                  ) : (
                    <LuArrowUpDown size={13} className="text-muted/40 group-hover/th:text-muted transition-colors" />
                  )}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {loading ? (
              <Sk.TableRows cols={6} rows={8} />
            ) : students.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-muted font-bold">
                  No students found matching your criteria.
                </td>
              </tr>
            ) : (
              visibleStudents.map((student) => (
                <tr
                  key={student.id}
                  onClick={() => onViewStudent(student)}
                  className="group hover:bg-primary/[0.02] transition-colors cursor-pointer"
                >
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-black text-xs shrink-0">
                        {student.name.split(' ').map((n: string) => n[0]).join('')}
                      </div>
                      <div>
                        <p className="font-bold text-sm leading-none mb-1">{student.name}</p>
                        <p className="text-muted text-[11px] font-medium uppercase tracking-wider">{student.regNo}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        {student.dept} {student.section ? `• Sec ${student.section}` : ""}
                      </p>
                      <p className="text-[11px] font-medium text-muted uppercase tracking-wider">{student.year}</p>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <span className={cn(
                      "text-sm font-black tracking-tight",
                      student.cgpa >= 8.5 ? "text-emerald-600" : 
                      student.cgpa >= 7.5 ? "text-blue-600" : 
                      "text-amber-600"
                    )}>
                      {Number(student.cgpa).toFixed(2)}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      {student.jdMatch ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center rounded-full bg-primary/10 border border-primary/20 px-2 py-0.5 text-[10px] font-black text-primary">
                              {student.jdMatch.matchPercent}% Match
                            </span>
                            {student.jdMatch.matchedProjectCount > 0 && (
                              <span className="text-[10px] font-bold text-emerald-600">
                                {student.jdMatch.matchedProjectCount} proj
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1 text-[10px] font-medium text-muted">
                            {student.jdMatch.matchedSkills.slice(0, 3).join(', ')}
                            {student.jdMatch.matchedSkills.length > 3 && (
                              <span className="text-muted/60">+{student.jdMatch.matchedSkills.length - 3}</span>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-xs font-bold text-foreground/90">LC: {student.leetcode || 0}</span>
                          <div className="flex flex-wrap gap-1 text-[10px] font-medium text-muted">
                            {(student.specializations || []).slice(0, 2).join(', ')}
                            {(student.specializations || []).length > 2 && (
                              <span className="text-muted/60">+{(student.specializations || []).length - 2}</span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {!student.missing_fields || student.missing_fields.length === 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-emerald-600">
                        All set
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1 max-w-[180px]">
                        {student.missing_fields.slice(0, 2).map((field) => (
                          <span
                            key={field}
                            className="rounded-md bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-700"
                          >
                            {field} missing
                          </span>
                        ))}
                        {student.missing_fields.length > 2 && (
                          <span className="text-[10px] font-bold text-muted self-center">
                            +{student.missing_fields.length - 2} more
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {student.status === "Placed" ? (
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                          Placed {student.package_ctc ? `(${formatPackageLpa(student.package_ctc)})` : ""}
                        </div>
                        <p className="text-[10px] font-bold text-muted uppercase tracking-wider mt-0.5">{student.company}</p>
                      </div>
                    ) : student.eligible ? (
                      <div className="flex items-center gap-1.5 text-xs font-bold text-blue-600">
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 shrink-0" />
                        Available
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-red-600">
                          <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                          Not Eligible
                        </div>
                        <p className="text-[10px] font-medium text-muted uppercase tracking-wider mt-0.5">{student.reason || 'Requirement Gap'}</p>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
