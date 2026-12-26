import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/throwing/catalog';

describe('what the store needs to know', () => {
  it('has a price, a shelf and a product text for everything there is to throw, but for what viewers send', () => {
    for (const d of CATALOG) {
      if (d.fan !== undefined) { expect(d.price, d.id).toBeUndefined(); expect(d.starter, d.id).toBeUndefined(); continue; }
      expect(Number.isInteger(d.price) && d.price! > 0, d.id).toBe(true);
      expect(d.kind, d.id).toBeTruthy();
      expect(d.pitch!.length, d.id).toBeGreaterThan(20);
    }
    expect(new Set(CATALOG.map((d) => d.id)).size).toBe(CATALOG.length);
  });
  it('starts the player with a few cheap things, enough for one round', () => {
    const own = CATALOG.filter((d) => d.starter), throws = own.reduce((n, d) => n + d.starter!, 0);
    expect(own.length).toBe(5);
    expect(throws).toBe(8);
  });
});
