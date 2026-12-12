"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export default function NewAdminFormPage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a form title.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          questions: [],
          targetType: "ALL",
          allowViewOwnResponse: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create form.");
      toast.success("Draft form created.");
      router.push(`/admin/forms/${json.data.id}/edit`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create form.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6 py-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl font-black tracking-tight text-foreground">
            Create <span className="text-primary">New Form.</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Start with a title and description, then add questions in the drag-and-drop builder.
          </p>
        </div>
        <Link href="/admin/forms" className="btn-outline py-2 px-4 text-xs">
          Cancel
        </Link>
      </div>

      <form onSubmit={handleCreate} className="app-card p-6 md:p-8 space-y-5">
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-2">
            Form Title *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., 2027 Batch Placement Willingness & Skill Survey"
            className="w-full rounded-xl border border-border-subtle bg-background px-4 py-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-2">
            Description / Instructions
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Provide instructions or context for students..."
            className="w-full rounded-xl border border-border-subtle bg-background px-4 py-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Link href="/admin/forms" className="btn-outline py-2.5 px-5 text-xs">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary py-2.5 px-6 text-xs disabled:opacity-60"
          >
            {submitting ? "Creating..." : "Create & Open Builder"}
          </button>
        </div>
      </form>
    </div>
  );
}
