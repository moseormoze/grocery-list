import { supabase } from './client'

export type MuseConnection = { created_at: string, last_used_at: string | null }

export async function getMuseConnection(): Promise<MuseConnection | null> {
  const { data, error } = await supabase.from('muse_connections').select('created_at, last_used_at').maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

export async function createMuseKey(): Promise<string> {
  const { data, error } = await supabase.rpc('create_muse_key')
  if (error || typeof data !== 'string') throw new Error(error?.message ?? 'Invalid key response')
  return data
}

export async function disconnectMuse(userId: string): Promise<void> {
  const { error } = await supabase.from('muse_connections').delete().eq('user_id', userId)
  if (error) throw new Error(error.message)
}
