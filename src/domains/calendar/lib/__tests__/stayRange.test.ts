import { isUnavailableDay, nextStayRange, isCompleteStay } from '../stayRange'

// Nights of the 10th and 11th are taken: check-out on the 10th is fine, sleeping there is not
const blocked = new Set(['2027-03-10', '2027-03-11'])

describe('isUnavailableDay', () => {
  it('disables blocked nights and leaves the others', () => {
    expect(isUnavailableDay(blocked, '2027-03-09')).toBe(false)
    expect(isUnavailableDay(blocked, '2027-03-10')).toBe(true)
    expect(isUnavailableDay(blocked, '2027-03-12')).toBe(false)
  })

  it('allows the first blocked day as check-out while a check-out is being picked', () => {
    expect(isUnavailableDay(blocked, '2027-03-10', '2027-03-08', '2027-03-08')).toBe(false)
    expect(isUnavailableDay(blocked, '2027-03-11', '2027-03-08', '2027-03-08')).toBe(true)
    expect(isUnavailableDay(blocked, '2027-03-10', '2027-03-08', '2027-03-09')).toBe(true)
    expect(isUnavailableDay(blocked, '2027-03-10', '2027-03-13', '2027-03-13')).toBe(true)
  })
})

describe('a chosen check-out on the first blocked night', () => {
  it('is not unavailable, while the other blocked nights still are', () => {
    expect(isUnavailableDay(blocked, '2027-03-10', '2027-03-08', '2027-03-10')).toBe(false)
    expect(isUnavailableDay(blocked, '2027-03-11', '2027-03-08', '2027-03-10')).toBe(true)
  })
})

describe('nextStayRange', () => {
  const pick = (from: string, to: string, day: string) => nextStayRange(blocked, { from, to }, day, {})

  it('accepts a stay that checks out on the first blocked day', () => {
    expect(pick('2027-03-08', '2027-03-10', '2027-03-10')).toEqual({ from: '2027-03-08', to: '2027-03-10' })
  })

  it('never spans a blocked night: it restarts on the clicked day', () => {
    expect(pick('2027-03-08', '2027-03-14', '2027-03-14')).toEqual({ from: '2027-03-14', to: '2027-03-14' })
    expect(pick('2027-03-08', '2027-03-13', '2027-03-08')).toEqual({ from: '2027-03-08', to: '2027-03-08' })
  })

  it('keeps the current selection when the clicked day cannot start a stay', () => {
    const current = { from: '2027-03-08', to: '2027-03-10' }
    expect(nextStayRange(blocked, { from: '2027-03-10', to: '2027-03-10' }, '2027-03-10', current)).toEqual(current)
  })

  it('clears when the picker clears', () => {
    expect(nextStayRange(blocked, {}, '2027-03-08', { from: '2027-03-08' })).toEqual({})
  })
})

describe('isCompleteStay', () => {
  it('needs a check-in and a check-out at least one night later', () => {
    expect(isCompleteStay({})).toBe(false)
    expect(isCompleteStay({ from: '2027-03-10' })).toBe(false)
    expect(isCompleteStay({ from: '2027-03-10', to: '2027-03-10' })).toBe(false)
    expect(isCompleteStay({ from: '2027-03-10', to: '2027-03-11' })).toBe(true)
  })
})
