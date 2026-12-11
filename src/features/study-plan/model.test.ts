import { describe, expect, it } from "vitest";
import { toStudyDate } from "../../lib/format-date";
import {
  alreadyReviewed, completedMinutes, DEFAULT_GOALS, materialUrl, recommendTask, sortReviews,
  studyWeek, type Review, type Task,
} from "./model";

const today = "2027-01-04";
function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id, title: id, front: "sat", subject: null, estimated_minutes: 30, priority: 2,
    due_date: null, material_url: null, completed_on: null, actual_minutes: null, revision: 0, ...overrides,
  };
}

describe("Plano de estudos", () => {
  it("começa com 12 horas em cinco frentes", () => {
    expect(Object.values(DEFAULT_GOALS)).toEqual([300, 240, 90, 60, 30]);
    expect(Object.values(DEFAULT_GOALS).reduce((a, b) => a + b)).toBe(720);
  });

  it("usa o horário de São Paulo para a virada da semana e preserva o tempo real", () => {
    const sunday = toStudyDate("2027-01-04T02:59:59Z");
    const monday = toStudyDate("2027-01-04T03:00:00Z");
    expect(studyWeek(sunday)).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(studyWeek(monday)).toEqual({ start: today, end: "2027-01-10" });
    const tasks = [task("sunday", { completed_on: sunday, actual_minutes: 25 }),
      task("monday", { completed_on: monday, actual_minutes: 42 }), task("pending", { due_date: sunday })];
    expect(completedMinutes(tasks, "2026-12-28").sat).toBe(25);
    const progress = completedMinutes(tasks, today);
    expect(progress.sat).toBe(42);
    expect(recommendTask(tasks, 30, DEFAULT_GOALS, progress, today)?.task.id).toBe("pending");
  });

  it("filtra pelo tempo e depois usa prazo, prioridade e proporção nesta ordem", () => {
    const tasks = [
      task("fit-60", { due_date: today, estimated_minutes: 60 }),
      task("fit-90", { due_date: "2027-01-03", estimated_minutes: 90 }),
      task("tomorrow", { due_date: "2027-01-05", priority: 1 }),
      task("high", { priority: 3 }),
      task("lower-ratio", { front: "enem" }),
      task("higher-ratio", { front: "det" }),
    ];
    const progress = { enem: 200, sat: 120, computing: 0, det: 0, obmep: 0 };
    expect(recommendTask(tasks, 90, DEFAULT_GOALS, progress, today)?.task.id).toBe("fit-90");
    expect(recommendTask(tasks, 60, DEFAULT_GOALS, progress, today)?.task.id).toBe("fit-60");
    expect(recommendTask(tasks, 30, DEFAULT_GOALS, progress, today)?.reason).toBe("Prazo amanhã");
    expect(recommendTask(tasks.slice(3), 30, DEFAULT_GOALS, progress, today)?.task.id).toBe("high");
    expect(recommendTask(tasks.slice(4), 30, DEFAULT_GOALS, progress, today)?.task.id).toBe("higher-ratio");
    expect(recommendTask(tasks.slice(4), 30, { ...DEFAULT_GOALS, det: 0 }, progress, today)?.task.id).toBe("lower-ratio");
    expect(recommendTask(tasks.slice(0, 2), 30, DEFAULT_GOALS, progress, today)).toBeNull();
  });

  it("prioriza revisões por data e reabre um erro do SAT após remarcar", () => {
    const dates = ["2027-01-05", "2027-01-04", "2027-01-01"];
    const reviews = dates.map((date): Review => ({ id: date, source: "sat", exam: "SAT", subject: "Math",
      reason: "Conteúdo", question_number: null, question_url: null, due_date: date, reviewed: false }));
    expect(sortReviews(reviews).map(review => review.id)).toEqual([...dates].reverse());
    expect(alreadyReviewed("2027-01-04T12:00:00Z", null)).toBe(true);
    expect(alreadyReviewed("2027-01-04T12:00:00Z", "2027-01-04T13:00:00Z")).toBe(false);
    expect(alreadyReviewed("2027-01-04T14:00:00Z", "2027-01-04T13:00:00Z")).toBe(true);
  });

  it.each(["javascript:alert(1)", "data:text/html,example", "//example.com", "https://u:p@example.com",
    "https://example.com\\other", "https://exa mple.com"])("rejeita link inadequado %s", value => {
    expect(materialUrl(value)).toBeNull();
  });

  it("aceita HTTP e HTTPS absolutos", () => {
    expect(materialUrl("https://example.com/material")).toBe("https://example.com/material");
    expect(materialUrl("http://example.com")).toBe("http://example.com/");
  });
});
