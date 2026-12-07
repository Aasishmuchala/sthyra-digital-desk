// lib/duerules.ts: the four due rules, what a person types, and the working-day count.
import { describe, expect, it } from 'vitest'
import { dueFromRule, nthWorkingDay, parseDue, showDue } from '@/lib/duerules'

describe('nthWorkingDay', () => {
  it('counts a working start as day 1', () => {
    expect(nthWorkingDay('2026-12-07', 1)).toBe('2026-12-07')
    expect(nthWorkingDay('2026-12-07', 3)).toBe('2026-12-09')
    expect(nthWorkingDay('2026-12-07', 6)).toBe('2026-12-14')
  })
  it('starts on the next Monday from a weekend', () => {
    expect(nthWorkingDay('2026-12-12', 1)).toBe('2026-12-14')
    expect(nthWorkingDay('2026-12-13', 1)).toBe('2026-12-14')
    expect(nthWorkingDay('2026-12-12', 2)).toBe('2026-12-15')
  })
})

describe('dueFromRule', () => {
  it('works out each form', () => {
    expect(dueFromRule('stage:3', { stageStart: '2026-12-07' })).toBe('2026-12-09')
    expect(dueFromRule('day:30', { cycleMonth: '2027-02' })).toBe('2027-02-28')
    expect(dueFromRule('day:12', { cycleMonth: '2027-02' })).toBe('2027-02-12')
    expect(dueFromRule('before:5', { cycleMonth: '2027-01' })).toBe('2026-12-27')
    expect(dueFromRule('next:3', { cycleMonth: '2026-12' })).toBe('2027-01-03')
  })
  it('answers null when it lacks what the rule needs', () => {
    expect(dueFromRule('stage:4', {})).toBeNull()
    expect(dueFromRule('day:4', { stageStart: '2026-12-07' })).toBeNull()
    expect(dueFromRule(null, { cycleMonth: '2027-01' })).toBeNull()
    expect(dueFromRule('nonsense', { cycleMonth: '2027-01' })).toBeNull()
  })
  it('never goes earlier than notBefore', () => {
    expect(dueFromRule('before:5', { cycleMonth: '2027-01', notBefore: '2027-01-18' })).toBe('2027-01-18')
    expect(dueFromRule('day:20', { cycleMonth: '2027-01', notBefore: '2027-01-18' })).toBe('2027-01-20')
  })
})

describe('parseDue and showDue', () => {
  it('reads a Retainer', () => {
    expect(parseDue('-5', 'retainer')).toBe('before:5')
    expect(parseDue('Next 3', 'retainer')).toBe('next:3')
    expect(parseDue('next 3', 'retainer')).toBe('next:3')
    expect(parseDue('12', 'retainer')).toBe('day:12')
  })
  it('reads a Fixed-scope', () => {
    expect(parseDue('4', 'fixed')).toBe('stage:4')
    expect(parseDue('', 'fixed')).toBeNull()
    expect(parseDue('  ', 'retainer')).toBeNull()
  })
  it('refuses what is out of range', () => {
    for (const [t, k] of [['Next 40', 'retainer'], ['0', 'fixed'], ['-2', 'fixed'], ['61', 'fixed'], ['32', 'retainer'], ['-11', 'retainer'], ['soon', 'fixed']] as const) {
      expect(parseDue(t, k)).toBe('invalid')
    }
  })
  it('shows what was typed', () => {
    for (const x of ['-5', 'Next 3', '12']) expect(showDue(parseDue(x, 'retainer') as string)).toBe(x)
    expect(showDue(parseDue('4', 'fixed') as string)).toBe('4')
    expect(showDue(null)).toBe('')
  })
})
