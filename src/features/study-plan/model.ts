import { isCivilDate } from "../workspace/validation";
import { SECTION_LABELS } from "../../lib/sat/taxonomy";

export const PLAN_PATH = "/plano-de-estudos";
export const FRONTS = {
  enem: "ENEM e Provão Paulista",
  sat: "SAT",
  computing: "Projeto de computação",
  det: "DET e candidaturas",
  obmep: "OBMEP",
};
export type Front = keyof typeof FRONTS;
export const FRONT_KEYS = Object.keys(FRONTS) as Front[];
export const DEFAULT_GOALS: Record<Front, number> = { enem: 300, sat: 240, computing: 90, det: 60, obmep: 30 };
export const PRIORITIES = { 1: "Baixa", 2: "Normal", 3: "Alta" };
export const SUBJECTS: Record<Front, Record<string, string>> = {
  enem: { physics: "Física", chemistry: "Química", biology: "Biologia", essay: "Redação", mixed: "Questões mistas", unicamp: "Unicamp" },
  sat: { "reading-writing": SECTION_LABELS.rw, math: SECTION_LABELS.math },
  computing: {},
  det: { det: "Duolingo English Test (DET)", applications: "Candidaturas internacionais" },
  obmep: {},
};
export const EXAMS = ["ENEM", "Provão Paulista", "Unicamp", "SAT", "DET", "OBMEP", "Outro"] as const;

export interface Task {
  id: string;
  title: string;
  front: Front;
  subject: string | null;
  estimated_minutes: number;
  priority: keyof typeof PRIORITIES;
  due_date: string | null;
  material_url: string | null;
  completed_on: string | null;
  actual_minutes: number | null;
  revision: number;
}

export interface Review {
  id: string;
  source: "manual" | "sat";
  exam: string;
  subject: string;
  reason: string;
  question_number: string | null;
  question_url: string | null;
  due_date: string;
  reviewed: boolean;
}

export function datePlus(date: string, days: number) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function studyWeek(date: string) {
  const weekday = new Date(date + "T12:00:00Z").getUTCDay();
  const start = datePlus(date, -((weekday + 6) % 7));
  return { start, end: datePlus(start, 6) };
}

export function completedMinutes(tasks: readonly Task[], weekStart: string) {
  const completed = { enem: 0, sat: 0, computing: 0, det: 0, obmep: 0 };
  const end = datePlus(weekStart, 6);
  for (const task of tasks) {
    if (task.completed_on && task.completed_on >= weekStart && task.completed_on <= end) {
      completed[task.front] += task.actual_minutes ?? 0;
    }
  }
  return completed;
}

export function recommendTask(tasks: readonly Task[], budget: number, goals: Record<Front, number>, completed: Record<Front, number>, today: string) {
  const remaining = (front: Front) => Math.max(0, goals[front] - completed[front]);
  const proportion = (front: Front) => goals[front] > 0 ? remaining(front) / goals[front] : 0;
  const task = tasks.filter(candidate => !candidate.completed_on && candidate.estimated_minutes <= budget)
    .toSorted((a, b) => (a.due_date ?? "9999-12-31\uffff").localeCompare(b.due_date ?? "9999-12-31\uffff")
      || b.priority - a.priority || proportion(b.front) - proportion(a.front) || a.id.localeCompare(b.id))[0];
  if (!task) return null;
  let reason = "Cabe no seu tempo";
  if (task.due_date && task.due_date < today) reason = "Prazo vencido";
  else if (task.due_date === today) reason = "Prazo hoje";
  else if (task.due_date === datePlus(today, 1)) reason = "Prazo amanhã";
  else if (task.due_date) reason = "Prazo mais próximo";
  else if (task.priority === 3) reason = "Prioridade alta";
  else if (remaining(task.front) > 0) reason = "Faltam " + remaining(task.front) + " min da meta de " + FRONTS[task.front] + " nesta semana";
  return { task, reason };
}

export function sortReviews(reviews: readonly Review[]) {
  return reviews.toSorted((a, b) => Number(a.reviewed) - Number(b.reviewed) || a.due_date.localeCompare(b.due_date));
}

export function alreadyReviewed(lastReview: string | undefined, rescheduledAt: string | null) {
  if (!lastReview) return false;
  return !rescheduledAt || Date.parse(lastReview) >= Date.parse(rescheduledAt);
}

export function validPlanDate(value: unknown): value is string {
  return isCivilDate(value) && value >= "1900-01-01";
}

export function materialUrl(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value) || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password && url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}
