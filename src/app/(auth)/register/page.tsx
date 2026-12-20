import Link from 'next/link';
import { AuthShell, Field } from '@/components/auth-form';
import { signUp } from '@/app/actions';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-validation';

export default async function Register({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error === 'email' ? 'Enter a valid email address.'
    : error === 'password' ? `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.`
    : error === 'rate-limit' ? 'Too many email requests. Please try again later.'
    : 'Registration could not be completed. Please try again later.';
  return <AuthShell title="Create your account" description="Start with a verified work email.">
    {error && <p role="alert" className="text-red-700 mb-4">{message}</p>}
    <form action={signUp}>
      <Field name="email" label="Work email" type="email" autoComplete="email"/>
      <Field name="password" label={`Password (at least ${MIN_PASSWORD_LENGTH} characters)`} type="password" minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password"/>
      <button className="btn w-full">Create account</button>
    </form>
    <p className="text-sm mt-5">Already registered? <Link href="/login" className="text-teal-700">Sign in</Link></p>
  </AuthShell>;
}
