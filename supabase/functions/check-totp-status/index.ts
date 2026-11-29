import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Non autorisé" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const token = authHeader.replace("Bearer ", "");
    // Validate the token with Supabase Auth (works with legacy and new JWT signing keys)
    const authAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const { data: authData, error: claimsError } = await authAdmin.auth.getUser(token);
    const claimsData = authData?.user
      ? { claims: { sub: authData.user.id, email: authData.user.email } }
      : null;

    if (claimsError || !claimsData?.claims) {
      return new Response(
        JSON.stringify({ error: "Token invalide" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const userId = claimsData.claims.sub;

    // Use service role for database operations
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // 2FA is now required for ALL roles - no role check needed

    // Get security settings
    const { data: settings } = await supabaseAdmin
      .from("user_security_settings")
      .select("mfa_status, mfa_secret, last_login_at")
      .eq("user_id", userId)
      .single();

    const isEnrolled = settings?.mfa_secret && settings?.mfa_status === "enabled";
    const isPending = settings?.mfa_secret && settings?.mfa_status === "pending";

    // Always require verification on every login for all users

    return new Response(
      JSON.stringify({
        requires_2fa: true,
        enrolled: isEnrolled,
        pending: isPending,
        needs_verification: true,
        mfa_status: settings?.mfa_status || "disabled"
      }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );


} catch (error: unknown) {
  console.error("Error in check-totp-status:", error);

  const errorMessage =
    error instanceof Error
      ? error.message
      : "Une erreur interne s'est produite";

  return new Response(
    JSON.stringify({ error: errorMessage }),
    {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders,
      },
    }
  );
}

});
