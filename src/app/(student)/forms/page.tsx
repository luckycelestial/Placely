"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  LuCheck,
  LuClock,
  LuFileText,
  LuLock,
} from "react-icons/lu";

interface StudentFormItem {
  id: string;
  title: string;
  description: string | null;
  status: "PUBLISHED" | "CLOSED";
  deadline: string | null;
  allowViewOwnResponse: boolean;
  questionCount: number;
  hasSubmitted: boolean;
  submittedAt: string | null;
  isExpired: boolean;
}

export default function StudentFormsPage() {
  const [forms, setForms] = useState<StudentFormItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/forms");
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load forms.");
        if (active) setForms(json.data || []);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load forms.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6 pt-2 pb-10 px-4 max-w-5xl mx-auto">
      <div>
        <h1 className="font-display text-3xl md:text-4xl font-black tracking-tight text-foreground">
          Placement <span className="text-primary">Forms.</span>
        </h1>
        <p className="mt-1.5 text-sm md:text-base text-muted">
          Complete surveys, feedback, and placement registration forms assigned to you.
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="app-card p-6 h-40 animate-pulse" />
          ))}
        </div>
      ) : forms.length === 0 ? (
        <div className="app-card p-12 text-center space-y-2.5">
          <LuFileText size={32} className="mx-auto text-muted" />
          <h3 className="font-display text-lg font-bold text-foreground">
            No Forms Assigned
          </h3>
          <p className="text-xs text-muted max-w-md mx-auto">
            There are no active placement forms for your department or batch right now.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {forms.map((f) => {
            const isClosedOrExpired = f.status === "CLOSED" || f.isExpired;
            return (
              <Link
                key={f.id}
                href={`/forms/${f.id}`}
                className="app-card p-6 flex flex-col justify-between gap-4 hover:border-primary/60 transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    {f.hasSubmitted ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-3 py-0.5 text-[11px] font-bold">
                        <LuCheck size={12} />
                        Submitted
                      </span>
                    ) : isClosedOrExpired ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-3 py-0.5 text-[11px] font-bold">
                        <LuLock size={12} />
                        {f.status === "CLOSED" ? "Closed" : "Deadline Passed"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-3 py-0.5 text-[11px] font-bold">
                        Open
                      </span>
                    )}

                    <span className="text-xs font-semibold text-muted">
                      {f.questionCount} questions
                    </span>
                  </div>

                  <h2 className="font-display text-lg font-black text-foreground">
                    {f.title}
                  </h2>

                  {f.description && (
                    <p className="text-xs text-muted line-clamp-2">{f.description}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-border-subtle flex items-center justify-between text-xs">
                  <span className="text-muted inline-flex items-center gap-1.5">
                    <LuClock size={13} />
                    {f.deadline
                      ? `Due ${new Date(f.deadline).toLocaleDateString()}`
                      : "No deadline"}
                  </span>
                  <span className="font-bold text-primary">
                    {f.hasSubmitted
                      ? f.allowViewOwnResponse
                        ? "View Response →"
                        : "Submitted"
                      : isClosedOrExpired
                        ? "View Status →"
                        : "Fill Form →"}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
