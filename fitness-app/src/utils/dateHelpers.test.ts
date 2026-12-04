import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  daysAgo,
  daysBetween,
  formatDate,
  formatDuration,
  formatShortDate,
  formatTime,
  getGreeting,
  getWeekDates,
  localDateStr,
  today,
} from './dateHelpers';

// Every expected value here is worked out by hand for America/Los_Angeles, the
// zone vitest.config.ts pins the suite to: 8 hours behind UTC in winter (PST),
// 7 hours behind in summer (PDT). In 2026 the clocks go forward on Sunday
// 8 March and back on Sunday 1 November.
//
// Los Angeles is behind UTC, so from late afternoon the UTC date is already
// tomorrow. That is where `toISOString().split('T')[0]` names the wrong day,
// and the clock-based tests below sit inside that window on purpose.

/** Freeze "now" at a UTC instant. The comment beside each call gives the local time. */
function freezeAt(utcInstant: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(utcInstant));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the time zone the suite runs in', () => {
  it('is America/Los_Angeles', () => {
    const minutesBehindUtc = {
      january: new Date('2026-01-15T12:00:00Z').getTimezoneOffset(),
      july: new Date('2026-07-15T12:00:00Z').getTimezoneOffset(),
    };
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(
      minutesBehindUtc,
      `The date tests need America/Los_Angeles (480 minutes behind UTC in January, 420 in July) ` +
        `but this process is in "${zone}". fitness-app/vitest.config.ts sets the zone, so run the ` +
        `suite through that config ("npm test")`,
    ).toEqual({ january: 480, july: 420 });
  });
});

describe('localDateStr', () => {
  it('changes day at local midnight, not at UTC midnight', () => {
    // Winter: local midnight is 08:00 UTC.
    expect(localDateStr(new Date('2026-01-10T07:59:59.999Z'))).toBe('2026-01-09');
    expect(localDateStr(new Date('2026-01-10T08:00:00.000Z'))).toBe('2026-01-10');
    // Summer: local midnight is 07:00 UTC.
    expect(localDateStr(new Date('2026-07-04T06:59:59.999Z'))).toBe('2026-07-03');
    expect(localDateStr(new Date('2026-07-04T07:00:00.000Z'))).toBe('2026-07-04');
    // UTC midnight is 17:00 the day before.
    expect(localDateStr(new Date('2026-07-04T00:00:00.000Z'))).toBe('2026-07-03');
  });

  it('stays in the old year until local midnight on 31 December', () => {
    // 19:00 on 31 December 2026 in Los Angeles is 03:00 on 1 January 2027 in UTC.
    expect(localDateStr(new Date('2027-01-01T03:00:00Z'))).toBe('2026-12-31');
    expect(localDateStr(new Date('2027-01-01T08:00:00Z'))).toBe('2027-01-01');
  });

  it('gives 29 February in a leap year', () => {
    // 2028 is a leap year. 23:59:59 on 29 February (PST) is 07:59:59 on 1 March in UTC.
    expect(localDateStr(new Date('2028-03-01T07:59:59Z'))).toBe('2028-02-29');
    expect(localDateStr(new Date('2028-03-01T08:00:00Z'))).toBe('2028-03-01');
  });

  it('pads single-digit months and days with a zero', () => {
    expect(localDateStr(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(localDateStr(new Date(2026, 8, 9, 23, 59))).toBe('2026-09-09');
  });
});

describe('today', () => {
  it('is the local day, also in the evening when UTC is already on tomorrow', () => {
    freezeAt('2026-06-10T05:00:00Z'); // 22:00 on 9 June
    expect(today()).toBe('2026-06-09');

    freezeAt('2026-06-10T07:00:30Z'); // 00:00:30 on 10 June
    expect(today()).toBe('2026-06-10');
  });
});

describe('formatDate and formatShortDate', () => {
  it('show the stored day, not the day before', () => {
    // A bare "2026-01-05" parses as UTC midnight, which is still 4 January in
    // Los Angeles. The helpers have to read it as a local day.
    expect(formatDate('2026-01-05')).toBe('Jan 5, 2026');
    expect(formatShortDate('2026-01-05')).toBe('Jan 5');
    // Year ends and 29 February.
    expect(formatDate('2026-12-31')).toBe('Dec 31, 2026');
    expect(formatDate('2027-01-01')).toBe('Jan 1, 2027');
    expect(formatShortDate('2028-02-29')).toBe('Feb 29');
  });
});

describe('formatTime', () => {
  // Newer ICU data puts a narrow no-break space (U+202F) before AM and PM where
  // older data has a plain space, so compare with every space made plain.
  const plainSpaces = (s: string) => s.replace(/\s/g, ' ');

  it('shows the local clock time with AM or PM', () => {
    expect(plainSpaces(formatTime(Date.UTC(2026, 0, 15, 17, 5)))).toBe('9:05 AM'); // 09:05 PST
    expect(plainSpaces(formatTime(Date.UTC(2026, 6, 15, 20, 30)))).toBe('1:30 PM'); // 13:30 PDT
    expect(plainSpaces(formatTime(Date.UTC(2026, 6, 15, 7, 0)))).toBe('12:00 AM'); // local midnight
  });
});

describe('formatDuration', () => {
  it('shows seconds, then minutes and seconds, below an hour', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(999)).toBe('0s');
    expect(formatDuration(59_999)).toBe('59s');
    expect(formatDuration(60_000)).toBe('1m 0s');
    expect(formatDuration(3_599_999)).toBe('59m 59s');
  });

  it('shows hours and minutes from an hour up, without the seconds', () => {
    expect(formatDuration(3_600_000)).toBe('1h 0m');
    expect(formatDuration(5_430_000)).toBe('1h 30m'); // 1 h 30 min 30 s
    expect(formatDuration(90_061_000)).toBe('25h 1m'); // 25 h 1 min 1 s: no days
  });
});

