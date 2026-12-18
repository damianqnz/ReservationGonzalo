/** Clamps a value into [0, 1]. */
export const clamp = (value: number): number => Math.min(1, Math.max(0, value))

/**
 * Linear interpolation of `x` over the `(xs, ys)` breakpoints; holds at both
 * ends. Returns 0 when no breakpoints exist yet (before the first measurement).
 */
export function piecewise(x: number, xs: number[], ys: number[]): number {
  const count = Math.min(xs.length, ys.length)
  if (count === 0) return 0

  const last = count - 1
  if (x <= xs[0]) return ys[0]
  if (x >= xs[last]) return ys[last]

  for (let i = 0; i < last; i++) {
    if (x <= xs[i + 1]) {
      const span = xs[i + 1] - xs[i]
      return span <= 0 ? ys[i + 1] : ys[i] + ((x - xs[i]) / span) * (ys[i + 1] - ys[i])
    }
  }
  return ys[last]
}
