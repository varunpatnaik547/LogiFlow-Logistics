import { z } from 'zod';

export const MIN_PASSWORD_LENGTH = 12;
export const authEmailSchema = z.email();
export const newPasswordSchema = z.string().min(MIN_PASSWORD_LENGTH);
