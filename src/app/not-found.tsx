import Link from "next/link";
import { LuArrowLeft, LuShieldAlert } from "react-icons/lu";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-surface border border-border-subtle rounded-3xl p-8 text-center space-y-5 shadow-xl">
        <div className="h-14 w-14 mx-auto rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
          <LuShieldAlert size={28} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-primary">404 • Not Found</p>
          <h1 className="text-2xl font-black tracking-tight">Page not found</h1>
          <p className="text-sm text-muted">
            The page you requested does not exist or may have been moved.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider hover:opacity-90 transition-opacity"
        >
          <LuArrowLeft size={14} />
          <span>Back to Placely</span>
        </Link>
      </div>
    </div>
  );
}
