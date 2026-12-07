const SINGLE_FILLERS = new Set([
  "um", "umm", "uh", "uhh", "like", "basically", "actually", "so",
  "matlab", "mtlb", "yaani", "yani",
  "मतलब", "यानी", "बेसिकली", "एक्चुअली", "लाइक", "उम", "अं",
]);
const DOUBLE_FILLERS = ["you know", "i mean", "kind of", "sort of"];

export function analyze(answer: string, durationSec: number) {
  const tokens = answer
    .toLowerCase()
    .replace(/[.,!?;:।"“”()]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let fillerCount = tokens.filter((t) => SINGLE_FILLERS.has(t)).length;
  for (let i = 0; i < tokens.length - 1; i++) {
    if (DOUBLE_FILLERS.includes(`${tokens[i]} ${tokens[i + 1]}`)) fillerCount++;
  }

  return {
    wordCount: tokens.length,
    fillerCount,
    wpm: Math.round((tokens.length / Math.max(durationSec, 1)) * 60),
  };
}