// Cliente de Supabase. Las credenciales vienen de variables de entorno propias
// (proyecto Supabase autoalojado por el cliente, no el de Enter.pro).
// Configúralas en `.env` a partir de `.env.example`.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { monitoredSupabaseFetch } from '@/lib/monitor-session';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error(
    'Faltan VITE_SUPABASE_URL y/o VITE_SUPABASE_ANON_KEY. Configúralas en tu archivo .env (ver .env.example).',
  );
}

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  global: { fetch: monitoredSupabaseFetch },
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  },
});
