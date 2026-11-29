/// <reference types="vite/client" />

interface Window {
  __ENV__?: {
    SUPABASE_URL?: string;
    SUPABASE_PUBLISHABLE_KEY?: string;
    ENABLE_2FA?: string;
  };
}
