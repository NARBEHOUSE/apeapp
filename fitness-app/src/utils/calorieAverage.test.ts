import { afterEach, describe, expect, it, vi } from 'vitest';
import { averageDailyCalories, averageDays, isCompleteDay, rollingWindow } from './calorieAverage';

// The suite runs in America/Los_Angeles (see vitest.config.ts). The clock is
// frozen at 20:00 on Monday 9 March 2026 there, which is 03:00 on 10 March in
// UTC: the local day and the UTC day differ, and the clocks went forward the
// day before.
const MONDAY_EVENING = '2026-03-10T03:00:00Z';
const TODAY = '2026-03-09';

function freezeAt(utcInstant: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(utcInstant));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('rollingWindow', () => {
  it('is the seven days ending yesterday, oldest first', () => {
    freezeAt(MONDAY_EVENING);
    expect(rollingWindow(7)).toEqual([
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08', // yesterday; today is never in the window
    ]);
    expect(rollingWindow(1)).toEqual(['2026-03-08']);
    expect(rollingWindow(0)).toEqual([]);
  });

  it('steps back a whole window for each offset, with no overlap and no gap', () => {
    freezeAt(MONDAY_EVENING);
    expect(rollingWindow(7, 1)).toEqual([
      '2026-02-23',
      '2026-02-24',
      '2026-02-25',
      '2026-02-26',
      '2026-02-27',
      '2026-02-28',
      '2026-03-01', // the day before the first day of rollingWindow(7)
    ]);
    expect(rollingWindow(3, 2)).toEqual(['2026-02-28', '2026-03-01', '2026-03-02']);
  });
});

describe('isCompleteDay', () => {
  it('is false only for today, and takes today from the local calendar', () => {
    expect(isCompleteDay('2026-03-08', TODAY)).toBe(true);
    expect(isCompleteDay('2026-03-09', TODAY)).toBe(false);

    freezeAt(MONDAY_EVENING);
    expect(isCompleteDay('2026-03-09')).toBe(false); // today here, though already yesterday in UTC
    expect(isCompleteDay('2026-03-08')).toBe(true);
  });
});

describe('averageDays', () => {
  const saturday = { date: '2026-03-07' };
  const sunday = { date: '2026-03-08' };
  const monday = { date: TODAY };

  it('drops today and says so when there are complete days', () => {
    expect(averageDays([saturday, sunday, monday], TODAY)).toEqual({
      days: [saturday, sunday],
      todayExcluded: true,
    });
  });

  it('keeps every day and reports nothing dropped when today is not among them', () => {
    expect(averageDays([saturday, sunday], TODAY)).toEqual({
      days: [saturday, sunday],
      todayExcluded: false,
    });
    expect(averageDays([], TODAY)).toEqual({ days: [], todayExcluded: false });
  });

  it('counts today when it is the only day there is', () => {
    expect(averageDays([monday], TODAY)).toEqual({ days: [monday], todayExcluded: false });
  });
});

describe('averageDailyCalories', () => {
  it('averages the complete days and leaves a half-logged today out', () => {
    const days = [
      { date: '2026-03-07', total: 2000 },
      { date: '2026-03-08', total: 2500 },
      { date: TODAY, total: 600 },
    ];
    expect(averageDailyCalories(days, TODAY)).toBe(2250); // with today it would be 1700
  });

  it('uses today alone at the start of a week, and is 0 when nothing is logged', () => {
    expect(averageDailyCalories([{ date: TODAY, total: 600 }], TODAY)).toBe(600);
    expect(averageDailyCalories([], TODAY)).toBe(0);
  });

  it('counts a logged day that totals 0 and rounds to a whole calorie', () => {
    const withZeroDay = [
      { date: '2026-03-07', total: 0 },
      { date: '2026-03-08', total: 2000 },
    ];
    expect(averageDailyCalories(withZeroDay, TODAY)).toBe(1000);

    const halfCalorie = [
      { date: '2026-03-07', total: 1800 },
      { date: '2026-03-08', total: 1801 },
    ];
    expect(averageDailyCalories(halfCalorie, TODAY)).toBe(1801); // 1800.5 rounds up
  });
});
