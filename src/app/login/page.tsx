import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { LoginSplitForm } from '@/components/auth/login-split-form';
import { createClient } from '@/lib/supabase/server';

export default async function LoginPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect('/dashboard');
  }

  return (
    <Suspense>
      <LoginSplitForm />
    </Suspense>
  );
}