describe('daysAgo', () => {
  it('counts back from the local day, not the UTC day', () => {
    freezeAt('2026-06-10T05:00:00Z'); // 22:00 on 9 June
    expect(daysAgo(0)).toBe('2026-06-09');
    expect(daysAgo(1)).toBe('2026-06-08');
    expect(daysAgo(7)).toBe('2026-06-02');
  });

  it('crosses month ends, year ends and 29 February', () => {
    freezeAt('2026-01-01T20:00:00Z'); // noon on 1 January 2026
    expect(daysAgo(1)).toBe('2025-12-31');
    expect(daysAgo(31)).toBe('2025-12-01');
    expect(daysAgo(32)).toBe('2025-11-30');

    freezeAt('2028-03-01T20:00:00Z'); // noon on 1 March 2028, a leap year
    expect(daysAgo(1)).toBe('2028-02-29');

    freezeAt('2026-03-01T20:00:00Z'); // noon on 1 March 2026
    expect(daysAgo(1)).toBe('2026-02-28');
  });

  it('steps back whole calendar days over the 23-hour day when the clocks go forward', () => {
    // 00:30 on Monday 9 March 2026. Sunday 8 March had 23 hours, so 24 hours
    // earlier is 23:30 on Saturday 7 March: subtracting hours would skip Sunday.
    freezeAt('2026-03-09T07:30:00Z');
    expect(daysAgo(1)).toBe('2026-03-08');
    expect(daysAgo(2)).toBe('2026-03-07');
  });

  it('steps back whole calendar days over the 25-hour day when the clocks go back', () => {
    // 23:30 on Sunday 1 November 2026. That Sunday had 25 hours, so 24 hours
    // earlier is 00:30 on the same Sunday: subtracting hours would repeat it.
    freezeAt('2026-11-02T07:30:00Z');
    expect(daysAgo(1)).toBe('2026-10-31');
    expect(daysAgo(2)).toBe('2026-10-30');
  });
});

describe('daysBetween', () => {
  it('is zero for the same day and negative when the second day is earlier', () => {
    expect(daysBetween('2026-06-10', '2026-06-10')).toBe(0);
    expect(daysBetween('2026-06-10', '2026-06-11')).toBe(1);
    expect(daysBetween('2026-06-11', '2026-06-10')).toBe(-1);
  });

  it('counts across month ends, year ends and 29 February', () => {
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2026-01-31', '2026-03-01')).toBe(29);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
  });

  it('counts the 23-hour day when the clocks go forward as one day', () => {
    expect(daysBetween('2026-03-08', '2026-03-09')).toBe(1); // 23 hours apart
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2); // 47 hours apart
    expect(daysBetween('2026-03-09', '2026-03-08')).toBe(-1);
  });

  it('counts the 25-hour day when the clocks go back as one day', () => {
    expect(daysBetween('2026-11-01', '2026-11-02')).toBe(1); // 25 hours apart
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2); // 49 hours apart
    expect(daysBetween('2026-11-02', '2026-11-01')).toBe(-1);
  });
});

describe('getWeekDates', () => {
  const weekOf8June2026 = [
    '2026-06-08', // Monday
    '2026-06-09',
    '2026-06-10',
    '2026-06-11',
    '2026-06-12',
    '2026-06-13',
    '2026-06-14', // Sunday
  ];

  it('returns Monday to Sunday for a day inside the week and for the Monday itself', () => {
    expect(getWeekDates('2026-06-10')).toEqual(weekOf8June2026); // a Wednesday
    expect(getWeekDates('2026-06-08')).toEqual(weekOf8June2026);
  });

  it('puts a Sunday in the week that began on the Monday before it', () => {
    expect(getWeekDates('2026-06-14')).toEqual(weekOf8June2026);
    expect(getWeekDates('2026-06-15')[0]).toBe('2026-06-15'); // the next Monday starts a new week
  });

  it('crosses a year end and 29 February', () => {
    // 1 January 2026 is a Thursday.
    expect(getWeekDates('2026-01-01')).toEqual([
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
    ]);
    // 29 February 2028 is a Tuesday.
    expect(getWeekDates('2028-02-29')).toEqual([
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
      '2028-03-02',
      '2028-03-03',
      '2028-03-04',
      '2028-03-05',
    ]);
  });

  it('lists seven different days in the week the clocks go forward', () => {
    expect(getWeekDates('2026-03-08')).toEqual([
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08', // Sunday, 23 hours long
    ]);
  });

  it('lists seven different days in the week the clocks go back', () => {
    expect(getWeekDates('2026-11-01')).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01', // Sunday, 25 hours long
    ]);
  });
});

describe('getGreeting', () => {
  it('changes at local noon and at 5 pm', () => {
    const cases: [utcInstant: string, localTime: string, greeting: string][] = [
      ['2026-06-10T07:00:00Z', '00:00', 'Good morning'],
      ['2026-06-10T18:59:59Z', '11:59', 'Good morning'],
      ['2026-06-10T19:00:00Z', '12:00', 'Good afternoon'],
      ['2026-06-10T23:59:59Z', '16:59', 'Good afternoon'],
      ['2026-06-11T00:00:00Z', '17:00', 'Good evening'],
      ['2026-06-11T06:59:59Z', '23:59', 'Good evening'],
    ];
    for (const [utcInstant, localTime, greeting] of cases) {
      freezeAt(utcInstant);
      expect(getGreeting(), `at ${localTime} local time`).toBe(greeting);
    }
  });
});
