import { clamp, piecewise } from '../scrollWorldMath'

describe('clamp', () => {
  it('clamps into [0, 1]', () => {
    expect(clamp(-2)).toBe(0)
    expect(clamp(0)).toBe(0)
    expect(clamp(0.42)).toBe(0.42)
    expect(clamp(1)).toBe(1)
    expect(clamp(9)).toBe(1)
  })
})

describe('piecewise — scroll position → walk position', () => {
  const xs = [0, 800, 1600, 2400]
  const ys = [0, 1, 2, 3]

  it('returns 0 for empty breakpoints (first measurement not yet done)', () => {
    expect(piecewise(500, [], [])).toBe(0)
    expect(piecewise(0, [0], [])).toBe(0)
  })

  it('holds at both ends', () => {
    expect(piecewise(-100, xs, ys)).toBe(0)
    expect(piecewise(9999, xs, ys)).toBe(3)
  })

  it('interpolates linearly between breakpoints', () => {
    expect(piecewise(400, xs, ys)).toBeCloseTo(0.5)
    expect(piecewise(1200, xs, ys)).toBeCloseTo(1.5)
    expect(piecewise(2000, xs, ys)).toBeCloseTo(2.5)
  })

  it('returns the exact breakpoint value on the mark and supports non-uniform marks', () => {
    expect(piecewise(800, xs, ys)).toBe(1)
    expect(piecewise(50, [0, 100], [0, 10])).toBeCloseTo(5)
  })

  it('does not divide by zero when two marks are equal', () => {
    // Non-terminal duplicate: interpolates over the first matching segment.
    expect(piecewise(50, [0, 100, 100], [0, 1, 2])).toBeCloseTo(0.5)
    // Duplicate at the end: the end value holds.
    expect(piecewise(100, [0, 100, 100], [0, 1, 2])).toBe(2)
  })
})
