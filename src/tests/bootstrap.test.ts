import { describe, it, expect } from 'vitest';

// Sanity check that the test runner + tsconfig path alias setup wires up.
// Replaced by real domain/unit/property tests in subsequent tasks.
describe('bootstrap', () => {
  it('environment is jsdom and 1 + 1 = 2', () => {
    expect(typeof window).toBe('object');
    expect(1 + 1).toBe(2);
  });
});
