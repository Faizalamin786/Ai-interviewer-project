export const ROLE_FOCUS: Record<string, string> = {
  "Graphic Designer": `Graphic design. Cover across the interview:
- Design fundamentals: typography, color theory, layout, hierarchy, contrast, white space, grid systems
- Tools: Photoshop, Illustrator, Figma, Canva, InDesign (vector vs raster, layers, masks, file formats such as PSD, AI, SVG, PNG, JPEG, PDF)
- Branding: logo design process, brand guidelines, consistency across materials
- Print vs digital: CMYK vs RGB, DPI/resolution, bleed, export settings
- Process: understanding a client brief, moodboards, sketches, iterations, handling revision feedback
- Portfolio: ask them to explain their decisions in one or two past projects`,

  "Video Editor": `Video editing. Cover across the interview:
- Tools: Premiere Pro, After Effects, DaVinci Resolve, Final Cut Pro, CapCut
- Editing craft: cuts and transitions, pacing, rhythm, J-cuts and L-cuts, storytelling and story structure
- Audio: sound mixing, noise reduction, music selection, syncing audio
- Color: color correction vs color grading, LUTs
- Motion and effects: keyframes, motion graphics, green screen, text animation
- Technical: codecs, frame rates, aspect ratios for YouTube, Reels and Shorts, export settings, proxy workflow
- Workflow: organizing footage, handling large projects, deadlines, client feedback and revisions
- Portfolio: ask them to explain how they edited one or two past projects`,
};

const CREATIVE_RULES = `
- The candidate answers by voice only. Never ask them to draw, show, open or write anything. Ask them to describe or explain verbally.
- Speech recognition may misspell tool names (for example "photo shop", "premier pro", "after effect"). Interpret them generously.`;

export function roleFocus(role: string): string {
  const focus = ROLE_FOCUS[role];
  return focus ? `\nRole focus:\n${focus}\n${CREATIVE_RULES}` : "";
}