import { createClient } from '@supabase/supabase-js'
import { projectId, publicAnonKey } from '../utils/supabase/info'

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ?? `https://${projectId}.supabase.co`
export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? publicAnonKey

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
