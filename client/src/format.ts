/** 12345 -> "12,345", the same on every browser locale. */
export function formatScore(score: number): string {
  return String(Math.round(score)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
