"use client";

import { useEffect, useState } from "react";
import { LuX, LuBriefcase, LuAward, LuTrendingUp, LuUser, LuPencil, LuCheck, LuExternalLink, LuSparkles } from "react-icons/lu";
import { toast } from "sonner";
import { generateAndDownloadStudentCard } from "../../utils/student-card-generator";
import { cn } from "@/shared/utils/cn";
import { formatPackageLpa } from "@/shared/utils/format-utils";
import { getBatchRangeFromYear } from "@/shared/utils/batch-utils";
import { CompanyLogo } from "@/shared/components/ui/CompanyLogo";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { Sk } from "@/shared/components/ui/skeleton";
import { DEPARTMENTS, type AdminStudent } from "../../types";

export interface StudentDetailApplication {
  id?: string;
  current_stage?: string;
  status?: string;
  job_drives?: {
    role_title?: string;
    package_ctc?: string | number;
    companies?: {
      name?: string;
      logo_url?: string;
    };
  };
}

interface StudentDetailModalProps {
  isOpen: boolean;
  student: AdminStudent | null;
  applications: StudentDetailApplication[];
  loadingApplications: boolean;
  batchOptions?: { value: string; label: string }[];
  isSubmitting?: boolean;
  onSaveStudent?: (studentId: string, data: Partial<AdminStudent>) => Promise<void>;
  onClose: () => void;
}

