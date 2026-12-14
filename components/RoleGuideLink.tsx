import Link from "next/link";

export default function RoleGuideLink({audience,className=""}:{audience:"admin"|"assessor";className?:string}) {
  const admin=audience==="admin";
  return <Link href={`/guide/${audience}`} prefetch={false} {...(!admin?{target:"_blank",rel:"noopener noreferrer"}:{})}
    className={"inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-1 text-sm font-semibold underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 "+className}>
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 6v14m0-14C9 4 6 4 3 5v14c3-1 6-1 9 1m0-14c3-2 6-2 9-1v14c-3-1-6-1-9 1"/>
    </svg>
    {admin?"คู่มือสำหรับผู้ดูแล":"คู่มือสำหรับผู้เสนอประเมิน"}
    {!admin&&<span className="sr-only"> (เปิดแท็บใหม่)</span>}
  </Link>;
}
