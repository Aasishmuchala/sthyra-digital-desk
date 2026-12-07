// lib/format.ts: dates, money, sizes and form input as the screens show them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays, daysBetween, fileSize, fmtDate, fmtDay, fmtShort, fmtTime, initials, isoOrNull, money, rupees, textOrNull, today, two, workingDaysBetween, dayOf } from '@/lib/format'

afterEach(() => {
  vi.useRealTimers()
})

describe('today', () => {
  it('is the date in India, not in UTC', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-26T19:00:00Z')) // 00:30 on 27 Nov in India
    expect(today()).toBe('2026-11-27')
    vi.setSystemTime(new Date('2026-12-31T18:29:00Z')) // 23:59 on 31 Dec in India
    expect(today()).toBe('2026-12-31')
    vi.setSystemTime(new Date('2026-12-31T18:31:00Z')) // 00:01 on 1 Jan in India
    expect(today()).toBe('2027-01-01')
  })
})

describe('showing dates', () => {
  it('fmtDate, fmtShort and fmtDay', () => {
    expect(fmtDate('2026-11-12')).toBe('12 Nov 2026')
    expect(fmtDate('2027-01-01')).toBe('1 Jan 2027')
    expect(fmtShort('2026-12-31')).toBe('31 Dec')
    expect(fmtDay('2026-12-08')).toBe('Tue 8 Dec')
    expect(fmtDay('2027-01-01')).toBe('Fri 1 Jan')
    expect(fmtDay('2028-02-29')).toBe('Tue 29 Feb')
  })
  it('shows nothing for nothing or for text that is not a date', () => {
    for (const v of [null, undefined, '', 'soon', '12/11/2026']) {
      expect(fmtDate(v)).toBe('')
      expect(fmtShort(v)).toBe('')
      expect(fmtDay(v)).toBe('')
    }
  })
  it('fmtTime shows an instant in India time', () => {
    expect(fmtTime('2026-11-14T10:42:00.000Z')).toBe('14 Nov 2026, 4:12 pm')
    expect(fmtTime('2026-12-31T19:00:00.000Z')).toBe('1 Jan 2027, 12:30 am')
    expect(fmtTime('not a time')).toBe('')
    expect(fmtTime(null)).toBe('')
  })
})

describe('counting days', () => {
  it('daysBetween across month, year and leap-day ends', () => {
    expect(daysBetween('2026-11-28', '2026-12-03')).toBe(5)
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2)
    expect(daysBetween('2027-02-28', '2027-03-01')).toBe(1)
    expect(daysBetween('2026-12-03', '2026-11-28')).toBe(-5)
    expect(daysBetween('2026-11-27', '2026-11-27')).toBe(0)
  })
  it('addDays across month and year ends, both ways', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-11-27', 0)).toBe('2026-11-27')
  })
  it('workingDaysBetween counts Monday to Friday after the first day', () => {
    expect(workingDaysBetween('2026-11-27', '2026-11-30')).toBe(1) // Friday to Monday
    expect(workingDaysBetween('2026-11-27', '2026-11-28')).toBe(0) // Friday to Saturday
    expect(workingDaysBetween('2026-11-28', '2026-11-29')).toBe(0) // the weekend
    expect(workingDaysBetween('2026-11-27', '2026-11-27')).toBe(0)
    expect(workingDaysBetween('2026-11-23', '2026-11-27')).toBe(4) // Monday to Friday, not counting Monday
    expect(workingDaysBetween('2026-11-20', '2026-12-04')).toBe(10) // two whole weeks
    expect(workingDaysBetween('2026-12-31', '2027-01-04')).toBe(2) // Thursday to Monday over the year end
    expect(workingDaysBetween('2026-11-02', '2026-11-27')).toBe(19)
    expect(workingDaysBetween('2026-11-30', '2026-11-27')).toBe(0) // backwards
  })
})

