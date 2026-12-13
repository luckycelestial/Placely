"use client";
import { Sk } from "@/shared/components/ui/skeleton";

import { useState, useEffect, useCallback } from "react";
import { 
  LuUsers, 
  LuBuilding2, 
  LuCalendar, 
  LuTrendingUp, 
  LuLayoutGrid,
  LuList,
  LuArrowUpRight,
  LuChevronDown,
  LuFileText
} from "react-icons/lu";
import { db } from "@/shared/api-client";
import { CompanyLogo } from "@/shared/components/ui/CompanyLogo";
import { cn } from "@/shared/utils/cn";
import { DriveDialog } from "@/modules/placements";
import { toast } from "sonner";

interface DashboardStats {
  totalStudents: number;
  activeDrives: number;
  placedStudents: number;
  averagePackage: number;
  placedPercentage: number;
  totalCompanies: number;
  totalOffers: number;
}

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<DashboardStats>({
    totalStudents: 0,
    activeDrives: 0,
    placedStudents: 0,
    averagePackage: 0,
    placedPercentage: 0,
    totalCompanies: 0,
    totalOffers: 0
  });

  const [recentDrives, setRecentDrives] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isDriveDialogOpen, setIsDriveDialogOpen] = useState(false);
  const currentYear = new Date().getFullYear();
  const [yearFilter, setYearFilter] = useState(String(currentYear));
  const [loading, setLoading] = useState(true);
  const [batchOptions, setBatchOptions] = useState<string[]>([String(currentYear + 1), String(currentYear)]);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [allDrives, dashboardStats, distinctBatches] = await Promise.all([
        db.getDrives(),   // fetch all, filter client-side so null-batch drives show
        db.getDashboardStats(),
        db.getDistinctBatches(),
      ]);

      // Update batch options dynamically (sorted descending: newest first)
      setBatchOptions(distinctBatches);

      // drives with no batch fall under the current year
      const filtered = allDrives.filter((d: any) => {
        const driveBatch = d.batch || String(currentYear);
        return driveBatch === yearFilter;
      });

      setRecentDrives(filtered.slice(0, 4));
      
      // Merge real stats with some mock calculation if needed
      setStats({
        totalStudents: dashboardStats.totalStudents,
        totalCompanies: dashboardStats.totalCompanies,
        activeDrives: dashboardStats.totalDrives,
        totalOffers: dashboardStats.totalOffers,
        placedStudents: (dashboardStats as any).placedStudents || 0,
        averagePackage: dashboardStats.averagePackage,
        placedPercentage: dashboardStats.totalStudents > 0 
          ? Math.round((((dashboardStats as any).placedStudents || 0) / dashboardStats.totalStudents) * 100) 
          : 0
      });

    } catch (error) {
      console.error("Failed to load dashboard data:", error);
      toast.error("Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  }, [currentYear, yearFilter]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  if (loading) return (
    <div className="space-y-8 animate-pulse">
      {/* Stats Grid */}
      <Sk.StatCardGrid count={3} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <div className="flex items-center justify-between">
            <Sk.Block className="h-7 w-48" />
            <Sk.Block className="h-10 w-32 rounded-2xl" />
          </div>
          <Sk.ListItems count={4} />
        </div>
        <div className="space-y-6">
          <Sk.SidebarWidget />
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-8">
      {/* Stats Grid - 4 Core KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard 
          title="Students (Placed / Total)" 
          value={`${stats.placedStudents} / ${stats.totalStudents}`} 
          icon={LuUsers} 
          trend="+8%" 
          color="indigo"
        />
        <StatCard 
          title="Active Drives" 
          value={stats.activeDrives.toString()} 
          icon={LuBuilding2} 
          trend="+5" 
          color="emerald"
        />
        <StatCard 
          title="Avg Package" 
          value={`${stats.averagePackage} LPA`} 
          icon={LuTrendingUp} 
          trend="+1.2" 
          color="amber"
        />
        <StatCard 
          title="Total Offers" 
          value={stats.totalOffers.toString()} 
          icon={LuFileText} 
          trend="+24" 
          color="purple"
        />
      </div>

      {/* Main Content: Recent Drives */}
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-1 bg-primary rounded-full"></div>
            <h2 className="text-xl font-black tracking-tight text-foreground uppercase">Recent Drives</h2>
          </div>
          
          {/* Premium Filters */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <div className="relative">
              <button
                onClick={() => {
                  const el = document.getElementById('batch-dropdown');
                  if (el) el.classList.toggle('hidden');
                }}
                className="flex items-center gap-3 bg-surface border border-border-subtle rounded-2xl px-4 py-2.5 shadow-sm hover:border-primary transition-all group"
              >
                <LuCalendar size={14} className="text-primary" />
                <span className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Batch {yearFilter}
                </span>
                <LuChevronDown size={14} className="text-muted group-hover:text-primary transition-colors" />
              </button>
              
              <div 
                id="batch-dropdown"
                className="absolute right-0 mt-2 w-48 bg-surface border border-border-subtle rounded-2xl shadow-2xl hidden z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
              >
                {batchOptions.map((year) => (
                  <button
                    key={year}
                    onClick={() => {
                      setYearFilter(year);
                      document.getElementById('batch-dropdown')?.classList.add('hidden');
                    }}
                    className={cn(
                      "w-full text-left px-4 py-3 text-[10px] font-black uppercase tracking-widest transition-colors hover:bg-primary/5",
                      yearFilter === year ? "text-primary bg-primary/5" : "text-muted"
                    )}
                  >
                    Batch {year}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center bg-surface border border-border-subtle rounded-xl p-1 shadow-sm">
              <button 
                onClick={() => setViewMode('grid')}
                className={cn(
                  "p-1.5 rounded-lg transition-all",
                  viewMode === 'grid' ? "bg-primary text-background shadow-md shadow-primary/20" : "text-muted hover:text-foreground"
                )}
              >
                <LuLayoutGrid size={16} />
              </button>
              <button 
                onClick={() => setViewMode('list')}
                className={cn(
                  "p-1.5 rounded-lg transition-all",
                  viewMode === 'list' ? "bg-primary text-background shadow-md shadow-primary/20" : "text-muted hover:text-foreground"
                )}
              >
                <LuList size={16} />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-48 bg-surface/50 animate-pulse border border-border-subtle rounded-3xl"></div>
            ))}
          </div>
        ) : (
          <div className={cn(
            "grid gap-4",
            viewMode === 'grid' ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"
          )}>
            {recentDrives.map((drive) => (
              <DriveCard key={drive.id} drive={drive} viewMode={viewMode} />
            ))}
            {recentDrives.length === 0 && (
              <div className="col-span-full py-12 flex flex-col items-center justify-center bg-surface/50 border-2 border-dashed border-border-subtle rounded-3xl">
                <LuBuilding2 size={40} className="text-muted mb-4" />
                <p className="text-muted font-bold">No drives found for this batch</p>
                <button 
                  onClick={() => setIsDriveDialogOpen(true)}
                  className="mt-4 text-primary font-black text-sm uppercase hover:underline"
                >
                  Create your first drive
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Drive Dialog */}
      <DriveDialog 
        isOpen={isDriveDialogOpen} 
        onClose={() => {
          setIsDriveDialogOpen(false);
          loadDashboardData();
        }}
        onSuccess={() => {
          setIsDriveDialogOpen(false);
          loadDashboardData();
        }}
      />
    </div>
  );
}

function StatCard({ title, value, icon: Icon, trend, color, className }: any) {
  const colorMap: any = {
    indigo: "text-indigo-600 bg-indigo-50 border-indigo-200/60 dark:text-indigo-400 dark:bg-indigo-500/15 dark:border-indigo-500/20",
    emerald: "text-emerald-600 bg-emerald-50 border-emerald-200/60 dark:text-emerald-400 dark:bg-emerald-500/15 dark:border-emerald-500/20",
    cyan: "text-cyan-600 bg-cyan-50 border-cyan-200/60 dark:text-cyan-400 dark:bg-cyan-500/15 dark:border-cyan-500/20",
    amber: "text-amber-600 bg-amber-50 border-amber-200/60 dark:text-amber-400 dark:bg-amber-500/15 dark:border-amber-500/20",
    purple: "text-purple-600 bg-purple-50 border-purple-200/60 dark:text-purple-400 dark:bg-purple-500/15 dark:border-purple-500/20",
    primary: "text-indigo-600 bg-indigo-50 border-indigo-200/60 dark:text-indigo-400 dark:bg-indigo-500/15 dark:border-indigo-500/20"
  };

  return (
    <div className={cn(
      "bg-surface border border-border-subtle rounded-3xl p-5 md:p-6 hover:border-primary/30 transition-all group shadow-xs flex flex-col",
      className
    )}>
      <div className="flex items-start justify-between">
        <div className={cn("p-2.5 md:p-3 rounded-2xl border transition-all group-hover:scale-110 shadow-2xs", colorMap[color] || colorMap.indigo)}>
          <Icon size={20} className="md:size-6" />
        </div>
        <div className={cn(
          "px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-tight",
          trend.startsWith('+') ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"
        )}>
          {trend}
        </div>
      </div>
      <div className="mt-4">
        <p className="text-muted text-[10px] md:text-xs font-black uppercase tracking-widest leading-none mb-1.5">{title}</p>
        <h3 className="text-2xl md:text-3xl font-black tracking-tighter text-foreground">{value}</h3>
      </div>
    </div>
  );
}

function DriveCard({ drive, viewMode }: { drive: any, viewMode: 'grid' | 'list' }) {
  const companyName = drive.companies?.name || drive.companyName || 'Unknown Company';
  const jobRole = drive.role_title || drive.roleTitle || 'Unknown Role';
  const driveDate = drive.created_at || drive.createdAt || new Date().toISOString();
  const status = drive.status || 'draft';
  const applicationsCount = drive.applications?.length || 0;

  return (
    <div className={cn(
      "bg-surface border border-border-subtle rounded-3xl p-5 hover:border-primary/50 transition-all group shadow-sm",
      viewMode === 'list' && "flex items-center justify-between"
    )}>
      <div className={cn("flex gap-4", viewMode === 'list' && "items-center flex-1")}>
        <div className="group-hover:rotate-3 transition-transform shrink-0">
          <CompanyLogo name={companyName} size={56} rounded="rounded-2xl" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-base font-black text-foreground truncate tracking-tight">{companyName}</h3>
            <span className={cn(
              "px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest",
              status === 'published' ? "bg-green-500/10 text-green-500" : "bg-muted/10 text-muted"
            )}>
              {status}
            </span>
          </div>
          <p className="text-xs font-bold text-muted truncate uppercase tracking-tighter">{jobRole}</p>
          
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-black text-muted/60 uppercase tracking-tight">
              <LuCalendar size={12} className="text-primary" />
              {new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(driveDate))}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-black text-muted/60 uppercase tracking-tight">
              <LuUsers size={12} className="text-primary" />
              {applicationsCount} APPLIED
            </div>
          </div>
        </div>
      </div>
      
      <div className={cn(
        "mt-4 pt-4 border-t border-border-subtle/50 flex items-center justify-between",
        viewMode === 'list' && "mt-0 pt-0 border-t-0 ml-4 shrink-0"
      )}>
        <div className="flex -space-x-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-6 w-6 rounded-full border-2 border-surface bg-primary/10 flex items-center justify-center text-[8px] font-bold text-primary shadow-sm">
              S{i}
            </div>
          ))}
          <div className="h-6 w-6 rounded-full border-2 border-surface bg-muted/10 flex items-center justify-center text-[8px] font-bold text-muted shadow-sm">
            +12
          </div>
        </div>
        <button className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary hover:bg-primary hover:text-background hover:scale-110 active:scale-95 transition-all shadow-sm">
          <LuArrowUpRight size={18} />
        </button>
      </div>
    </div>
  );
}
