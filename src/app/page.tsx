import { redirect } from 'next/navigation';
import { SignupSplitForm } from '@/components/auth/signup-split-form';
import { createClient } from '@/lib/supabase/server';

export default async function RootPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect('/dashboard');
  }

  return <SignupSplitForm />;
}
