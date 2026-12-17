import { AuthShell, Field } from '@/components/auth-form'; import { updatePassword } from '@/app/actions';
export default function Reset() { return <AuthShell title="Choose a new password" description="Use at least 12 characters."><form action={updatePassword}><Field name="password" label="New password" type="password"/><button className="btn w-full">Update password</button></form></AuthShell>; }
