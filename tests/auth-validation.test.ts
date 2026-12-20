import { describe, expect, it } from 'vitest';
import { authEmailSchema, MIN_PASSWORD_LENGTH, newPasswordSchema } from '../src/lib/auth-validation';

describe('authentication form validation', () => {
  it('rejects short or missing passwords without throwing', () => {
    expect(newPasswordSchema.safeParse('x'.repeat(MIN_PASSWORD_LENGTH - 1)).success).toBe(false);
    expect(newPasswordSchema.safeParse(null).success).toBe(false);
  });

  it('accepts a password of exactly 12 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    expect(newPasswordSchema.safeParse('aB9!xY7#qW2$').success).toBe(true);
  });

  it('rejects invalid or missing email addresses without throwing', () => {
    expect(authEmailSchema.safeParse('not-an-email').success).toBe(false);
    expect(authEmailSchema.safeParse(null).success).toBe(false);
    expect(authEmailSchema.safeParse('qa@example.com').success).toBe(true);
  });
});
