"use client";
import { Sk } from "@/shared/components/ui/skeleton";

import { useState, useEffect } from "react";
import { 
  LuFileText, 
  LuSend, 
  LuAward,
  LuArrowRight,
  LuBell
} from "react-icons/lu";
import Link from "next/link";
import { StatCard } from "@/shared/components/ui/stat-card";
import { ProfileCompleteness } from "@/modules/students";
import { ActiveDrives } from "@/modules/placements";
import { isStudentInAudience } from "@/modules/communications";
import { db } from "@/shared/api-client";
import { getActiveStudentId, isValidUuid } from "@/modules/auth";
import { getBatchRangeFromYear } from "@/shared/utils";



interface StudentProfile {
  name?: string;
  users?: {
    name?: string;
  };
  profile_completion?: number;
}

interface Activity {
  job_drives?: {
    companies?: {
      name?: string;
    };
    role_title?: string;
  };
  applied_at: string;
  status: string;
}

export default function DashboardPage() {
  const [stats, setStats] = useState({
    applicationsCount: 0,
    offersCount: 0,
    interviewsCount: 0,
    tasksCount: 0
  });
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      const studentId = getActiveStudentId();
      if (!studentId || !isValidUuid(studentId)) {
        setLoading(false);
        return;
      }
      try {
        
        const [statsData, profileData, activityData, noticesData] = await Promise.all([
          db.getStudentDashboardStats(studentId),
          db.getStudentProfile(studentId),
          db.getStudentActivity(studentId),
          db.getNotices()
        ]);

        let filteredNotices = noticesData || [];
        if (profileData) {
          let studentBatchLabel = "";
          if (profileData.year) {
            const range = getBatchRangeFromYear(profileData.year);
            studentBatchLabel = `${range.startYear}-${range.endYear}`;
          }

          const profObj = Array.isArray(profileData.student_profiles)
            ? profileData.student_profiles[0]
            : profileData.student_profiles;
          const specializations = profObj?.specializations || [];

          let placementGroup = "";
          const rawPref = profObj?.work_mode_preference || profileData.student_preferences?.work_mode_preference || "";
          if (rawPref.trim().startsWith('{')) {
            try {
              const parsed = JSON.parse(rawPref);
              placementGroup = parsed["placement_groups"] || parsed["placement_group"] || "";
            } catch {}
          } else {
            placementGroup = rawPref;
          }

          filteredNotices = (noticesData || []).filter((notice: any) => {
            return isStudentInAudience(
              {
                department: profileData.department || undefined,
                batch: studentBatchLabel || undefined,
                specializations,
                placementGroup: placementGroup || undefined
              },
              notice.audience
            );
          });
        }

        setStats({
          ...statsData,
          tasksCount: filteredNotices.length
        });
        setProfile(profileData);
        setActivities(activityData);
      } catch (error) {
        console.error("Failed to load dashboard data:", error);
      } finally {
        setLoading(false);
      }
    }
    loadDashboardData();
  }, []);

  if (loading) return (
    <div className="space-y-8 pt-2 pb-6 px-4 max-w-7xl mx-auto">
      {/* Welcome skeleton */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-3">
          <Sk.Block className="h-3 w-32" />
          <Sk.Block className="h-12 w-80" />
          <Sk.Block className="h-4 w-96" />
        </div>
        <div className="flex gap-2">
          <Sk.Block className="h-12 w-12 rounded-2xl" />
          <Sk.Block className="h-12 w-36 rounded-full" />
        </div>
      </div>
      {/* Stats skeleton */}
      <Sk.StatCardGrid count={4} />
      {/* Main + sidebar */}
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-8">
          <Sk.ListItems count={4} />
          <Sk.ListItems count={3} />
        </div>
        <div className="space-y-6">
          <Sk.SidebarWidget />
          <Sk.SidebarWidget />
        </div>
      </div>
    </div>
  );

  const firstName = (profile?.name || profile?.users?.name)?.split(' ')[0] || 'Student';

  return (
    <div className="space-y-8 pt-2 pb-6 px-4 max-w-7xl mx-auto">
      {/* Welcome Section */}
      <section className="relative">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="font-display text-4xl md:text-5xl font-black tracking-tighter text-foreground leading-tight">
              Welcome back, <span className="text-primary">{firstName}.</span>
            </h2>
            <p className="font-sans text-lg md:text-xl font-medium mt-2 text-muted max-w-2xl leading-relaxed">
              Your placement journey is <span className="highlight font-bold text-foreground">{profile?.profile_completion || 0}% complete.</span> You&apos;re making incredible progress!
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            <Link href="/notifications" className="h-12 w-12 rounded-2xl bg-surface border border-border-subtle flex items-center justify-center text-muted relative cursor-pointer hover:bg-background transition-colors group">
              <LuBell size={20} />
              {stats.tasksCount > 0 && (
                <div className="absolute top-3 right-3 h-2.5 w-2.5 rounded-full bg-primary border-2 border-surface animate-bounce" />
              )}
            </Link>
            <Link href="/progress" className="btn-primary py-3 px-6 text-sm">
              View Roadmap
              <LuArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      {/* Stats Grid */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/progress" className="block transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Applications" 
            value={stats.applicationsCount} 
            icon={LuFileText} 
            trend={{ value: "Active Stream", isUp: true }}
          />
        </Link>
        <Link href="#notifications" className="block transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Active Alerts" 
            value={stats.tasksCount} 
            icon={LuBell} 
            description="Bulletin & Action alerts"
          />
        </Link>
        <Link href="/progress" className="block transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Interviews" 
            value={stats.interviewsCount} 
            icon={LuSend} 
            description="Across stages"
          />
        </Link>
        <Link href="/progress" className="block transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Offers" 
            value={stats.offersCount} 
            icon={LuAward} 
            trend={{ value: stats.offersCount > 0 ? "New!" : "Ongoing", isUp: true }}
          />
        </Link>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        {/* Main Content (Left) */}
        <div className="lg:col-span-2 space-y-8">
          {/* Active Drives */}
          <ActiveDrives />
          
          {/* Recent Activity */}
          <div className="app-card overflow-hidden">
            <div className="px-8 py-6 border-b border-border-subtle bg-background/30 flex items-center justify-between">
              <h3 className="font-display text-xl font-bold tracking-tight">Live Dispatch</h3>
              <div className="flex items-center gap-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted">Real-time Stream</span>
                <div className="h-2 w-2 rounded-full bg-primary animate-ping" />
              </div>
            </div>
            <div className="divide-y border-border-subtle">
              {activities.map((activity, i) => (
                <div key={i} className="flex items-center gap-5 p-6 hover:bg-background/50 transition-colors group">
                  <div className="h-10 w-10 rounded-xl bg-surface border border-border-subtle flex items-center justify-center transition-all group-hover:scale-110 text-primary">
                    <LuFileText size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-display text-base font-bold tracking-tight group-hover:text-primary transition-colors truncate">
                      Applied to {activity.job_drives?.companies?.name} for {activity.job_drives?.role_title}
                    </p>
                    <p className="font-sans text-[10px] font-bold text-muted uppercase mt-0.5 tracking-widest">
                      {db.formatRelativeTime(activity.applied_at)} • Status: {activity.status}
                    </p>
                  </div>
                  <Link href="/progress" className="h-10 w-10 rounded-full border border-border-subtle flex items-center justify-center text-muted group-hover:text-primary group-hover:border-primary transition-all flex-shrink-0">
                    <LuArrowRight size={20} />
                  </Link>
                </div>
              ))}
              {activities.length === 0 && (
                <div className="p-12 text-center text-muted text-sm">No recent activity found.</div>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar Content (Right) */}
        <div className="space-y-8">
          {/* Profile Metrics */}
          <ProfileCompleteness 
            percentage={profile?.profile_completion || 0} 
            missingItems={(profile?.profile_completion ?? 0) < 100 ? [
              "Upload latest resume",
              "Verify phone number",
              "Add project details"
            ] : []}
          />
        </div>
      </div>
    </div>
  );
}
