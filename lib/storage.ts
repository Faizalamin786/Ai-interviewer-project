export type SavedInterview = {
  id: string;
  date: string; // ISO string
  role: string;
  level: string;
  type: string;
  difficulty?: string;
  turns: {
    question: string;
    answer: string;
    durationSec: number;
    wordCount: number;
    wpm: number;
    fillerCount: number;
  }[];
  report: any | null;
};

const KEY = "interviews";

export function getInterviews(): SavedInterview[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveInterview(item: SavedInterview) {
  const all = getInterviews().filter((i) => i.id !== item.id);
  localStorage.setItem(KEY, JSON.stringify([item, ...all]));
}

export function deleteInterview(id: string) {
  const all = getInterviews().filter((i) => i.id !== id);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function clearInterviews() {
  localStorage.removeItem(KEY);
}