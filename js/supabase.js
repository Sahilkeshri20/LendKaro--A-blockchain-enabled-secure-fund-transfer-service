const SUPABASE_URL = 'https://mvnufgcenlpevlyzlhqa.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XLM2xQwEfWoMrqtLYwVWCQ_ry4mW_YP';

window.supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);