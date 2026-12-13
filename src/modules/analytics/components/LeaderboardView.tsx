"use client";

import { useEffect, useState, useMemo } from "react";
import { 
  LuCode, 
  LuFolder, 
  LuSearch, 
  LuBriefcase, 
  LuSlidersHorizontal,
  LuTrophy,
  LuMedal
} from "react-icons/lu";
import { cn, exportToExcel, exportToPDF } from "@/shared/utils";
import { DEFAULT_DEPARTMENTS } from "@/shared/constants/departments";
import { apiCall } from "@/shared/api-client";
import { Sk } from "@/shared/components/ui/skeleton";
import { ExportDropdown } from "@/shared/components/ui/ExportDropdown";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { toast } from "sonner";

interface StudentLeaderboardRow {
  id: string;
  name: string;
  department: string;
  year: number;
  avatarUrl?: string | null;
  leetcodeCount: number;
  projectsCount: number;
  offersCount: number;
  applicationsCount: number;
}

export function LeaderboardView({ showExport = false }: { showExport?: boolean } = {}) {
  const [tab, setTab] = useState<"coding" | "drives" | "projects">("coding");
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<StudentLeaderboardRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [deptFilter, setDeptFilter] = useState("All");
  const [batchFilter, setBatchFilter] = useState("All");

  useEffect(() => {
    async function fetchLeaderboardData() {
      setLoading(true);
      try {
        const data = await apiCall<any>("getLeaderboardData");
        const students = data.students || [];
        const profiles = data.profiles || [];
        const projects = data.projects || [];
        const offers = data.offers || [];
        const apps = data.applications || [];

        const profileByStudent = new Map<string, any>();
        for (const p of profiles as any[]) {
          if (p.student_id && !profileByStudent.has(p.student_id)) {
            profileByStudent.set(p.student_id, p);
          }
        }
        const projectCountByStudent = new Map<string, number>();
        for (const p of projects as any[]) {
          if (p.student_id) projectCountByStudent.set(p.student_id, (projectCountByStudent.get(p.student_id) || 0) + 1);
        }
        const offerCountByStudent = new Map<string, number>();
        for (const o of offers as any[]) {
          if (o.student_id) offerCountByStudent.set(o.student_id, (offerCountByStudent.get(o.student_id) || 0) + 1);
        }
        const appCountByStudent = new Map<string, number>();
        for (const a of apps as any[]) {
          if (a.student_id) appCountByStudent.set(a.student_id, (appCountByStudent.get(a.student_id) || 0) + 1);
        }

        // Build data structure in O(N)
        const formatted: StudentLeaderboardRow[] = (students as any[]).map((s: any) => {
          const profile = profileByStudent.get(s.id);

          return {
            id: s.id,
            name: s.name || "Unknown Student",
            department: s.department || "N/A",
            year: Number(s.year) || 2026,
            avatarUrl: s.avatar_url || null,
            leetcodeCount: profile?.leetcode_count || 0,
            projectsCount: projectCountByStudent.get(s.id) || 0,
            offersCount: offerCountByStudent.get(s.id) || 0,
            applicationsCount: appCountByStudent.get(s.id) || 0,
          };
        });

        setRows(formatted);
      } catch (err) {
        console.error("Failed to load leaderboard:", err);
      } finally {
        setLoading(false);
      }
    }

    fetchLeaderboardData();
  }, []);

  // Single source of truth for department filter; batches derived from dataset
  const departments = useMemo(() => ["All", ...DEFAULT_DEPARTMENTS], []);

  const batches = useMemo(() => {
    const list = new Set(rows.map(r => String(r.year)));
    return ["All", ...Array.from(list).sort()];
  }, [rows]);

  // Sort and filter rows based on tab
  const sortedAndFilteredRows = useMemo(() => {
    let list = [...rows];

    // Filters
    if (searchQuery) {
      list = list.filter(r => r.name.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    if (deptFilter !== "All") {
      list = list.filter(r => r.department === deptFilter);
    }
    if (batchFilter !== "All") {
      list = list.filter(r => String(r.year) === batchFilter);
    }

    // Sort based on tab
    if (tab === "coding") {
      list.sort((a, b) => b.leetcodeCount - a.leetcodeCount || a.name.localeCompare(b.name));
    } else if (tab === "drives") {
      list.sort((a, b) => b.offersCount - a.offersCount || b.applicationsCount - a.applicationsCount || a.name.localeCompare(b.name));
    } else if (tab === "projects") {
      list.sort((a, b) => b.projectsCount - a.projectsCount || a.name.localeCompare(b.name));
    }

    return list;
  }, [rows, tab, searchQuery, deptFilter, batchFilter]);

  const handleExportExcel = async () => {
    const toastId = toast.loading("Exporting Excel...");
    await new Promise(resolve => setTimeout(resolve, 50));
    try {
      const exportRows: Record<string, unknown>[] = [];
      const filename = `Leaderboard_${tab}_Report`;
      
      sortedAndFilteredRows.forEach((row, idx) => {
        const base = {
          "Rank": idx + 1,
          "Student Name": row.name,
          "Department": row.department,
          "Batch Year": row.year
        };

        if (tab === "coding") {
          exportRows.push({ ...base, "LeetCode Solved": row.leetcodeCount });
        } else if (tab === "drives") {
          exportRows.push({
            ...base,
            "Offers Secured": row.offersCount,
            "Applications Submitted": row.applicationsCount
          });
        } else if (tab === "projects") {
          exportRows.push({ ...base, "Projects Count": row.projectsCount });
        }
      });

      exportToExcel(exportRows, filename, tab.toUpperCase());
      toast.success("Excel exported successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export Excel");
    } finally {
      toast.dismiss(toastId);
    }
  };

  const handleExportPDF = async () => {
    const toastId = toast.loading("Exporting PDF...");
    await new Promise(resolve => setTimeout(resolve, 50));
    try {
      const headers: string[] = ["Rank", "Student Name", "Department", "Batch"];
      let rows: (string | number)[][] = [];
      const filename = `Leaderboard_${tab}_Report`;

      if (tab === "coding") {
        headers.push("LeetCode Solved");
        rows = sortedAndFilteredRows.map((row, idx) => [
          String(idx + 1),
          row.name,
          row.department,
          String(row.year),
          String(row.leetcodeCount)
        ]);
      } else if (tab === "drives") {
        headers.push("Offers", "Applications");
        rows = sortedAndFilteredRows.map((row, idx) => [
          String(idx + 1),
          row.name,
          row.department,
          String(row.year),
          String(row.offersCount),
          String(row.applicationsCount)
        ]);
      } else if (tab === "projects") {
        headers.push("Projects Count");
        rows = sortedAndFilteredRows.map((row, idx) => [
          String(idx + 1),
          row.name,
          row.department,
          String(row.year),
          String(row.projectsCount)
        ]);
      }

      await exportToPDF(`Leaderboard - ${tab.toUpperCase()}`, headers, rows, filename);
      toast.success("PDF exported successfully!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to export PDF");
    } finally {
      toast.dismiss(toastId);
    }
  };

  if (loading) {
    return (
      <div className="space-y-8 p-4">
        <Sk.Block className="h-10 w-64 rounded-xl" />
        <Sk.CardGrid count={3} cols={3} />
        <div className="space-y-4">
          <Sk.Block className="h-12 w-full rounded-2xl animate-pulse" />
          <Sk.Block className="h-12 w-full rounded-2xl animate-pulse" />
          <Sk.Block className="h-12 w-full rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header Info */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2">
          <h2 className="font-display text-3xl sm:text-4xl font-black tracking-tighter text-foreground flex items-center gap-3">
            <LuTrophy className="text-primary animate-bounce shrink-0" size={32} />
            <span>Unified <span className="text-primary">Leaderboard.</span></span>
          </h2>
          <p className="font-sans text-sm font-medium text-muted max-w-xl">
            See how you compare with peer students across LeetCode progress, secured placement offers, and developer projects.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 sm:flex border-b border-border-subtle gap-1 sm:gap-8 pt-2">
        {[
          { id: "coding", label: "Coding stats", icon: <LuCode size={15} /> },
          { id: "drives", label: "Placement Drive", icon: <LuBriefcase size={15} /> },
          { id: "projects", label: "Project count", icon: <LuFolder size={15} /> }
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as "coding" | "drives" | "projects")}
            className={cn(
              "pb-3 sm:pb-4 px-1 sm:px-0 text-[10px] sm:text-xs font-black uppercase tracking-tight sm:tracking-widest flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-2 border-b-2 transition-all cursor-pointer text-center",
              tab === t.id
                ? "border-primary text-primary"
                : "border-transparent text-muted hover:text-foreground"
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters Bar */}
      <div className="bg-surface border border-border-subtle p-4 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative w-full md:w-80 group">
          <LuSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-muted group-focus-within:text-primary transition-colors" size={16} />
          <input 
            type="text" 
            placeholder="Search by student name..." 
            className="w-full pl-11 pr-4 py-2.5 rounded-2xl border border-border-subtle bg-background text-sm text-foreground focus:outline-none focus:border-primary transition-all font-medium"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 w-full md:w-auto">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted">
            <LuSlidersHorizontal size={14} />
            Filters:
          </div>
          
          <div className="flex items-center gap-1.5 bg-background border border-border-subtle px-3 py-1.5 rounded-xl">
            <span className="text-[10px] font-black uppercase text-muted tracking-widest shrink-0">Dept</span>
            <SearchableSelect
              options={departments.map(d => ({ value: d, label: d }))}
              value={deptFilter}
              onChange={setDeptFilter}
              searchable={false}
              className="w-24"
              triggerClassName="!bg-transparent !border-0 !p-0 !shadow-none text-xs font-bold"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-background border border-border-subtle px-3 py-1.5 rounded-xl">
            <span className="text-[10px] font-black uppercase text-muted tracking-widest shrink-0">Batch</span>
            <SearchableSelect
              options={batches.map(b => ({ value: b, label: b }))}
              value={batchFilter}
              onChange={setBatchFilter}
              searchable={false}
              className="w-20"
              triggerClassName="!bg-transparent !border-0 !p-0 !shadow-none text-xs font-bold"
            />
          </div>
          {showExport && (
            <ExportDropdown
              onExportExcel={handleExportExcel}
              onExportPDF={handleExportPDF}
            />
          )}
        </div>
      </div>

      {/* Leaderboard Rankings List */}
      <div className="bg-surface border border-border-subtle rounded-3xl overflow-hidden shadow-xl shadow-black/5 divide-y divide-border-subtle/50">
        {sortedAndFilteredRows.map((row, index) => {
          const rank = index + 1;
          const isTop3 = rank <= 3;
          const avatar = row.name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);

          // Dynamic rendering for score
          let scoreText = "";
          let scoreIcon: React.ReactNode = null;

          if (tab === "coding") {
            scoreText = `${row.leetcodeCount} Solved`;
            scoreIcon = <LuCode className="text-primary" size={14} />;
          } else if (tab === "drives") {
            scoreText = `${row.offersCount} Offers (${row.applicationsCount} Apps)`;
            scoreIcon = <LuBriefcase className="text-emerald-500" size={14} />;
          } else if (tab === "projects") {
            scoreText = `${row.projectsCount} Projects`;
            scoreIcon = <LuFolder className="text-purple-500" size={14} />;
          }

          return (
            <div 
              key={row.id} 
              className={cn(
                "flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 sm:p-6 hover:bg-background/40 transition-colors group",
                isTop3 && "bg-primary/[0.005]"
              )}
            >
              <div className="flex items-center gap-3 sm:gap-6 min-w-0 flex-1">
                {/* Rank indicator */}
                <div className="w-8 sm:w-10 flex justify-center shrink-0">
                  {rank === 1 ? (
                    <span className="h-8 w-8 rounded-full bg-yellow-500/10 text-yellow-600 flex items-center justify-center font-black text-sm border border-yellow-500/20">
                      <LuMedal size={16} />
                    </span>
                  ) : rank === 2 ? (
                    <span className="h-8 w-8 rounded-full bg-slate-350/15 text-slate-500 flex items-center justify-center font-black text-sm border border-slate-400/20">
                      <LuMedal size={16} />
                    </span>
                  ) : rank === 3 ? (
                    <span className="h-8 w-8 rounded-full bg-amber-700/10 text-amber-800 flex items-center justify-center font-black text-sm border border-amber-800/20">
                      <LuMedal size={16} />
                    </span>
                  ) : (
                    <span className="text-xs font-black text-muted tracking-tight">#{rank}</span>
                  )}
                </div>

                {/* Avatar */}
                <div className="h-10 w-10 rounded-2xl bg-primary/5 text-primary flex items-center justify-center font-black text-xs shrink-0 group-hover:scale-105 transition-transform border border-border-subtle/50 overflow-hidden">
                  {row.avatarUrl ? (
                    <img src={row.avatarUrl} alt={row.name} className="h-full w-full object-cover" />
                  ) : (
                    avatar
                  )}
                </div>

                {/* Student Info */}
                <div className="min-w-0 flex-1">
                  <h4 className="font-display text-base font-bold tracking-tight group-hover:text-primary transition-colors truncate">
                    {row.name}
                  </h4>
                  <p className="font-sans text-[10px] font-black text-muted uppercase mt-0.5 tracking-widest flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>{row.department}</span>
                    <span className="h-1 w-1 rounded-full bg-muted/40 shrink-0" />
                    <span className="whitespace-nowrap">Batch {row.year}</span>
                  </p>
                </div>
              </div>

              {/* Score output */}
              <div className="self-start sm:self-auto ml-11 sm:ml-0 flex items-center gap-2.5 sm:gap-3 shrink-0 bg-background/50 border border-border-subtle/50 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl shadow-sm">
                {scoreIcon}
                <span className="text-xs font-black uppercase tracking-widest text-foreground">
                  {scoreText}
                </span>
              </div>
            </div>
          );
        })}

        {sortedAndFilteredRows.length === 0 && (
          <div className="py-24 text-center">
            <h4 className="font-display text-xl font-bold tracking-tight">No Rankings Found</h4>
            <p className="text-sm font-semibold text-muted mt-1">Try broadening your filters or search query.</p>
          </div>
        )}
      </div>
    </div>
  );
}
