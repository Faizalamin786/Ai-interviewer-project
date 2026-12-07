/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import {
  getInterviews,
  deleteInterview,
  clearInterviews,
  type SavedInterview,
} from "@/lib/storage";

export default function History() {
  const [items, setItems] = useState<SavedInterview[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setItems(getInterviews());
    setLoaded(true);
  }, []);

  const chartData = items
    .filter((i) => i.report?.overall_score != null)
    .slice()
    .reverse()
    .map((i, idx) => ({
      name: `#${idx + 1}`,
      score: i.report.overall_score,
    }));

  function remove(id: string) {
    deleteInterview(id);
    setItems(getInterviews());
  }

  function clearAll() {
    if (confirm("Delete all saved interviews?")) {
      clearInterviews();
      setItems([]);
    }
  }

  if (!loaded) return null;

  return (
    <main className="mx-auto max-w-2xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Past interviews</h1>
        <Link href="/" className="text-sm text-blue-600 underline">
          Back
        </Link>
      </div>

      {items.length === 0 && (
        <p className="rounded border p-4 text-sm">
          No interviews saved yet. Complete one and it will show up here.
        </p>
      )}

      {chartData.length > 1 && (
        <div className="mb-6 rounded border p-4">
          <h2 className="mb-2 font-semibold">Score progress</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Line type="monotone" dataKey="score" stroke="#2563eb" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {items.map((i) => {
          const avgWpm = Math.round(
            i.turns.reduce((s, t) => s + t.wpm, 0) / (i.turns.length || 1)
          );
          const fillers = i.turns.reduce((s, t) => s + t.fillerCount, 0);
          return (
            <details key={i.id} className="rounded border p-4">
              <summary className="cursor-pointer">
                <span className="font-medium">
                  {i.level} {i.role} · {i.type}
                </span>
                <span className="ml-2 text-xs text-gray-500">
                  {new Date(i.date).toLocaleString()}
                </span>
                <span className="ml-2 font-semibold">
                  {i.report ? `${i.report.overall_score}/100` : "No score"}
                </span>
              </summary>

              <div className="mt-3 space-y-3 text-sm">
                <p className="text-xs text-gray-500">
                  {i.turns.length} answers · {avgWpm} wpm avg · {fillers} filler words
                </p>
                {i.report && <p>{i.report.summary}</p>}
                {i.turns.map((t, idx) => (
                  <div key={idx} className="rounded bg-gray-100 p-3 text-gray-900">
                    <p className="font-semibold">
                      Q{idx + 1}. {t.question}
                    </p>
                    <p className="mt-1">{t.answer}</p>
                    {i.report?.per_question?.[idx] && (
                      <p className="mt-2 text-xs">
                        Feedback: {i.report.per_question[idx].feedback}
                      </p>
                    )}
                  </div>
                ))}
                <button onClick={() => remove(i.id)} className="text-xs text-red-600 underline">
                  Delete
                </button>
              </div>
            </details>
          );
        })}
      </div>

      {items.length > 0 && (
        <button onClick={clearAll} className="mt-6 text-sm text-red-600 underline">
          Clear all history
        </button>
      )}
    </main>
  );
}