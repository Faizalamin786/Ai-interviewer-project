export const LANGUAGES = {
  english: {
    label: "English",
    speechLang: "en-IN",
    sample: "Hello, I will be your interviewer today.",
    goodbye: "Thank you. That concludes the interview.",
    style: "Conduct the interview in clear, simple English.",
  },
  hinglish: {
    label: "Hinglish (Hindi + English)",
    speechLang: "hi-IN",
    sample: "नमस्ते, आज मैं आपका interviewer हूँ।",
    goodbye: "धन्यवाद। हमारा interview यहीं ख़त्म होता है।",
    style:
      "Conduct the interview in Hinglish, the way Indian professionals talk: conversational Hindi mixed with English technical terms. Write Hindi words in Devanagari script and keep technical terms in English (Latin) letters. Example: 'आपने अपने project में React का use कैसे किया?'",
  },
  hindi: {
    label: "Hindi",
    speechLang: "hi-IN",
    sample: "नमस्ते, आज मैं आपका इंटरव्यूअर हूँ।",
    goodbye: "धन्यवाद। हमारा इंटरव्यू यहीं समाप्त होता है।",
    style:
      "Conduct the interview in Hindi using Devanagari script. Common technical terms may stay in English.",
  },
} as const;

export type LanguageKey = keyof typeof LANGUAGES;