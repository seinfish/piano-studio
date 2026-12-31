import { describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../src/i18n/translations';

describe('i18n translations', () => {
  it('has 100% key parity between English and Swedish with non-empty strings', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const svKeys = Object.keys(TRANSLATIONS.sv).sort();
    expect(svKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const k = key as keyof typeof TRANSLATIONS.en;
      expect(TRANSLATIONS.en[k].trim().length).toBeGreaterThan(0);
      expect(TRANSLATIONS.sv[k].trim().length).toBeGreaterThan(0);
    }
  });
});
