/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { speak, listen, getVoicesFor } from "@/lib/speech";
import { analyze } from "@/lib/metrics";
import { saveInterview } from "@/lib/storage";
import { LANGUAGES, type LanguageKey } from "@/lib/languages";
import type { Message } from "@/lib/ai";

const SILENCE_MS = 4000; // auto-submit after this much silence
const ROLES = [
  "Frontend Developer",
  "Backend Developer",
  "Data Analyst",
  "HR Executive",
  "Product Manager",
  "Graphic Designer",
  "Video Editor",
];
const LEVELS = ["Fresher", "Mid-level", "Senior"];
const TYPES = ["Technical", "HR", "Behavioural", "Portfolio & Process"];
const DIFFICULTIES = ["Easy", "Medium", "Hard"];
const LENGTHS = [3, 6, 10];

// shared styles (with dark mode)
const INPUT =
  "w-full rounded border border-gray-300 bg-white p-2 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100";
const CARD = "rounded border border-gray-300 p-4 dark:border-gray-700 break-inside-avoid";
const BTN = "min-h-11 rounded border border-gray-300 px-4 py-2 text-sm dark:border-gray-600";
const BTN_PRIMARY = "min-h-11 rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50";

type Phase = "setup" | "interview" | "done";
type Status = "idle" | "thinking" | "speaking" | "ready" | "listening";
type ResumeState = "none" | "reading" | "ready" | "error";
type Turn = {
  question: string;
  answer: string;
  durationSec: number;
  wordCount: number;
  wpm: number;
  fillerCount: number;
  skipped?: boolean;
};
type Report = {
  overall_score: number;
  summary: string;
  scores: { relevance: number; structure: number; clarity: number; confidence: number };
  strengths: string[];
  improvements: string[];
  per_question: { question: string; feedback: string; better_answer: string }[];
};

function computeStats(turns: Turn[]) {
  const answered = turns.filter((t) => !t.skipped);
  const n = answered.length || 1;
  return {
    answered: answered.length,
    avgWpm: Math.round(answered.reduce((s, t) => s + t.wpm, 0) / n),
    totalFillers: turns.reduce((s, t) => s + t.fillerCount, 0),
    totalTime: turns.reduce((s, t) => s + t.durationSec, 0),
  };
}

