import { describe, expect, it } from 'vitest';
import type { Program, WorkoutDay, WorkoutSession } from '../types';
import { dayBadge, dayIdentityOf, entryDayBadge, sessionBadge } from './workoutLibrary';

// A logged session wears the badge its workout has in the library, the same one the
// editor shows, so history matches what the user assigned.

function day(overrides: Partial<WorkoutDay> = {}): WorkoutDay {
  return {
    id: 'day-1',
    label: '',
    tag: 'UPPER',
    title: 'Upper',
    subtitle: '',
    accent: '#5b6ef5',
    note: '',
    exercises: [],
    ...overrides,
  };
}

function entry(kind: 'workout' | 'program', days: WorkoutDay[]): Program {
  return {
    id: 'entry-1',
    kind,
    name: 'My Entry',
    description: '',
    isBuiltIn: false,
    days,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function session(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'session-1',
    profileId: 'profile-1',
    programId: 'entry-1',
    dayId: 'day-1',
    date: '2026-12-09',
    startTime: 0,
    sets: {},
    ...overrides,
  };
}

describe('dayBadge', () => {
  it('badges a standalone workout by the start of its tag, in its colour', () => {
    expect(dayBadge(day(), true, 0)).toEqual({ label: 'UP', accent: '#5b6ef5' });
  });

  it('falls back to W for a standalone workout with no tag', () => {
    expect(dayBadge(day({ tag: '  ' }), true, 0).label).toBe('W');
  });

  it('badges a program day by its label, or its position when the label is blank', () => {
    expect(dayBadge(day({ label: 'D2' }), false, 1).label).toBe('D2');
    expect(dayBadge(day({ label: '' }), false, 2).label).toBe('D3');
  });

  it('uses the default colour when a day has none', () => {
    expect(dayBadge(day({ accent: '' }), true, 0).accent).toBe('#e8572a');
  });
});

describe('entryDayBadge', () => {
  it('tells standalone workouts and program days apart by the entry', () => {
    const d = day({ label: '' });
    expect(entryDayBadge(entry('workout', [d]), d).label).toBe('UP');
    expect(entryDayBadge(entry('program', [day({ id: 'other' }), d]), d).label).toBe('D2');
  });
});

describe('dayIdentityOf', () => {
  it('records the badge a standalone workout shows, not its blank label', () => {
    const d = day();
    expect(dayIdentityOf(entry('workout', [d]), d)).toMatchObject({ label: 'UP', accent: '#5b6ef5' });
  });
});

describe('sessionBadge', () => {
  const recorded = { label: '', accent: '#ff6b6b', tag: 'UPPER' };
  const current = { label: 'UP', accent: '#2e9e6b' };

  it('follows the badge the workout has in the library now', () => {
    expect(sessionBadge(session({ performedAs: recorded }), current)).toEqual(current);
  });

  it('keeps a badge the user set on the session itself', () => {
    const own = session({ label: 'XY', accent: '#a855f7', performedAs: recorded });
    expect(sessionBadge(own, current)).toEqual({ label: 'XY', accent: '#a855f7' });
  });

  it('falls back to the badge recorded at the time once the workout is gone', () => {
    const s = session({ performedAs: { label: 'D1', accent: '#ff6b6b' } });
    expect(sessionBadge(s, undefined)).toEqual({ label: 'D1', accent: '#ff6b6b' });
  });

  it('shows W in the default colour when nothing describes the badge', () => {
    expect(sessionBadge(session(), undefined)).toEqual({ label: 'W', accent: '#e8572a' });
  });
});
