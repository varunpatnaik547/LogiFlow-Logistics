import { AuthShell, Field } from '@/components/auth-form';
import { updatePassword } from '@/app/actions';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-validation';

export default async function Reset({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <AuthShell title="Choose a new password" description={`Use at least ${MIN_PASSWORD_LENGTH} characters.`}>
    {error && <p role="alert" className="text-red-700 mb-4">{error === 'password' ? `Use a password with at least ${MIN_PASSWORD_LENGTH} characters.` : 'Password could not be updated. Please request a new reset link.'}</p>}
    <form action={updatePassword}>
      <Field name="password" label="New password" type="password" minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password"/>
      <button className="btn w-full">Update password</button>
    </form>
  </AuthShell>;
}
