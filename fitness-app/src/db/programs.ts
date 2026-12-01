import { getDB } from './index';
import type { Program } from '../types';
import upperLower from '../data/programs/upper-lower-5day.json';
import fullBody from '../data/programs/full-body-3day.json';
import broSplit from '../data/programs/bro-split.json';

const BUILT_IN_PROGRAMS: Program[] = [
  upperLower as Program,
  fullBody as Program,
  broSplit as Program,
];

export async function initializePrograms(): Promise<void> {
  const db = await getDB();
  for (const program of BUILT_IN_PROGRAMS) {
    const existing = await db.get('programs', program.id);
    if (!existing) {
      await db.put('programs', program);
    }
  }
}

/**
 * Every library entry — strict programs and standalone workouts alike. They share a
 * store so that a single exercise-id map covers both; callers that care about the
 * difference split on `kind` via the helpers in utils/workoutLibrary.
 */
export async function getAllPrograms(): Promise<Program[]> {
  const db = await getDB();
  return db.getAll('programs');
}

export async function getProgram(id: string): Promise<Program | undefined> {
  const db = await getDB();
  return db.get('programs', id);
}

export async function saveProgram(program: Program): Promise<void> {
  const db = await getDB();
  // Capture the exercises as they stand onto any session that logged them, BEFORE the
  // edit lands. Editing a workout must never reach backwards and strip the names off
  // workouts already in the books.
  const previous = await db.get('programs', program.id);
  if (previous) {
    const { freezeSessionHistory } = await import('./workouts');
    await freezeSessionHistory([previous]);
  }
  await db.put('programs', program);
  // Auto-save all exercises, and their alternatives, to the custom exercise library.
  // Main exercises go first so a name used both ways keeps its own muscle; an
  // alternative is a swap for the same slot, so it takes that exercise's muscle.
  const { bulkSaveFromProgram } = await import('./customExercises');
  const allExercises = program.days.flatMap((d) => d.exercises);
  const exercises = [
    ...allExercises.map((e) => ({ name: e.name, muscle: e.muscle || '' })),
    ...allExercises.flatMap((e) => (e.alternatives || []).map((alt) => ({ name: alt, muscle: e.muscle || '' }))),
  ].filter((e) => e.name.trim());
  bulkSaveFromProgram(exercises);
}

export async function deleteProgram(id: string): Promise<void> {
  const db = await getDB();
  // Same reason as saveProgram: the logged history outlives the library entry.
  const existing = await db.get('programs', id);
  if (existing) {
    const { freezeSessionHistory } = await import('./workouts');
    await freezeSessionHistory([existing]);
  }
  await db.delete('programs', id);
}

export async function duplicateProgram(id: string, newName: string): Promise<Program> {
  const original = await getProgram(id);
  if (!original) throw new Error('Program not found');

  const now = new Date().toISOString();
  const duplicate: Program = {
    ...original,
    id: crypto.randomUUID(),
    name: newName,
    isBuiltIn: false,
    createdAt: now,
    updatedAt: now,
    days: original.days.map((day) => ({
      ...day,
      id: crypto.randomUUID(),
      exercises: day.exercises.map((ex) => ({ ...ex, id: crypto.randomUUID() })),
    })),
  };

  await saveProgram(duplicate);
  return duplicate;
}
