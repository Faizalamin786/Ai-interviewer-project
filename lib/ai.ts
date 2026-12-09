// If you get a 404 or model error, check the current model name in Google AI Studio
const MODEL =  "gemini-3.5-flash-lite";

export type Message = {
  role: "user" | "model";
  text: string;
  file?: { mimeType: string; data: string }; // base64
};

export async function askLLM({
  system,
  messages,
  json = false,
}: {
  system: string;
  messages: Message[];
  json?: boolean;
}): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.GEMINI_API_KEY ?? "",
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role,
        parts: [
          ...(m.file
            ? [{ inlineData: { mimeType: m.file.mimeType, data: m.file.data } }]
            : []),
          { text: m.text },
        ],
      })),
      ...(json && { generationConfig: { responseMimeType: "application/json" } }),
    }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Gemini API error");
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
}