export default function Home() {
  const [phase, setPhase] = useState<Phase>("setup");
  const [config, setConfig] = useState({
    role: ROLES[0],
    level: LEVELS[0],
    type: TYPES[0],
    difficulty: "Medium",
    total: 6,
    language: "english" as LanguageKey,
    voiceName: "", // "" = automatic best voice
  });
  const [voiceNames, setVoiceNames] = useState<string[]>([]);

  const [resumeState, setResumeState] = useState<ResumeState>("none");
  const [resumeName, setResumeName] = useState("");
  const [resumeText, setResumeText] = useState("");
  const [resumeError, setResumeError] = useState("");

  const [status, setStatus] = useState<Status>("idle");
  const [live, setLive] = useState("");
  const [countdown, setCountdown] = useState<{ ms: number | null; key: number }>({
    ms: null,
    key: 0,
  });
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [questionNo, setQuestionNo] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [elapsed, setElapsed] = useState(0);

  const [report, setReport] = useState<Report | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  const historyRef = useRef<Message[]>([]);
  const turnsRef = useRef<Turn[]>([]);
  const recRef = useRef<any>(null);
  const listenIdRef = useRef(0); // invalidates old recognizers (repeat / skip)
  const startRef = useRef(0);
  const endedRef = useRef(false);
  const configRef = useRef(config);
  const resumeRef = useRef("");
  const sessionIdRef = useRef("");

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && !!navigator.share);
  }, []);

  // load available voices whenever the language changes
  useEffect(() => {
    let cancelled = false;
    getVoicesFor(LANGUAGES[config.language].speechLang).then((list) => {
      if (!cancelled) setVoiceNames(list.map((v) => v.name));
    });
    return () => {
      cancelled = true;
    };
  }, [config.language]);

  // timer while listening
  useEffect(() => {
    if (status !== "listening") return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [status]);

  function meta() {
    const c = configRef.current;
    return {
      role: c.role,
      level: c.level,
      type: c.type,
      difficulty: c.difficulty,
      language: c.language,
    };
  }

  function speakWith(text: string) {
    const c = configRef.current;
    return speak(text, LANGUAGES[c.language].speechLang, c.voiceName || undefined);
  }

  // ---------- RESUME ----------
  async function handleResume(file: File | undefined) {
    if (!file) return;
    setResumeState("reading");
    setResumeError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/resume", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not read resume");
      setResumeText(data.summary);
      setResumeName(file.name);
      setResumeState("ready");
    } catch (e) {
      setResumeState("error");
      setResumeError(e instanceof Error ? e.message : "Could not read resume");
    }
  }

  function removeResume() {
    setResumeText("");
    setResumeName("");
    setResumeError("");
    setResumeState("none");
  }

  // ---------- INTERVIEW FLOW ----------
  async function fetchQuestion(history: Message[]): Promise<string> {
    setStatus("thinking");
    const res = await fetch("/api/interview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...meta(),
        total: configRef.current.total,
        resume: resumeRef.current,
        history,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Server error");
    return data.question;
  }

  async function loadFeedback(allTurns: Turn[]) {
    if (allTurns.length === 0) return;
    setReport(null);
    setReportError("");
    setReportLoading(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...meta(), turns: allTurns }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Server error");
      setReport(data.report);
      saveInterview({
        id: sessionIdRef.current,
        date: new Date().toISOString(),
        ...meta(),
        turns: allTurns,
        report: data.report,
      });
    } catch (e) {
      setReportError(e instanceof Error ? e.message : "Could not load feedback");
    } finally {
      setReportLoading(false);
    }
  }

  async function nextTurn(history: Message[]) {
    try {
      const question = await fetchQuestion(history);
      if (endedRef.current) return;

      historyRef.current = [...history, { role: "model", text: question }];
      setCurrentQuestion(question);
      setQuestionNo((n) => n + 1);

      setStatus("speaking");
      await speakWith(question);
      if (endedRef.current) return;

      setStatus("ready");
    } catch (e) {
      setStatus("idle");
      alert(e instanceof Error ? e.message : "An error occurred");
    }
  }

  // records an answer (or a skip) and moves to the next question
  function submitAnswer(text: string, skipped = false) {
    const durationSec = Math.max(
      1,
      Math.round((Date.now() - startRef.current) / 1000)
    );
    const question = historyRef.current[historyRef.current.length - 1].text;
    const turn: Turn = skipped
      ? {
          question,
          answer: "(skipped)",
          durationSec,
          wordCount: 0,
          wpm: 0,
          fillerCount: 0,
          skipped: true,
        }
      : { question, answer: text, durationSec, ...analyze(text, durationSec) };

    turnsRef.current = [...turnsRef.current, turn];
    setTurns(turnsRef.current);
    setLive("");

    const updated: Message[] = [
      ...historyRef.current,
      {
        role: "user",
        text: skipped ? "I would like to skip this question." : text,
      },
    ];
    historyRef.current = updated;

    if (turnsRef.current.length >= configRef.current.total) {
      finishInterview(true);
      return;
    }
    nextTurn(updated);
  }

  function startListening() {
    const id = ++listenIdRef.current;
    setLive("");
    setCountdown({ ms: null, key: 0 });
    setStatus("listening");
    startRef.current = Date.now();

    recRef.current = listen({
      lang: LANGUAGES[configRef.current.language].speechLang,
      silenceMs: SILENCE_MS,
      onInterim: (t) => {
        if (id === listenIdRef.current) setLive(t);
      },
      onCountdown: (ms) => {
        if (id === listenIdRef.current)
          setCountdown((c) => ({ ms, key: c.key + 1 }));
      },
      onFinal: (text) => {
        if (endedRef.current || id !== listenIdRef.current) return;
        if (!text) {
          setLive("");
          setStatus("ready");
          return;
        }
        submitAnswer(text);
      },
    });
  }

