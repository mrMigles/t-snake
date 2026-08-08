export function gameHaptic(kind: 'food' | 'ko' | 'death' | 'win'): void {
  if (!navigator.vibrate) return;
  const patterns: Record<typeof kind, number | number[]> = {
    food: 20,
    ko: [45, 25, 65],
    death: [80, 35, 80],
    win: [35, 25, 35, 25, 90]
  };
  navigator.vibrate(patterns[kind]);
}
