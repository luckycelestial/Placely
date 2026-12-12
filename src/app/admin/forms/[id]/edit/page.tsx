"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  FormBuilderClient,
  type AdminFormDetail,
} from "@/modules/forms/components/FormBuilderClient";

export default function EditAdminFormPage() {
  const params = useParams<{ id: string }>();
  const formId = params?.id;
  const [form, setForm] = useState<AdminFormDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!formId) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/forms/${formId}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load form.");
        if (active) setForm(json.data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load form.";
        if (active) setError(msg);
        toast.error(msg);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [formId]);

  if (loading) {
    return (
      <div className="space-y-4 py-6">
        <div className="app-card h-16 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-3 app-card h-80 animate-pulse" />
          <div className="lg:col-span-6 app-card h-96 animate-pulse" />
          <div className="lg:col-span-3 app-card h-80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !form) {
    return (
      <div className="app-card p-10 text-center space-y-4 my-8 max-w-lg mx-auto">
        <h2 className="font-display text-xl font-black text-foreground">
          Unable to Load Form
        </h2>
        <p className="text-sm text-muted">{error || "Form not found."}</p>
        <Link href="/admin/forms" className="btn-primary py-2.5 px-5 text-xs inline-flex">
          Back to Forms
        </Link>
      </div>
    );
  }

  return <FormBuilderClient initialForm={form} />;
}
