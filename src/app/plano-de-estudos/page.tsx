import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ConfigurationNotice } from "@/components/configuration-notice";
import { supabaseConfig } from "@/lib/supabase/config";
import { getIdentity } from "@/lib/supabase/server";
import { toStudyDate } from "@/lib/format-date";
import { readPlan } from "@/features/study-plan/data";
import { PLAN_PATH, studyWeek, validPlanDate } from "@/features/study-plan/model";
import { StudyPlanView } from "@/features/study-plan/study-plan-view";

export const metadata: Metadata = { title: "Plano de estudos" };

export default async function StudyPlanPage({ searchParams }: { searchParams: Promise<{ semana?: string | string[] }> }) {
  if (!supabaseConfig()) return <ConfigurationNotice />;
  const user = await getIdentity();
  if (!user) redirect("/login?next=" + PLAN_PATH);

  const today = toStudyDate(new Date());
  const currentStart = studyWeek(today).start;
  const requested = (await searchParams).semana;
  const displayedStart = validPlanDate(requested) && requested < currentStart
    ? studyWeek(requested).start : currentStart;
  const plan = await readPlan(user.id, currentStart, displayedStart);
  return <AppShell activePage="plan">
    <StudyPlanView {...plan} today={today} currentStart={currentStart} displayedStart={displayedStart} />
  </AppShell>;
}