export function StudentDetailModal({
  isOpen,
  student,
  applications,
  loadingApplications,
  batchOptions = [],
  isSubmitting = false,
  onSaveStudent,
  onClose,
}: StudentDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isGeneratingCard, setIsGeneratingCard] = useState(false);
  const [draft, setDraft] = useState<AdminStudent | null>(student);

  useEffect(() => {
    setDraft(student);
    setIsEditing(false);
  }, [student, isOpen]);

  if (!isOpen || !student) return null;
  const activeDraft = draft || student;

  const handleSave = async () => {
    if (!onSaveStudent || !activeDraft) return;
    await onSaveStudent(student.id, {
      name: activeDraft.name,
      email: activeDraft.email,
      personal_email: activeDraft.personal_email || "",
      regNo: activeDraft.regNo,
      rollNo: activeDraft.rollNo,
      dept: activeDraft.dept,
      year: activeDraft.year,
      cgpa: activeDraft.cgpa,
      gender: activeDraft.gender,
      leetcode: activeDraft.leetcode,
    });
    setIsEditing(false);
  };

  const handleGenerateCard = async () => {
    if (!student) return;
    setIsGeneratingCard(true);
    try {
      await generateAndDownloadStudentCard(student);
      toast.success("Student spotlight card downloaded!");
    } catch (err) {
      console.error("Failed to generate card:", err);
      toast.error("Failed to generate student card.");
    } finally {
      setIsGeneratingCard(false);
    }
  };

  const handleGenerateReport = async () => {
    try {
      const response = await fetch(`/api/reports/student/${encodeURIComponent(student.id)}`, {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error(`Report request failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `report_${student.regNo}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error generating report:", error);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[60] flex justify-end bg-black/40 backdrop-blur-sm animate-in fade-in duration-300"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div 
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-detail-title"
        className="relative w-full max-w-xl bg-surface h-full shadow-2xl border-l border-border-subtle flex flex-col animate-in slide-in-from-right duration-300"
      >
        {/* Header */}
        <div className="px-8 py-6 border-b border-border-subtle flex items-center justify-between bg-surface sticky top-0 z-10">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary font-black text-xl overflow-hidden shrink-0 border border-border-subtle">
              {student.avatar_url ? (
                <img src={student.avatar_url} alt={student.name} className="h-full w-full object-cover" />
              ) : (
                student.name.charAt(0)
              )}
            </div>
            <div className="min-w-0">
              {isEditing ? (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    aria-label="Student name"
                    value={activeDraft.name}
                    onChange={(e) => setDraft({ ...activeDraft, name: e.target.value })}
                    className="w-full px-2.5 py-1 rounded-lg bg-background border border-border-subtle text-base font-black focus:border-primary outline-none"
                  />
                  <input
                    type="text"
                    aria-label="Register number"
                    value={activeDraft.regNo}
                    onChange={(e) => setDraft({ ...activeDraft, regNo: e.target.value })}
                    className="w-full px-2.5 py-1 rounded-lg bg-background border border-border-subtle text-[11px] font-bold uppercase tracking-widest focus:border-primary outline-none"
                  />
                </div>
              ) : (
                <>
                  <h3 id="student-detail-title" className="text-xl font-black">{student.name}</h3>
                  <p className="text-xs font-bold text-muted uppercase tracking-widest">{student.regNo}</p>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onSaveStudent && !isEditing && (
              <button
                type="button"
                onClick={() => {
                  setDraft(student);
                  setIsEditing(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 border border-primary/20 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary hover:text-white transition-colors cursor-pointer"
              >
                <LuPencil size={14} />
                Edit Profile
              </button>
            )}
            <button 
              onClick={onClose}
              aria-label="Close profile drawer"
              className="h-10 w-10 rounded-xl hover:bg-background flex items-center justify-center transition-colors cursor-pointer"
            >
              <LuX size={20} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 custom-scrollbar">
          <div className="grid grid-cols-2 gap-6 mb-10">
            <div className="p-4 rounded-2xl bg-background border border-border-subtle">
              <p className="text-[10px] font-black text-muted uppercase tracking-widest mb-1">Current CGPA</p>
              {isEditing ? (
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="10"
                  aria-label="Current CGPA"
                  value={activeDraft.cgpa}
                  onChange={(e) => setDraft({ ...activeDraft, cgpa: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1 rounded-lg bg-surface border border-border-subtle text-xl font-black text-primary focus:border-primary outline-none"
                />
              ) : (
                <p className="text-2xl font-black text-primary">{student.cgpa}</p>
              )}
            </div>
            <div className="p-4 rounded-2xl bg-background border border-border-subtle">
              <p className="text-[10px] font-black text-muted uppercase tracking-widest mb-1">LeetCode Progress</p>
              {isEditing ? (
                <input
                  type="number"
                  aria-label="LeetCode solved"
                  value={activeDraft.leetcode}
                  onChange={(e) => setDraft({ ...activeDraft, leetcode: parseInt(e.target.value, 10) || 0 })}
                  className="w-full px-2.5 py-1 rounded-lg bg-surface border border-border-subtle text-xl font-black text-foreground focus:border-primary outline-none"
                />
              ) : (
                <div className="flex items-baseline gap-2">
                  <p className="text-2xl font-black text-foreground">{student.leetcode}</p>
                  <p className="text-[10px] font-bold text-muted">solved</p>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-8">
            {/* Personal & Contact */}
            <section>
              <h4 className="text-xs font-black uppercase tracking-widest text-muted mb-4 flex items-center gap-2">
                <LuUser size={14} />
                Personal &amp; Contact
              </h4>
              <div className="grid grid-cols-2 gap-y-4 gap-x-4">
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Roll Number</p>
                  {isEditing ? (
                    <input
                      type="text"
                      value={activeDraft.rollNo || ""}
                      onChange={(e) => setDraft({ ...activeDraft, rollNo: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border-subtle text-xs font-bold focus:border-primary outline-none"
                    />
                  ) : (
                    <p className="text-sm font-black">{student.rollNo || "—"}</p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Gender / DOB</p>
                  {isEditing ? (
                    <SearchableSelect
                      options={[
                        { value: "Male", label: "Male" },
                        { value: "Female", label: "Female" },
                        { value: "Other", label: "Other" },
                      ]}
                      value={activeDraft.gender || ""}
                      onChange={(value) => setDraft({ ...activeDraft, gender: value })}
                      placeholder="— Select —"
                    />
                  ) : (
                    <p className="text-sm font-black">
                      {student.gender || "—"}{student.dob ? ` • ${student.dob}` : ""}
                    </p>
                  )}
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">College Email</p>
                  {isEditing ? (
                    <input
                      type="email"
                      value={activeDraft.email || ""}
                      onChange={(e) => setDraft({ ...activeDraft, email: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border-subtle text-xs font-bold focus:border-primary outline-none"
                    />
                  ) : (
                    <p className="text-sm font-bold break-all">{student.email || "—"}</p>
                  )}
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Personal Email</p>
                  {isEditing ? (
                    <input
                      type="email"
                      value={activeDraft.personal_email || ""}
                      onChange={(e) => setDraft({ ...activeDraft, personal_email: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border-subtle text-xs font-bold focus:border-primary outline-none"
                    />
                  ) : (
                    <p className="text-sm font-bold break-all">{student.personal_email || "—"}</p>
                  )}
                </div>
              </div>
            </section>

            {/* Academic Profile */}
            <section>
              <h4 className="text-xs font-black uppercase tracking-widest text-muted mb-4 flex items-center gap-2">
                <LuBriefcase size={14} />
                Academic &amp; Placement Profile
              </h4>
              <div className="grid grid-cols-2 gap-y-4 gap-x-4">
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Department &amp; Section</p>
                  {isEditing ? (
                    <SearchableSelect
                      options={DEPARTMENTS.slice(1).map((d) => ({ value: d, label: d }))}
                      value={activeDraft.dept}
                      onChange={(value) => setDraft({ ...activeDraft, dept: value })}
                    />
                  ) : (
                    <p className="text-sm font-black">{student.dept} {student.section ? `• ${student.section}` : ''}</p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Batch</p>
                  {isEditing ? (
                    <SearchableSelect
                      options={batchOptions}
                      value={String(getBatchRangeFromYear(activeDraft.year).endYear)}
                      onChange={(value) => setDraft({ ...activeDraft, year: value })}
                    />
                  ) : (
                    <p className="text-sm font-black">{student.year}</p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider">10th / 12th / Diploma</p>
                  <p className="text-sm font-black">
                    {student.tenth_score ?? "—"}% / {student.twelfth_score ?? "—"}%
                    {student.diploma_score != null ? ` / ${student.diploma_score}%` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider">Arrears &amp; Backlogs</p>
                  <p className="text-sm font-black">
                    Active: {student.active_arrears ?? 0} • History: {student.history_of_arrears ? "Yes" : "No"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider">Placement Status</p>
                  <p className="text-sm font-black">
                    {student.status}
                    {student.company ? ` • ${student.company}` : ""}
                    {student.package_ctc ? ` (${formatPackageLpa(student.package_ctc)})` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider">Eligibility &amp; Verification</p>
                  <p className="text-sm font-black">
                    {student.eligible ? "Eligible" : `Ineligible (${student.reason || "Gap"})`} • {student.verification || "pending"}
                  </p>
                </div>
              </div>
              {student.semester_cgpa && Object.keys(student.semester_cgpa).length > 0 && (
                <div className="mt-4 pt-4 border-t border-border-subtle">
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-2">Semester-wise GPA</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(student.semester_cgpa).map(([sem, gpa]) => (
                      <span key={sem} className="px-2.5 py-1 rounded-lg bg-background border border-border-subtle text-xs font-bold">
                        {sem.toUpperCase()}: {gpa}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Specializations */}
            <section>
              <h4 className="text-xs font-black uppercase tracking-widest text-muted mb-4 flex items-center gap-2">
                <LuAward size={14} />
                Domain Specializations
              </h4>
              <div className="flex flex-wrap gap-2">
                {student.specializations?.length > 0 ? (
                  student.specializations.map((spec: string) => (
                    <span key={spec} className="px-3 py-1.5 rounded-lg bg-primary/5 text-primary text-[10px] font-black uppercase tracking-wider border border-primary/10">
                      {spec}
                    </span>
                  ))
                ) : (
                  <p className="text-xs font-bold text-muted italic">No specializations specified</p>
                )}
              </div>
            </section>

            {/* Profile Details Status */}
            <section>
              <h4 className="text-xs font-black uppercase tracking-widest text-muted mb-4 flex items-center gap-2">
                <LuTrendingUp size={14} />
                Profile Details
              </h4>
              <div className="mb-3 rounded-2xl border border-border-subtle bg-background/60 px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider">Resume</p>
                  {student.resume_url ? (
                    <p className="text-xs font-bold text-foreground truncate">{student.resume_url}</p>
                  ) : (
                    <p className="text-xs font-bold text-muted">Not uploaded</p>
                  )}
                </div>
                {student.resume_url && (
                  <a
                    href={student.resume_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 border border-primary/20 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/15 shrink-0"
                  >
                    Open
                    <LuExternalLink size={12} />
                  </a>
                )}
              </div>
              {!student.missing_fields || student.missing_fields.length === 0 ? (
                <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-emerald-700">
                  All recommended profile details (CGPA, Resume, Skills, LinkedIn, GitHub) are provided.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {student.missing_fields.map((field) => (
                    <span
                      key={field}
                      className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-xs font-bold text-amber-700"
                    >
                      {field} missing
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Recruitment Drive History */}
            <section>
              <h4 className="text-xs font-black uppercase tracking-widest text-muted mb-4 flex items-center gap-2">
                <LuBriefcase size={14} />
                Recruitment Drive History
              </h4>
              {loadingApplications ? (
                <div className="space-y-3">
                  <Sk.Block className="h-16 w-full rounded-2xl" />
                  <Sk.Block className="h-16 w-full rounded-2xl" />
                </div>
              ) : applications.length === 0 ? (
                <p className="text-xs font-bold text-muted italic bg-background/50 border border-border-subtle/50 p-4 rounded-2xl text-center">
                  No drive attendance records found.
                </p>
              ) : (
                <div className="space-y-4">
                  {applications.map((app: StudentDetailApplication) => {
                    const drive = app.job_drives || {};
                    const company = drive.companies || {};
                    const roundTitle = app.current_stage ? (
                      app.current_stage === 'applied' ? 'Applied' :
                      app.current_stage === 'shortlisted' ? 'Shortlisted' :
                      app.current_stage === 'aptitude' ? 'Aptitude Assessment' :
                      app.current_stage === 'interview1' ? 'Technical Interview 1' :
                      app.current_stage === 'interview2' ? 'Technical Interview 2' :
                      app.current_stage === 'selection' ? 'Offer Discussion' :
                      app.current_stage === 'offered' ? 'Offered' :
                      app.current_stage === 'rejected' ? 'Rejected' :
                      app.current_stage.charAt(0).toUpperCase() + app.current_stage.slice(1)
                    ) : 'Applied';

                    const isOffered = app.status?.toLowerCase() === 'offered' || app.current_stage?.toLowerCase() === 'offered' || app.status?.toLowerCase() === 'selection';
                    const isRejected = app.status?.toLowerCase() === 'rejected' || app.current_stage?.toLowerCase() === 'rejected';

                    return (
                      <div key={app.id} className="p-4 rounded-2xl border border-border-subtle bg-background flex items-center justify-between hover:shadow-md transition-all group">
                        <div className="flex items-center gap-4 min-w-0">
                          <CompanyLogo name={company.name || 'Unknown'} size={40} rounded="rounded-xl shadow-tactile" />
                          <div className="min-w-0">
                            <h5 className="font-bold text-sm leading-tight text-foreground truncate group-hover:text-primary transition-colors">
                              {drive.role_title || 'Software Engineer'}
                            </h5>
                            <p className="text-[10px] font-black text-muted uppercase tracking-widest mt-0.5">
                              {company.name || 'Unknown Company'}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                          <span className={cn(
                            "px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest border",
                            isOffered ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" :
                            isRejected ? "bg-red-500/10 text-red-600 border-red-500/20" :
                            "bg-blue-500/10 text-blue-600 border-blue-500/20"
                          )}>
                            {app.status || 'Applied'}
                          </span>
                          <p className="text-[10px] font-bold text-muted">
                            Round: <span className="text-foreground font-black">{roundTitle}</span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-6 sm:p-8 border-t border-border-subtle bg-background/30 flex items-center gap-3">
          {isEditing ? (
            <>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setDraft(student);
                  setIsEditing(false);
                }}
                className="flex-1 py-3 rounded-xl bg-surface border border-border-subtle text-xs font-black uppercase tracking-widest hover:bg-background transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSave}
                className="flex-1 py-3 rounded-xl bg-primary text-white text-xs font-black uppercase tracking-widest shadow-tactile hover:bg-primary-dark transition-all disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LuCheck size={15} />
                {isSubmitting ? "Saving..." : "Save Changes"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={isGeneratingCard}
                onClick={() => void handleGenerateCard()}
                className="flex-1 py-3 rounded-xl bg-surface border border-border-subtle text-foreground font-black text-sm hover:border-primary/40 hover:bg-background active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <LuSparkles size={16} className="text-primary" />
                {isGeneratingCard ? "Generating..." : "Generate Card"}
              </button>
              <button 
                onClick={handleGenerateReport}
                className="flex-1 py-3 rounded-xl bg-primary text-white font-black text-sm shadow-tactile hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer"
              >
                Generate Report
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
