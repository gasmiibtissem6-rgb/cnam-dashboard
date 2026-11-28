import { describe, it, expect } from 'vitest';

describe('DevSecOps - Test de blocage Jenkins', () => {
  it('doit échouer volontairement', () => {
    expect(1).toBe(2);
  });
});
