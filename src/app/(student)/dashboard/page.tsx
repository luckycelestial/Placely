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
import { ProfileReminder, getMissingProfileItems } from "@/modules/students";
import { ActiveDrives } from "@/modules/placements";
import { isStudentInAudience } from "@/modules/communications";
import { db } from "@/shared/api-client";
import { getActiveStudentId, isValidUuid } from "@/modules/auth";
import { getBatchRangeFromYear } from "@/shared/utils";



interface StudentProfile {
  id?: string;
  name?: string;
  cgpa?: number | null;
  semester_cgpa?: Record<string, unknown> | null;
  has_resume?: boolean;
  projects_count?: number;
  users?: {
    name?: string;
  };
  student_profiles?: Array<{
    resume_url?: string | null;
    specializations?: unknown;
    linkedin_url?: string | null;
    github_url?: string | null;
  }>;
}

export default function DashboardPage() {
  const [stats, setStats] = useState({
    applicationsCount: 0,
    offersCount: 0,
    interviewsCount: 0,
    tasksCount: 0
  });
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      const studentId = getActiveStudentId();
      if (!studentId || !isValidUuid(studentId)) {
        setLoading(false);
        return;
      }
      try {
        
        const [statsData, profileData, noticesData] = await Promise.all([
          db.getStudentDashboardStats(studentId),
          db.getStudentProfile(studentId),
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
  const nestedProfile = Array.isArray(profile?.student_profiles) ? profile.student_profiles[0] : undefined;
  const missingItems = profile
    ? getMissingProfileItems({
        cgpa: profile.cgpa,
        semester_cgpa: profile.semester_cgpa,
        has_resume: profile.has_resume,
        projects_count: profile.projects_count,
        resume_url: nestedProfile?.resume_url,
        specializations: nestedProfile?.specializations,
        linkedin_url: nestedProfile?.linkedin_url,
        github_url: nestedProfile?.github_url,
      })
    : [];

  return (
    <div className="space-y-8 pt-2 pb-6 px-0 sm:px-4 max-w-7xl mx-auto">
      {/* Welcome Section */}
      <section className="relative">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-black tracking-tighter text-foreground leading-tight">
              Welcome back, <span className="text-primary">{firstName}.</span>
            </h2>
            <p className="font-sans text-sm sm:text-lg md:text-xl font-medium mt-1 sm:mt-2 text-muted max-w-2xl leading-relaxed">
              Track active placement drives, applications, and profile details in one place.
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            <Link href="/progress" className="btn-primary py-3 px-6 text-sm">
              View Roadmap
              <LuArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
        <Link href="/progress" className="block h-full transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Applications" 
            value={stats.applicationsCount} 
            icon={LuFileText} 
            trend={{ value: "Active Stream", isUp: true }}
          />
        </Link>
        <Link href="#notifications" className="block h-full transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Active Alerts" 
            value={stats.tasksCount} 
            icon={LuBell} 
            description="Bulletin & Action alerts"
          />
        </Link>
        <Link href="/progress" className="block h-full transition-transform hover:scale-[1.02]">
          <StatCard 
            title="Interviews" 
            value={stats.interviewsCount} 
            icon={LuSend} 
            description="Across stages"
          />
        </Link>
        <Link href="/progress" className="block h-full transition-transform hover:scale-[1.02]">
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
        </div>

        {/* Sidebar Content (Right) */}
        <div className="space-y-8">
          <ProfileReminder studentId={profile?.id} missingItems={missingItems} />
        </div>
      </div>
    </div>
  );
}
