"use client";

import { useState } from "react";
import type { ProjectSummary } from "@/lib/project-overview";

const stateText = {
  unmapped: "โครงการนี้ยังไม่ได้เชื่อมกับรายงานประเมินเดิม หรือชื่อไซต์ซ้ำ กรุณาติดต่อผู้ดูแลระบบ",
  unavailable: "โหลดข้อมูลสรุปไม่ได้ในขณะนี้ กรุณาลองใหม่",
  empty: "ไม่พบแรงงานของโครงการนี้ในรายงานประเมินรอบล่าสุด",
  protected: "ไม่แสดงตัวเลข เพราะโครงการนี้มีข้อมูลแรงงานน้อยกว่า 5 คน",
};

export default function ProjectOverview({ projects }: { projects: ProjectSummary[] }) {
  const [projectId, setProjectId] = useState("");
  const selected = projects.find(project => project.id === projectId);
  const visible = selected ? [selected] : projects;
  return (
    <section aria-labelledby="project-overview" className="mb-6 min-w-0 rounded-xl border border-purple-200 bg-purple-50/60 p-4 sm:p-5">
      <h2 id="project-overview" className="text-lg font-semibold text-slate-900">ภาพรวมโครงการ</h2>
      <p className="mt-1 text-sm text-slate-700">
        ทุกบัญชีเลือกดูได้ทุกโครงการที่เปิดใช้งาน ข้อมูลมาจากรายงานประเมินรอบล่าสุด ไม่ใช่ทะเบียนแบบเรียลไทม์
      </p>
      <a className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-violet-800 underline underline-offset-2" href="#project-detail">ข้ามไปดูข้อมูลรายบุคคลตามสิทธิ์</a>
      {projects.length === 0 ? <p className="mt-3 text-sm text-slate-700">ยังไม่มีโครงการเปิดใช้งาน</p> : (
        <label className="mt-3 block max-w-md text-sm font-semibold text-slate-900">
          โครงการก่อสร้าง
          <select value={selected?.id ?? ""} onChange={event => setProjectId(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base">
            <option value="">ทุกโครงการ</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
      )}
      {visible.length > 0 && <ul aria-live="polite" className={`mt-4 grid gap-2 ${selected ? "" : "xl:grid-cols-2 2xl:grid-cols-3"}`}>
        {visible.map(project => <li key={project.id} className="rounded-lg border border-purple-100 bg-white p-3">
          <h3 className="break-words font-semibold text-slate-900">{project.name}</h3>
          {project.state === "ready" ? <dl className="mt-2 grid grid-cols-1 gap-x-3 gap-y-2 min-[360px]:grid-cols-3">
            {[["แรงงานในรายงาน", `${project.headcount.toLocaleString("th-TH")} คน`],
              ["ประเมินแล้ว ≥ 1 ทักษะ", project.assessed],
              ["ได้ระดับ 2 ≥ 1 ทักษะ", project.levelTwo]].map(([label, value]) =>
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-700">{label}</dt>
                <dd className="mt-1 text-base font-semibold text-slate-900">{value}</dd>
              </div>)}
          </dl> : <p className="mt-1 text-sm text-slate-700">{stateText[project.state]}</p>}
        </li>)}
      </ul>}
      <p className="mt-3 text-xs text-slate-700">แสดงเฉพาะตัวเลขรวมและช่วงเปอร์เซ็นต์ ส่วนรายชื่อและไฟล์ Excel ด้านล่างยังจำกัดตามสิทธิ์ของคุณ</p>
    </section>
  );
}
