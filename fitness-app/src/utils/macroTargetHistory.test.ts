import { describe, expect, it } from 'vitest';
import type { MacroTargets, Profile } from '../types';
import {
  getFitnessGoalForDate,
  getMacroTargetsForDate,
  getTargetEffectiveDate,
} from './macroTargetHistory';

const CUT: MacroTargets = { calories: 2000, protein: 180, carbs: 180, fat: 60 };
const MAINTAIN: MacroTargets = { calories: 2500, protein: 180, carbs: 280, fat: 75 };
const BULK: MacroTargets = { calories: 3000, protein: 190, carbs: 380, fat: 80 };

/** An invented profile. Its current targets are BULK and its current goal is "build". */
function profileWith(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'p1',
    name: 'Test profile',
    goal: '',
    startDate: '2026-01-01',
    avatarColor: 'blue',
    units: 'imperial',
    macroTargets: BULK,
    restTimerDuration: 90,
    measurementUnit: 'in',
    bodyStats: {
      gender: 'female',
      age: 30,
      heightCm: 170,
      weightKg: 65,
      activityLevel: 'moderate',
      fitnessGoal: 'build',
    },
    ...overrides,
  };
}

/** Three phases, stored out of date order on purpose. The last one has no goal recorded. */
function profileWithThreePhases(): Profile {
  return profileWith({
    macroTargetHistory: [
      { date: '2026-03-01', macroTargets: MAINTAIN, fitnessGoal: 'maintain' },
      { date: '2026-01-01', macroTargets: CUT, fitnessGoal: 'lose' },
      { date: '2026-04-15', macroTargets: BULK },
    ],
  });
}

describe('getMacroTargetsForDate', () => {
  it('gives a past day the targets that were in effect then, not the current ones', () => {
    const profile = profileWithThreePhases();
    expect(getMacroTargetsForDate(profile, '2026-02-10')).toEqual(CUT);
    expect(getMacroTargetsForDate(profile, '2026-03-20')).toEqual(MAINTAIN);
    expect(getMacroTargetsForDate(profile, '2026-06-01')).toEqual(BULK);
  });

  it('applies a change from the date it is recorded on', () => {
    const profile = profileWithThreePhases();
    expect(getMacroTargetsForDate(profile, '2026-02-28')).toEqual(CUT);
    expect(getMacroTargetsForDate(profile, '2026-03-01')).toEqual(MAINTAIN);
    expect(getMacroTargetsForDate(profile, '2026-04-14')).toEqual(MAINTAIN);
    expect(getMacroTargetsForDate(profile, '2026-04-15')).toEqual(BULK);
  });

  it('uses the current targets for every date when no history is tracked', () => {
    expect(getMacroTargetsForDate(profileWith(), '2025-06-01')).toEqual(BULK);
    expect(getMacroTargetsForDate(profileWith({ macroTargetHistory: [] }), '2026-06-01')).toEqual(BULK);
  });

  it('leaves the history stored on the profile in the order it was in', () => {
    const profile = profileWithThreePhases();
    getMacroTargetsForDate(profile, '2026-03-20');
    expect(profile.macroTargetHistory?.map((entry) => entry.date)).toEqual([
      '2026-03-01',
      '2026-01-01',
      '2026-04-15',
    ]);
  });

  // The code and its comment disagree here, so neither answer is pinned yet.
  it.todo(
    'decide what a date before the first tracked change gets: the code returns the earliest ' +
      'tracked targets, the comment above getMacroTargetsForDate says the current targets',
  );
});

describe('getFitnessGoalForDate', () => {
  it('gives the goal recorded with the change, or the current goal when none was recorded', () => {
    const profile = profileWithThreePhases();
    expect(getFitnessGoalForDate(profile, '2026-02-10')).toBe('lose');
    expect(getFitnessGoalForDate(profile, '2026-03-20')).toBe('maintain');
    expect(getFitnessGoalForDate(profile, '2026-06-01')).toBe('build'); // the 15 April entry has no goal
    expect(getFitnessGoalForDate(profileWith({ bodyStats: undefined }), '2026-06-01')).toBeUndefined();
  });
});

describe('getTargetEffectiveDate', () => {
  it('is the date the targets for that day took effect', () => {
    const profile = profileWithThreePhases();
    expect(getTargetEffectiveDate(profile, '2026-01-01')).toBe('2026-01-01');
    expect(getTargetEffectiveDate(profile, '2026-03-20')).toBe('2026-03-01');
    expect(getTargetEffectiveDate(profile, '2026-06-01')).toBe('2026-04-15');
    expect(getTargetEffectiveDate(profileWith(), '2026-06-01')).toBeUndefined(); // no history
  });
});