describe('money and sizes', () => {
  it('rupees uses Indian grouping, with no space after the sign', () => {
    expect(rupees(750000)).toBe('₹7,50,000')
    expect(rupees(12345678)).toBe('₹1,23,45,678')
    expect(rupees(1000)).toBe('₹1,000')
    expect(rupees(999)).toBe('₹999')
    expect(rupees(0)).toBe('₹0')
    expect(rupees(null)).toBe('')
    expect(rupees(undefined)).toBe('')
  })
  it('money adds "a month" when the figure is monthly, and shows nothing for no amount', () => {
    expect(money(210000, true)).toBe('₹2,10,000 a month')
    expect(money(750000, false)).toBe('₹7,50,000')
    expect(money(750000)).toBe('₹7,50,000')
    expect(money(null, true)).toBe('')
    expect(money(undefined, false)).toBe('')
  })
  it('fileSize in B, KB, MB and GB (powers of ten)', () => {
    expect(fileSize(0)).toBe('0 B')
    expect(fileSize(999)).toBe('999 B')
    expect(fileSize(1000)).toBe('1 KB')
    expect(fileSize(1500)).toBe('2 KB')
    expect(fileSize(999_499)).toBe('999 KB')
    expect(fileSize(31_000_000)).toBe('31 MB')
    expect(fileSize(1e9)).toBe('1.0 GB')
    expect(fileSize(86.4e9)).toBe('86.4 GB')
    expect(fileSize(100 * 1024 ** 3)).toBe('107.4 GB')
  })
  it('two and initials', () => {
    expect(two(0)).toBe('00')
    expect(two(3)).toBe('03')
    expect(two(10)).toBe('10')
    expect(two(123)).toBe('123')
    expect(initials('Kabir Sethi')).toBe('KS')
    expect(initials('  priya   nair  ')).toBe('PN')
    expect(initials('Ishaan Rao Kumar')).toBe('IR')
    expect(initials('Meera')).toBe('M')
  })
})

describe('form input', () => {
  it('isoOrNull keeps a real date', () => {
    expect(isoOrNull('2026-11-27')).toBe('2026-11-27')
    expect(isoOrNull('2028-02-29')).toBe('2028-02-29')
  })
  it('isoOrNull refuses anything that is not YYYY-MM-DD', () => {
    for (const v of ['', ' 2026-11-27', '2026-11-27 ', '2026-11-27T00:00', '27-11-2026', '2026/11/27', '2026-1-7', 20261127, null, undefined, {}, ['2026-11-27']]) {
      expect(isoOrNull(v)).toBeNull()
    }
  })
  // Known fault in lib/format.ts: Date.UTC rolls 13 over into next January and 30 Feb into March, so these pass the
  // check. These tests document it; when isoOrNull is fixed they turn red: change `it.fails` to `it`.
  it('isoOrNull refuses a month that does not exist (2026-13-01)', () => {
    expect(isoOrNull('2026-13-01')).toBeNull()
  })
  it('isoOrNull refuses a day that does not exist (2026-02-30)', () => {
    expect(isoOrNull('2026-02-30')).toBeNull()
  })
  it('textOrNull trims, empties to null and cuts to the maximum', () => {
    expect(textOrNull('  Landscape plan  ')).toBe('Landscape plan')
    expect(textOrNull('   ')).toBeNull()
    expect(textOrNull('')).toBeNull()
    expect(textOrNull(42)).toBeNull()
    expect(textOrNull(null)).toBeNull()
    expect(textOrNull(undefined)).toBeNull()
    expect(textOrNull('abcdef', 3)).toBe('abc')
    expect(textOrNull('  abcdef  ', 3)).toBe('abc')
    expect(textOrNull('x'.repeat(2500))).toHaveLength(2000)
  })
})

describe('dayOf', () => {
  it('gives the India day of a time, and null for nothing', () => {
    expect(dayOf('2026-12-07T05:30:00.000Z')).toBe('2026-12-07') // 11:00 in India
    expect(dayOf('2026-12-06T20:00:00.000Z')).toBe('2026-12-07') // 01:30 the next day in India
    expect(dayOf('2026-12-07T18:29:59.000Z')).toBe('2026-12-07') // a second before midnight in India
    expect(dayOf('2026-12-07T18:30:00.000Z')).toBe('2026-12-08')
    expect(dayOf(null)).toBeNull()
    expect(dayOf('')).toBeNull()
    expect(dayOf('not a time')).toBeNull()
  })
})