async function repeatQuestion() {
  if (status !== "listening" && status !== "ready") return;
  listenIdRef.current++; // purane recognizer ka result ignore hoga
  recRef.current?.stop();
  setLive("");
  setCountdown({ ms: null, key: 0 });
  setStatus("speaking");
  await speakWith(historyRef.current[historyRef.current.length - 1].text);
  if (endedRef.current) return;
  setStatus("ready"); // pehle yahan startListening() tha
}

  function skipQuestion() {
    if (status !== "listening" && status !== "ready") return;
    listenIdRef.current++;
    recRef.current?.stop();
    submitAnswer("", true);
  }

  function finishInterview(speakGoodbye = false) {
    endedRef.current = true;
    listenIdRef.current++;
    recRef.current?.stop();
    speechSynthesis.cancel();
    setStatus("idle");
    setPhase("done");
    if (speakGoodbye) speakWith(LANGUAGES[configRef.current.language].goodbye);

    if (turnsRef.current.length > 0) {
      // save the transcript right away, so it is stored even if feedback fails
      saveInterview({
        id: sessionIdRef.current,
        date: new Date().toISOString(),
        ...meta(),
        turns: turnsRef.current,
        report: null,
      });
    }
    loadFeedback(turnsRef.current);
  }

  function startInterview() {
    configRef.current = config;
    resumeRef.current = resumeText;
    endedRef.current = false;
    sessionIdRef.current = `int_${Date.now()}`;
    turnsRef.current = [];
    setTurns([]);
    setReport(null);
    setReportError("");
    setQuestionNo(0);
    setCurrentQuestion("");
    setPhase("interview");

    const first: Message[] = [
      { role: "user", text: "I am ready. Please start the interview." },
    ];
    historyRef.current = first;
    nextTurn(first);
  }

  function resetAll() {
    speechSynthesis.cancel();
    setPhase("setup");
    setStatus("idle");
  }

  // ---------- EXPORT ----------
  function buildSummary(): string {
    const c = configRef.current;
    const st = computeStats(turns);
    const lines: string[] = [
      `Mock interview report: ${c.level} ${c.role} (${c.type}, ${c.difficulty})`,
      new Date().toLocaleDateString(),
    ];
    if (report) {
      lines.push(
        "",
        `Overall score: ${report.overall_score}/100`,
        report.summary,
        "",
        `Relevance ${report.scores.relevance}/10, Structure ${report.scores.structure}/10, Clarity ${report.scores.clarity}/10, Confidence ${report.scores.confidence}/10`,
        "",
        "Strengths:",
        ...report.strengths.map((s) => `- ${s}`),
        "",
        "To improve:",
        ...report.improvements.map((s) => `- ${s}`)
      );
    }
    lines.push(
      "",
      `Questions answered: ${st.answered} of ${turns.length}`,
      `Average pace: ${st.avgWpm} wpm`,
      `Filler words: ${st.totalFillers}`
    );
    return lines.join("\n");
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(buildSummary());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert("Could not copy. Please try again.");
    }
  }

  async function shareSummary() {
    try {
      await navigator.share({
        title: "My mock interview report",
        text: buildSummary(),
      });
    } catch {
      // user closed the share sheet
    }
  }

  // uses the browser's print dialog: choose "Save as PDF" as the destination
  function exportPdf() {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    const details = Array.from(document.querySelectorAll("details"));
    const wasOpen = details.map((d) => d.open);

    root.classList.remove("dark"); // always print dark text on white paper
    details.forEach((d) => (d.open = true)); // include every answer

    window.addEventListener(
      "afterprint",
      () => {
        if (wasDark) root.classList.add("dark");
        details.forEach((d, i) => (d.open = wasOpen[i]));
      },
      { once: true }
    );
    window.print();
  }

  const statusText: Record<Status, string> = {
    idle: "Ready",
    thinking: "AI is thinking...",
    speaking: "Interviewer is speaking...",
     ready: "Press Speak when you are ready to answer.",
    listening: 'Speak now. Pause, say "done", or tap Done when finished.',
  };

  // ---------- SETUP SCREEN ----------
  if (phase === "setup") {
    const field = (
      label: string,
      key: "role" | "level" | "type" | "difficulty",
      options: string[]
    ) => (
      <label className="mb-4 block">
        <span className="mb-1 block text-sm font-medium">{label}</span>
        <select
          value={config[key]}
          onChange={(e) => setConfig({ ...config, [key]: e.target.value })}
          className={INPUT}
        >
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );

    return (
      <main className="mx-auto max-w-md p-4 sm:p-6">
        <h1 className="mb-1 text-2xl font-bold">Voice Interview Practice</h1>
        <p className="mb-6 text-sm text-gray-500">
          {config.total} questions. Use Chrome and allow the microphone.
        </p>

        {field("Role", "role", ROLES)}
        {field("Level", "level", LEVELS)}
        {field("Interview type", "type", TYPES)}

        <div className="grid grid-cols-2 gap-3">
          {field("Difficulty", "difficulty", DIFFICULTIES)}
          <label className="mb-4 block">
            <span className="mb-1 block text-sm font-medium">Length</span>
            <select
              value={config.total}
              onChange={(e) =>
                setConfig({ ...config, total: Number(e.target.value) })
              }
              className={INPUT}
            >
              {LENGTHS.map((n) => (
                <option key={n} value={n}>
                  {n} questions (~{Math.round(n * 1.7)} min)
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Language */}
        <label className="mb-4 block">
          <span className="mb-1 block text-sm font-medium">Interview language</span>
          <select
            value={config.language}
            onChange={(e) =>
              setConfig({
                ...config,
                language: e.target.value as LanguageKey,
                voiceName: "",
              })
            }
            className={INPUT}
          >
            {(Object.keys(LANGUAGES) as LanguageKey[]).map((k) => (
              <option key={k} value={k}>
                {LANGUAGES[k].label}
              </option>
            ))}
          </select>
        </label>

        {/* Voice */}
        <div className="mb-4">
          <span className="mb-1 block text-sm font-medium">Interviewer voice</span>
          <div className="flex gap-2">
            <select
              value={config.voiceName}
              onChange={(e) => setConfig({ ...config, voiceName: e.target.value })}
              className={INPUT}
            >
              <option value="">Auto (best available)</option>
              {voiceNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const l = LANGUAGES[config.language];
                speak(l.sample, l.speechLang, config.voiceName || undefined);
              }}
              className={`${BTN} shrink-0`}
            >
              Test voice
            </button>
          </div>
          {voiceNames.length === 0 && (
            <p className="mt-1 text-xs text-amber-600">
              No voice found for this language on this device. Chrome usually has
              &quot;Google हिन्दी&quot;, and Edge has Microsoft Hindi voices.
            </p>
          )}
        </div>

        {/* Resume */}
        <div className="mb-6">
          <span className="mb-1 block text-sm font-medium">
            Resume (optional, for personalized questions)
          </span>

          {resumeState !== "ready" && (
            <input
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={(e) => handleResume(e.target.files?.[0])}
              className="block w-full text-sm"
            />
          )}
          {resumeState === "reading" && (
            <p className="mt-1 text-xs text-gray-500">Reading your resume...</p>
          )}
          {resumeState === "error" && (
            <p className="mt-1 text-xs text-red-600">{resumeError}</p>
          )}
          {resumeState === "ready" && (
            <div className="rounded border border-green-500 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span>✓ {resumeName}</span>
                <button onClick={removeResume} className="text-xs text-red-600 underline">
                  Remove
                </button>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-gray-500">
                  What the interviewer will see
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-xs">{resumeText}</p>
              </details>
            </div>
          )}
          <p className="mt-1 text-xs text-gray-500">
            The resume is sent to Gemini to extract a short summary (without your
            contact details). It is not saved in history.
          </p>
        </div>

        <button
          onClick={startInterview}
          disabled={resumeState === "reading"}
          className={`${BTN_PRIMARY} w-full`}
        >
          Start Interview
        </button>
        <Link
          href="/history"
          className="mt-4 block text-center text-sm text-blue-600 underline"
        >
          View past interviews
        </Link>
      </main>
    );
  }

  // ---------- RESULT SCREEN ----------
  if (phase === "done") {
    const st = computeStats(turns);

    return (
      <main className="mx-auto max-w-2xl p-4 sm:p-6">
        <h1 className="mb-1 text-2xl font-bold">Interview report</h1>
        <p className="mb-4 text-sm text-gray-500">
          {configRef.current.level} {configRef.current.role} ·{" "}
          {configRef.current.type} · {configRef.current.difficulty} ·{" "}
          {LANGUAGES[configRef.current.language].label} ·{" "}
          {new Date().toLocaleDateString()}
        </p>

        {turns.length > 0 && (
          <div className="mb-6 flex flex-wrap gap-2 print:hidden">
            <button
              onClick={exportPdf}
              disabled={reportLoading}
              className={`${BTN_PRIMARY} flex-1 sm:flex-none`}
            >
              Download PDF
            </button>
            <button
              onClick={copySummary}
              disabled={reportLoading}
              className={`${BTN} flex-1 disabled:opacity-50 sm:flex-none`}
            >
              {copied ? "Copied ✓" : "Copy summary"}
            </button>
            {canShare && (
              <button
                onClick={shareSummary}
                disabled={reportLoading}
                className={`${BTN} flex-1 disabled:opacity-50 sm:flex-none`}
              >
                Share
              </button>
            )}
          </div>
        )}

        {turns.length === 0 && (
          <p className={`${CARD} mb-6 text-sm`}>
            You ended before answering any question, so there is nothing to
            evaluate yet.
          </p>
        )}

        {reportLoading && (
          <div className={`${CARD} mb-6 text-center text-sm`}>
            Analyzing your interview...
          </div>
        )}

        {reportError && (
          <div className="mb-6 rounded border border-red-400 p-4 text-sm print:hidden">
            <p className="mb-2">Could not generate feedback: {reportError}</p>
            <button
              onClick={() => loadFeedback(turnsRef.current)}
              className="rounded bg-blue-600 px-3 py-1 text-white"
            >
              Retry
            </button>
          </div>
        )}

        {report && (
          <div className="mb-8">
            <div className="mb-4 flex items-center gap-4 sm:gap-5">
              <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-full border-4 border-blue-600">
                <span className="text-3xl font-bold">{report.overall_score}</span>
                <span className="text-xs text-gray-500">out of 100</span>
              </div>
              <p className="text-sm">{report.summary}</p>
            </div>

            <div className="mb-6 space-y-2">
              <ScoreBar label="Relevance" value={report.scores.relevance} />
              <ScoreBar label="Structure" value={report.scores.structure} />
              <ScoreBar label="Clarity" value={report.scores.clarity} />
              <ScoreBar label="Confidence" value={report.scores.confidence} />
            </div>

            <div className="mb-6 grid gap-4 sm:grid-cols-2">
              <div className="break-inside-avoid rounded border border-green-500 p-4">
                <h2 className="mb-2 font-semibold">Strengths</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {report.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
              <div className="break-inside-avoid rounded border border-amber-500 p-4">
                <h2 className="mb-2 font-semibold">To improve</h2>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {report.improvements.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {turns.length > 0 && (
          <>
            <h2 className="mb-2 font-semibold">Speaking stats</h2>
            <div className="mb-2 grid grid-cols-3 gap-2 text-center sm:gap-3">
              <Stat label="Avg pace" value={`${st.avgWpm} wpm`} />
              <Stat label="Filler words" value={String(st.totalFillers)} />
              <Stat label="Speaking time" value={`${st.totalTime}s`} />
            </div>
            <p className="mb-8 text-xs text-gray-500">
              A comfortable speaking pace is roughly 120 to 160 words per minute.
              Skipped questions are not counted in the pace.
            </p>

            <h2 className="mb-2 font-semibold">Question by question</h2>
            <div className="space-y-3">
              {turns.map((t, i) => {
                const pq = report?.per_question?.[i];
                return (
                  <details key={i} className={CARD}>
                    <summary className="cursor-pointer font-medium">
                      Q{i + 1}. {t.question}
                    </summary>
                    <div className="mt-3 space-y-3 text-sm">
                      <div>
                        <p className="mb-1 text-xs font-semibold text-gray-500">
                          YOUR ANSWER
                        </p>
                        <p>{t.skipped ? "Skipped" : t.answer}</p>
                        {!t.skipped && (
                          <p className="mt-1 text-xs text-gray-500">
                            {t.durationSec}s · {t.wordCount} words · {t.wpm} wpm ·{" "}
                            {t.fillerCount} filler words
                          </p>
                        )}
                      </div>
                      {pq && (
                        <>
                          <div>
                            <p className="mb-1 text-xs font-semibold text-gray-500">
                              FEEDBACK
                            </p>
                            <p>{pq.feedback}</p>
                          </div>
                          <div className="rounded bg-green-100 p-3 text-gray-900 dark:bg-green-950 dark:text-green-100">
                            <p className="mb-1 text-xs font-semibold">
                              BETTER SAMPLE ANSWER
                            </p>
                            <p>{pq.better_answer}</p>
                          </div>
                        </>
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          </>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-4 print:hidden">
          <button onClick={resetAll} className={BTN_PRIMARY}>
            Practice again
          </button>
          <Link href="/history" className="text-sm text-blue-600 underline">
            View history
          </Link>
        </div>
      </main>
    );
  }

  // ---------- INTERVIEW SCREEN ----------
  const total = configRef.current.total;
  const progress = Math.min(100, (turns.length / total) * 100);

  return (
    <main className="mx-auto max-w-2xl p-4 sm:p-6">
      <div className="mb-2 flex items-center justify-between">
        <h1 className="text-lg font-bold sm:text-xl">
          Question {Math.max(questionNo, 1)} of {total}
        </h1>
        <span className="text-sm tabular-nums text-gray-500">
          {status === "listening" ? `${elapsed}s` : ""}
        </span>
      </div>

      <div className="mb-4 h-1.5 w-full rounded bg-gray-200 dark:bg-gray-700">
        <div
          className="h-full rounded bg-blue-600 transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mb-4 min-h-20 rounded bg-gray-100 p-4 text-gray-900 dark:bg-gray-800 dark:text-gray-100">
        {currentQuestion || "Preparing your first question..."}
      </div>

      <Mic status={status} />
      <p className="mb-3 mt-1 text-center text-sm text-gray-500">
        {statusText[status]}
      </p>

      <div className="mb-2 min-h-24 rounded border border-dashed border-gray-400 p-4 text-gray-600 dark:border-gray-600 dark:text-gray-300">
        {live || (status === "listening" ? "Listening..." : "")}
      </div>

      {/* silence countdown: when the bar is empty, the answer is submitted */}
      <div className="mb-4 h-1.5 w-full overflow-hidden rounded bg-gray-200 dark:bg-gray-700">
        {status === "listening" && countdown.ms !== null && (
          <div
            key={countdown.key}
            className="h-full bg-amber-500"
            style={{ animation: `shrink ${countdown.ms}ms linear forwards` }}
          />
        )}
      </div>

      <div className="flex flex-wrap gap-2">
       {status === "ready" && (
  <button
    onClick={startListening}
    className="min-h-11 flex-1 rounded bg-blue-600 px-4 py-2 font-medium text-white sm:flex-none"
  >
    🎤 Speak
  </button>
)}
{status === "listening" && (
  <button
    onClick={() => recRef.current?.stop()}
    className="min-h-11 flex-1 rounded bg-green-600 px-4 py-2 text-white sm:flex-none"
  >
    Done
  </button>
)}
{(status === "ready" || status === "listening") && (
  <>
    <button onClick={repeatQuestion} className={`${BTN} flex-1 sm:flex-none`}>
      Repeat question
    </button>
    <button onClick={skipQuestion} className={`${BTN} flex-1 sm:flex-none`}>
      Skip
    </button>
  </>
)}
        <button
          onClick={() => finishInterview(false)}
          className={`${BTN} flex-1 sm:flex-none`}
        >
          End early
        </button>
      </div>
    </main>
  );
}

function Mic({ status }: { status: Status }) {
  const listening = status === "listening";
  const speaking = status === "speaking";
  return (
    <div
      className="relative mx-auto flex h-24 w-24 items-center justify-center"
      aria-hidden
    >
      {listening && (
        <span className="absolute h-full w-full rounded-full bg-blue-500/30 motion-safe:animate-ping" />
      )}
      {speaking && (
        <span className="absolute h-full w-full rounded-full bg-emerald-500/30 motion-safe:animate-pulse" />
      )}
      <span
        className={`relative flex h-16 w-16 items-center justify-center rounded-full text-white transition-colors ${
          listening
            ? "bg-blue-600"
            : speaking
            ? "bg-emerald-600"
            : "bg-gray-400 dark:bg-gray-600"
        }`}
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <line x1="12" y1="17" x2="12" y2="22" />
        </svg>
      </span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-gray-300 p-3 dark:border-gray-700">
      <div className="text-base font-bold sm:text-lg">{value}</div>
      <div className="text-xs text-gray-500">{label}</div>
    </div>
  );
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const pct = Math.min(100, Math.max(0, value * 10));
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-medium">{value}/10</span>
      </div>
      <div className="h-2 rounded bg-gray-200 dark:bg-gray-700">
        <div className="h-2 rounded bg-blue-600" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}