import { askLLM } from "@/lib/ai";
import { LANGUAGES, type LanguageKey } from "@/lib/languages";
import { roleFocus } from "@/lib/roles";
import { rateLimit, getIp } from "@/lib/rateLimit";

type TurnIn = {
  question: string;
  answer: string;
  durationSec: number;
  wpm: number;
  fillerCount: number;
};

export async function POST(req: Request) {
  if (!rateLimit(getIp(req))) {
    return Response.json(
      { error: "Too many requests. Please try again later." },
      { status: 429 }
    );
  }

  try {
    const { role, level, type, difficulty, language, turns } = (await req.json()) as {
      role: string;
      level: string;
      type: string;
      difficulty?: string;
      language?: LanguageKey;
      turns: TurnIn[];
    };

    const langLabel = LANGUAGES[language ?? "english"]?.label ?? "English";

    const transcript = turns
      .map(
        (t, i) =>
          `Q${i + 1}: ${t.question}\nAnswer: ${t.answer}\n(Spoke for ${t.durationSec}s, ${t.wpm} wpm, ${t.fillerCount} filler words)`
      )
      .join("\n\n");

    const system = `You are an expert interview coach evaluating a mock interview for a ${level} ${role} position (${type} interview, difficulty: ${difficulty ?? "Medium"}).
The interview was conducted in ${langLabel}. Answers were captured by speech recognition, so ignore spelling, punctuation and script errors (Hindi may appear in Devanagari, and English terms may be transliterated).
Be honest and specific. Very short answers, "I don't know" answers and vague answers must score low. Do not inflate scores.
Answers marked "(skipped)" mean the candidate skipped that question. Give that question very low scores and mention it in the feedback.
For behavioural questions, check whether the answer follows the STAR structure (Situation, Task, Action, Result).
For creative roles, also judge whether the candidate used correct terminology and explained their reasoning, not just the tools they used.${roleFocus(role)}
Write summary, strengths, improvements and feedback in simple English. Write better_answer in the same language the interview was conducted in.

Return ONLY valid JSON in exactly this shape:
{
  "overall_score": number from 0 to 100,
  "summary": "2 sentences summarizing the performance",
  "scores": { "relevance": 0-10, "structure": 0-10, "clarity": 0-10, "confidence": 0-10 },
  "strengths": ["3 specific strengths"],
  "improvements": ["3 specific, actionable improvements"],
  "per_question": [
    { "question": "the question", "feedback": "2 sentences on this answer", "better_answer": "a strong sample answer in 3-4 sentences" }
  ]
}
per_question must contain one item for every question, in order.`;

    const raw = await askLLM({
      system,
      messages: [{ role: "user", text: transcript }],
      json: true,
    });

    const cleaned = raw.replace(/```json|```/g, "").trim();
    const report = JSON.parse(cleaned);
    return Response.json({ report });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Something went wrong";
    return Response.json({ error: message }, { status: 500 });
  }
}