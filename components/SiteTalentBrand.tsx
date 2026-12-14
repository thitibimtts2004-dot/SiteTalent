export function SiteTalentBrand() {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-700 font-bold text-white lg:bg-white/15 lg:ring-1 lg:ring-white/25">
        <svg viewBox="0 0 24 24" fill="none" className="size-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h16M6 20V9l6-5 6 5v11M9 11h2m2 0h2m-6 4h2m2 0h2" />
        </svg>
      </span>
      <div className="min-w-0">
        <p className="text-lg font-bold leading-tight">SiteTalent</p>
        <p className="mt-0.5 text-xs font-medium text-slate-600 lg:text-violet-200">ระบบจัดการแรงงานโครงการก่อสร้าง</p>
      </div>
    </div>
  );
}

export function SiteTalentMark({ gridId }: { gridId: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 400 230" fill="none" className="pointer-events-none absolute -bottom-5 -right-8 h-[230px] w-[400px] max-w-none">
      <defs>
        <pattern id={gridId} width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0v24" stroke="#c4b5fd" strokeOpacity=".18" />
        </pattern>
      </defs>
      <rect width="400" height="230" fill={`url(#${gridId})`} />
      <path d="M82 206V121l75-43 74 43v85M231 159l78-45 72 42v50M157 79V41l47-28 47 28v112M82 121l75 44 74-44m-74 44v42m0-166 47 28 47-28m-47 28v35m27 55 78 44 72-47m-72 47v9M52 206h336" stroke="#ddd6fe" strokeOpacity=".68" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="m157 78 47 27 47-27m-94 87 0 40m74-84v84m78-90v88" stroke="#a78bfa" strokeOpacity=".7" strokeDasharray="4 5" />
      <path d="M58 171h12m-6-6v12m268-97h12m-6-6v12M268 36h12m-6-6v12" stroke="#f4bf90" strokeOpacity=".95" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
