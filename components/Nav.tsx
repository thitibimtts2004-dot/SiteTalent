"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { scopeFrom, scopeQuery } from "@/lib/scope";

/** Grid icon (dashboard). Inline SVG: no icon dependency, inherits currentColor. */
function IconGrid({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className={className} aria-hidden>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

const LINKS = [
  { href: "/", label: "ภาพรวม" },
  { href: "/operations", label: "งานแรงงาน" },
  { href: "/account", label: "บัญชีของฉัน" },
] as const;

/**
 * Side navigation (lg+): a sticky full-height rail with brand, links and a footer
 * slot (the data-status line, rendered on the server and passed in). Below lg it
 * collapses to a compact top bar so phones keep the full width for charts.
 */
type NavProps = { footer?: React.ReactNode; orgAdmin?: boolean };

export default function Nav({ footer, orgAdmin }: NavProps) {
  // useSearchParams needs a Suspense boundary; the fallback is the same nav without scope
  return (
    <Suspense fallback={<NavBar query="" footer={footer} orgAdmin={orgAdmin} />}>
      <ScopedNav footer={footer} orgAdmin={orgAdmin} />
    </Suspense>
  );
}

/** Links carry the current ?site=&contractor= so the scope survives page switches (T-008). */
function ScopedNav({ footer, orgAdmin }: NavProps) {
  const params = useSearchParams();
  return <NavBar query={scopeQuery(scopeFrom(params))} footer={footer} orgAdmin={orgAdmin} />;
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6C3BE0] to-[#E8722C] text-sm font-bold text-white shadow-sm">
        ST
      </div>
      <div className="leading-tight">
        <div className="font-semibold text-slate-900">SiteTalent</div>
        <div className="text-[11px] text-slate-500">ทักษะผู้รับเหมา</div>
      </div>
    </div>
  );
}

function NavBar({ query, footer, orgAdmin }: NavProps & { query: string }) {
  const path = usePathname();
  const links = orgAdmin ? [...LINKS, { href: "/accounts", label: "ผู้ใช้และโครงการ" }] : LINKS;
  const menu = links.map((l) => {
    const active = path === l.href || (l.href !== "/" && path.startsWith(l.href + "/"));
    return (
      <Link
        key={l.href}
        href={l.href === "/" ? l.href + query : l.href}
        aria-current={active ? "page" : undefined}
        className={`flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
          active
            ? "bg-purple-50 text-[#6C3BE0] ring-1 ring-inset ring-purple-100"
            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        }`}
      >
        {l.href === "/" && <IconGrid />}
        {l.label}
      </Link>
    );
  });
  return (
    <aside className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center gap-4 px-4 py-3 lg:block lg:px-5 lg:py-6">
        <Brand />
        <div className="hidden px-1 pb-2 pt-8 text-[11px] font-medium uppercase tracking-wider text-slate-400 lg:block">
          เมนู
        </div>
        <nav aria-label="เมนูหลัก" className="hidden flex-col gap-1 lg:flex">{menu}</nav>
        <details className="ml-auto lg:hidden">
          <summary className="cursor-pointer rounded-lg border border-purple-100 bg-purple-50 px-3 py-2 text-sm font-medium text-[#6C3BE0]">
            เมนู
          </summary>
          <nav aria-label="เมนูหลัก" className="absolute right-4 top-full flex min-w-44 flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
            {menu}
          </nav>
        </details>
      </div>
      {footer && (
        <div className="hidden border-t border-slate-100 px-5 py-4 text-xs leading-relaxed text-slate-500 lg:mt-auto lg:block">
          {footer}
        </div>
      )}
    </aside>
  );
}
