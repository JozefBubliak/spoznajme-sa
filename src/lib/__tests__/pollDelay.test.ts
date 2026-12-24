import { describe, expect, it } from '@jest/globals'
import { nextPollDelay } from '../pollDelay'

const base = { phase: 'playing', hidden: false, idleMs: 0, live: true }
const MIN = 60_000

describe('nextPollDelay', () => {
  it('stops while the page is hidden or forgotten', () => {
    expect(nextPollDelay({ ...base, hidden: true })).toBeNull()
    expect(nextPollDelay({ ...base, idleMs: 60 * MIN })).toBeNull()
  })
  it('is only a slow safety net while realtime works', () => {
    expect(nextPollDelay(base)).toBe(15_000)
    expect(nextPollDelay({ ...base, phase: 'lobby' })).toBe(15_000)
  })
  it('takes over quickly when realtime does not work', () => {
    expect(nextPollDelay({ ...base, live: false })).toBe(2_000)
    expect(nextPollDelay({ ...base, live: false, phase: 'lobby' })).toBe(4_000)
    expect(nextPollDelay({ ...base, live: false, phase: undefined })).toBe(4_000)
  })
  it('slows down after the game and when nothing changes', () => {
    expect(nextPollDelay({ ...base, phase: 'final' })).toBe(60_000)
    expect(nextPollDelay({ ...base, live: false, phase: 'final' })).toBe(20_000)
    expect(nextPollDelay({ ...base, live: false, idleMs: 10 * MIN })).toBe(30_000)
  })
})
