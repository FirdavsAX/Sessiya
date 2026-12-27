// Pictures of questions (D140) and questions answered on them (HOTSPOT, D141).
// Points and areas are in percent of the picture; types follow the API.

export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'MATCHING' | 'ORDERING' | 'HOTSPOT';
/** A temporary link to a question's picture */
export type ImageView = { url: string; width: number; height: number };
export type Point = { x: number; y: number };
/** `left`, `top`, `width` and `height` of the box around it */
export type Area = { shape: 'rect' | 'ellipse'; left: number; top: number; width: number; height: number };

export const TYPE_LABEL: Record<QuestionType, string> = {
  SINGLE_CHOICE: 'Bitta javobli',
  MULTIPLE_CHOICE: "Ko'p javobli",
  MATCHING: 'Moslashtirish',
  ORDERING: 'Ketma-ketlik',
  HOTSPOT: 'Nuqtali',
};

/**
 * Is the point in one of the areas? The same rule as the API's (hotspot.ts):
 * used only where the key was sent with the question (Practice, Endless);
 * the server checks every answer again.
 */
export const hits = (p: Point, areas: readonly Area[]): boolean =>
  areas.some((a) => {
    const x = (p.x - a.left) / a.width;
    const y = (p.y - a.top) / a.height;
    return a.shape === 'ellipse' ? (x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.25 : x >= 0 && x <= 1 && y >= 0 && y <= 1;
  });

export const clampPercent = (n: number): number => Math.min(100, Math.max(0, n));
/** Two decimals are finer than a pixel and keep the numbers short. */
export const roundPercent = (n: number): number => Math.round(n * 100) / 100;
