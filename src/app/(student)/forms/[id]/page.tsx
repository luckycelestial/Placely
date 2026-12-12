"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { LuCheck, LuClock, LuLock } from "react-icons/lu";
import { FormRenderer } from "@/modules/forms/components/FormRenderer";
import type { FormAnswersMap, FormQuestion } from "@/modules/forms/schemas/form-schema";

interface StudentFormDetail {
  id: string;
  title: string;
  description: string | null;
  status: "PUBLISHED" | "CLOSED";
  schemaVersion: number;
  questions: FormQuestion[];
  deadline: string | null;
  allowViewOwnResponse: boolean;
  isExpired: boolean;
  hasSubmitted: boolean;
  submittedAt: string | null;
  ownResponse: {
    id: string;
    submittedAt: string;
    schemaVersion: number;
    answers: FormAnswersMap;
  } | null;
}

export default function StudentFormDetailPage() {
  const params = useParams<{ id: string }>();
  const formId = params?.id;

  const [form, setForm] = useState<StudentFormDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!formId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/forms/${formId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load form.");
      setForm(json.data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load form.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleSubmit = async (answers: FormAnswersMap) => {
    if (!formId) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/forms/${formId}/responses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to submit response.");
      }
      toast.success("Your response has been submitted!");
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto py-8 px-4 space-y-4">
        <div className="app-card h-32 animate-pulse" />
        <div className="app-card h-44 animate-pulse" />
      </div>
    );
  }

  if (error || !form) {
    return (
      <div className="max-w-lg mx-auto my-10 px-4">
        <div className="app-card p-8 text-center space-y-4">
          <h2 className="font-display text-xl font-black text-foreground">
            Form Unavailable
          </h2>
          <p className="text-sm text-muted">{error || "Form not found."}</p>
          <Link href="/forms" className="btn-primary py-2.5 px-5 text-xs inline-flex">
            Back to Forms
          </Link>
        </div>
      </div>
    );
  }

  const isClosedOrExpired = form.status === "CLOSED" || form.isExpired;

  return (
    <div className="max-w-3xl mx-auto pt-2 pb-12 px-4 space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <Link href="/forms" className="btn-outline py-2 px-4 text-xs">
          ← Back to Forms
        </Link>
        {form.deadline && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
            <LuClock size={14} />
            Deadline: {new Date(form.deadline).toLocaleString()}
          </span>
        )}
      </div>

      {form.hasSubmitted ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 flex items-start gap-3">
            <div className="h-8 w-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <LuCheck size={16} />
            </div>
            <div>
              <h3 className="font-display text-base font-black text-emerald-950">
                Response Recorded
              </h3>
              <p className="text-xs text-emerald-900 mt-0.5">
                You submitted this form on{" "}
                {form.submittedAt ? new Date(form.submittedAt).toLocaleString() : "record"}.
                {!form.allowViewOwnResponse &&
                  " Response viewing is disabled for this form."}
              </p>
            </div>
          </div>

          {form.allowViewOwnResponse && form.ownResponse && (
            <FormRenderer
              title={form.title}
              description={form.description}
              questions={form.questions}
              initialAnswers={form.ownResponse.answers}
              readOnly
            />
          )}
        </div>
      ) : isClosedOrExpired ? (
        <div className="app-card p-8 text-center space-y-3">
          <LuLock size={28} className="mx-auto text-amber-600" />
          <h2 className="font-display text-xl font-black text-foreground">
            {form.title}
          </h2>
          <p className="text-sm text-muted">
            {form.status === "CLOSED"
              ? "This form has been closed by placement staff and is no longer accepting responses."
              : "The submission deadline for this form has passed."}
          </p>
        </div>
      ) : (
        <FormRenderer
          title={form.title}
          description={form.description}
          questions={form.questions}
          submitting={submitting}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
