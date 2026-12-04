import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  convertServingUnit,
  fmtWeight,
  fromDisplayWeight,
  getWeightUnit,
  gramsToServing,
  normaliseServingUnit,
  servingToGrams,
  toDisplayWeight,
} from './units';

// Weights are stored in pounds. Kilograms exist only at the screen edge: shown
// to the nearest 0.25 kg, and a kilogram entry is stored to the nearest 0.1 lb.

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * The tests run in Node, which has no browser storage. This stands in for it,
 * holding `stored` under the key the dashboard settings are saved under.
 */
function stubDashboardSettings(stored: string | null) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'fitos-dashboard-cards' ? stored : null),
  });
}

describe('getWeightUnit', () => {
  it('is pounds until the user picks a unit', () => {
    stubDashboardSettings(null);
    expect(getWeightUnit()).toBe('lbs');
  });

  it('is the unit saved in the dashboard settings', () => {
    stubDashboardSettings(JSON.stringify({ weightUnit: 'kg' }));
    expect(getWeightUnit()).toBe('kg');
  });

  it('falls back to pounds when the saved settings have no unit or cannot be read', () => {
    stubDashboardSettings(JSON.stringify({ steps: true })); // saved before the unit setting existed
    expect(getWeightUnit()).toBe('lbs');

    stubDashboardSettings('{"weightUnit":'); // cut-off JSON
    expect(getWeightUnit()).toBe('lbs');
  });
});

describe('toDisplayWeight and fromDisplayWeight', () => {
  it('show and store pounds exactly as given', () => {
    expect(toDisplayWeight(185.5, 'lbs')).toBe(185.5);
    expect(toDisplayWeight(0, 'lbs')).toBe(0);
    expect(fromDisplayWeight(185.5, 'lbs')).toBe(185.5);
  });

  it('show kilograms rounded to the nearest 0.25', () => {
    expect(toDisplayWeight(45, 'kg')).toBe(20.5); // 20.41 kg
    expect(toDisplayWeight(100, 'kg')).toBe(45.25); // 45.36 kg
    expect(toDisplayWeight(135, 'kg')).toBe(61.25); // 61.23 kg
    expect(toDisplayWeight(225, 'kg')).toBe(102); // 102.06 kg
    expect(toDisplayWeight(315, 'kg')).toBe(143); // 142.88 kg
    expect(toDisplayWeight(0, 'kg')).toBe(0);
  });

  it('store a kilogram entry as pounds, to one decimal place', () => {
    expect(fromDisplayWeight(20, 'kg')).toBe(44.1); // 44.09 lb
    expect(fromDisplayWeight(60, 'kg')).toBe(132.3); // 132.28 lb
    expect(fromDisplayWeight(100, 'kg')).toBe(220.5); // 220.46 lb
    expect(fromDisplayWeight(102.5, 'kg')).toBe(226); // 225.97 lb
    expect(fromDisplayWeight(0, 'kg')).toBe(0);
  });

  it('give back the kilograms that were typed, for weights on a 0.25 kg step', () => {
    for (const kg of [1.25, 20, 62.5, 100, 142.5]) {
      expect(toDisplayWeight(fromDisplayWeight(kg, 'kg'), 'kg'), `${kg} kg`).toBe(kg);
    }
  });

  it('give back a rounded number for a weight off the 0.25 kg step', () => {
    expect(fromDisplayWeight(72.4, 'kg')).toBe(159.6); // 159.61 lb
    expect(toDisplayWeight(159.6, 'kg')).toBe(72.5); // 72.39 kg
  });
});

describe('fmtWeight', () => {
  it('puts the unit after the displayed number', () => {
    expect(fmtWeight(185.5, 'lbs')).toBe('185.5 lbs');
    expect(fmtWeight(225, 'kg')).toBe('102 kg');
    expect(fmtWeight(100, 'kg')).toBe('45.25 kg');
  });
});

describe('servingToGrams and gramsToServing', () => {
  it('convert ounces at 28.3495 grams each', () => {
    expect(servingToGrams(1, 'oz')).toBe(28.3495);
    expect(servingToGrams(4, 'oz')).toBe(113.398);
    expect(gramsToServing(28.3495, 'oz')).toBe(1);
    expect(gramsToServing(113.398, 'oz')).toBe(4);
  });

  it('leave grams, cups and servings as the number they were given', () => {
    expect(servingToGrams(150, 'g')).toBe(150);
    expect(servingToGrams(2, 'cup')).toBe(2);
    expect(servingToGrams(1.5, 'serving')).toBe(1.5);
    expect(gramsToServing(150, 'g')).toBe(150);
    expect(gramsToServing(2, 'cup')).toBe(2);
    expect(gramsToServing(1.5, 'serving')).toBe(1.5);
  });
});

describe('normaliseServingUnit', () => {
  it('recognises the four units in any letter case', () => {
    expect(normaliseServingUnit('g')).toBe('g');
    expect(normaliseServingUnit('oz')).toBe('oz');
    expect(normaliseServingUnit('OZ')).toBe('oz');
    expect(normaliseServingUnit('cup')).toBe('cup');
    expect(normaliseServingUnit('Cup')).toBe('cup');
    expect(normaliseServingUnit('serving')).toBe('serving');
    expect(normaliseServingUnit('srv')).toBe('serving'); // the label the unit picker shows
    expect(normaliseServingUnit('SRV')).toBe('serving');
  });

  it('treats a missing or unknown unit as grams', () => {
    expect(normaliseServingUnit(undefined)).toBe('g');
    expect(normaliseServingUnit('')).toBe('g');
    expect(normaliseServingUnit('ml')).toBe('g');
    // Units the CSV importers write on the entries they create.
    expect(normaliseServingUnit('meal')).toBe('g');
    expect(normaliseServingUnit('day')).toBe('g');
  });
});

describe('convertServingUnit', () => {
  it('converts grams to ounces, rounded to two decimal places', () => {
    expect(convertServingUnit(28.3495, 'g', 'oz')).toBe(1);
    expect(convertServingUnit(50, 'g', 'oz')).toBe(1.76); // 1.7637 oz
    expect(convertServingUnit(100, 'g', 'oz')).toBe(3.53); // 3.5274 oz
  });

  it('converts ounces to grams, rounded to one decimal place', () => {
    expect(convertServingUnit(1, 'oz', 'g')).toBe(28.3); // 28.3495 g
    expect(convertServingUnit(4, 'oz', 'g')).toBe(113.4); // 113.398 g
    expect(convertServingUnit(8, 'oz', 'g')).toBe(226.8); // 226.796 g
  });

  it('returns the number unchanged when the unit stays the same or is a cup or a serving', () => {
    expect(convertServingUnit(33.333, 'g', 'g')).toBe(33.333); // no rounding either
    expect(convertServingUnit(2, 'cup', 'g')).toBe(2);
    expect(convertServingUnit(100, 'g', 'cup')).toBe(100);
    expect(convertServingUnit(1, 'serving', 'oz')).toBe(1);
  });
});
