import { createClient } from '@supabase/supabase-js'

/** Verify `Authorization: Bearer <token>` against Supabase Auth. Used by API routes. */
export const getUserFromRequest = async (req: Request): Promise<{ id: string; email: string } | null> => {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return null
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return null
  return { id: data.user.id, email: data.user.email ?? '' }
}
