/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------------- VOICES ----------------

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return resolve([]);
    }
    const now = speechSynthesis.getVoices();
    if (now.length) return resolve(now);

    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500); // fallback if the event never fires
  });
}

function scoreVoice(v: SpeechSynthesisVoice, lang: string): number {
  const vl = v.lang.replace("_", "-").toLowerCase();
  const want = lang.toLowerCase();
  let s = 0;
  if (vl === want) s += 10;
  else if (vl.startsWith(want.split("-")[0])) s += 4;
  else return -1; // wrong language

  const n = v.name.toLowerCase();
  if (n.includes("natural")) s += 6;
  if (n.includes("neural")) s += 5;
  if (n.includes("online")) s += 3;
  if (n.includes("google")) s += 3;
  if (n.includes("microsoft")) s += 2;
  if (n.includes("espeak")) s -= 5;
  return s;
}

// Returns voices for a language, best first
export async function getVoicesFor(lang: string): Promise<SpeechSynthesisVoice[]> {
  const voices = await loadVoices();
  return voices
    .map((v) => ({ v, s: scoreVoice(v, lang) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.v);
}

export async function speak(
  text: string,
  lang = "en-IN",
  voiceName?: string
): Promise<void> {
  const voices = await getVoicesFor(lang);
  const voice = voices.find((v) => v.name === voiceName) ?? voices[0];

  return new Promise((resolve) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice?.lang ?? lang;
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

// ---------------- END-OF-ANSWER PHRASES ----------------
// Apostrophes are removed during matching, so write them without.

// Said to finish the answer. Removed from the saved transcript.
const FINISH_PHRASES = [
  "i am done", "im done", "i am finished", "im finished",
  "thats all", "that is all", "thats it", "next question",
  "skip this question", "done",
  "ho gaya", "bas itna", "agla sawal",
  "हो गया", "बस इतना", "अगला सवाल",
];

// Also finishes the answer, but stays in the transcript (it IS the answer).
const DONT_KNOW_PHRASES = [
  "i dont know", "i do not know", "dont know", "no idea", "i have no idea",
  "pata nahi", "pata nahin", "mujhe nahi pata", "mujhe pata nahi",
  "पता नहीं", "मुझे नहीं पता", "मुझे पता नहीं",
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[.,!?;:।"“”()]/g, "")
    .trim();

function tailMatches(words: string[], phrase: string): boolean {
  const pw = phrase.split(" ");
  if (words.length < pw.length) return false;
  return words.slice(-pw.length).map(norm).join(" ") === phrase;
}

function endsWithAny(text: string, phrases: string[]): boolean {
  const words = text.trim().split(/\s+/);
  return phrases.some((p) => tailMatches(words, p));
}

function stripTrailing(text: string, phrases: string[]): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const sorted = [...phrases].sort(
    (a, b) => b.split(" ").length - a.split(" ").length
  );
  for (const p of sorted) {
    if (tailMatches(words, p)) {
      return words.slice(0, words.length - p.split(" ").length).join(" ").trim();
    }
  }
  return text.trim();
}



// ---------------- LISTENING ----------------

type ListenOptions = {
  lang?: string;
  silenceMs?: number; // auto-submit after this much silence
  onInterim?: (text: string) => void;
  onCountdown?: (ms: number | null) => void; // time left until auto-submit
  onFinal?: (text: string) => void;
};

export function listen({
  lang = "en-IN",
  silenceMs = 4000,
  onInterim,
  onCountdown,
  onFinal,
}: ListenOptions): any | null {
  const w = window as any;
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!SR) {
    alert("Speech recognition is not supported in this browser. Please use Chrome or Edge.");
    return null;
  }

  const rec = new SR();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;

  let finalText = "";
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let phraseTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = () => {
    clearTimeout(silenceTimer);
    clearTimeout(phraseTimer);
  };

  rec.onresult = (e: any) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t: string = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t + " ";
      else interim += t;
    }
    const full = (finalText + interim).trim();
    onInterim?.(full);

    // every new speech event resets both timers
    clearTimers();
    if (!full) {
      onCountdown?.(null);
      return;
    }

    if (endsWithAny(full, [...FINISH_PHRASES, ...DONT_KNOW_PHRASES])) {
      onCountdown?.(900);
      phraseTimer = setTimeout(() => rec.stop(), 900);
    } else {
      onCountdown?.(silenceMs);
      silenceTimer = setTimeout(() => rec.stop(), silenceMs);
    }
  };

  rec.onerror = (e: any) => {
    if (e.error === "not-allowed") alert("Please allow microphone permission.");
  };

  rec.onend = () => {
    clearTimers();
    onCountdown?.(null);
    onFinal?.(stripTrailing(finalText.trim(), FINISH_PHRASES));
  };

  rec.start();
  return rec;
}