import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
    functions: { invoke: mocks.invoke },
  },
}));

import { logSecurityEvent, sendSecurityAlert } from "../lib/securityEvents";

describe("CNAM - Journalisation des événements de sécurité", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u-1", email: "agent@cnam.tn" } } });
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.invoke.mockResolvedValue({ error: null });
  });

  it("enregistre un événement de faible gravité sans envoyer d'alerte email", async () => {
    await logSecurityEvent("login_success", "low", { method: "password" });

    expect(mocks.rpc).toHaveBeenCalledWith(
      "log_security_event",
      expect.objectContaining({
        p_user_id: "u-1",
        p_event_type: "login_success",
        p_severity: "low",
        p_details: { method: "password" },
      }),
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("envoie une alerte email pour un événement critique", async () => {
    await logSecurityEvent("suspicious_activity", "critical");

    expect(mocks.invoke).toHaveBeenCalledWith("send-security-alert", {
      body: expect.objectContaining({
        event_type: "suspicious_activity",
        severity: "critical",
        user_email: "agent@cnam.tn",
      }),
    });
  });

  it("journalise un événement anonyme quand aucun utilisateur n'est connecté", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });

    await logSecurityEvent("login_failure", "medium");
    expect(mocks.rpc).toHaveBeenCalledWith(
      "log_security_event",
      expect.objectContaining({ p_user_id: null, p_details: null }),
    );
  });

  it("n'interrompt pas l'application si la base refuse l'événement (cas d'erreur)", async () => {
    mocks.rpc.mockResolvedValue({ error: new Error("rls") });

    await expect(logSecurityEvent("access_denied", "high")).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
    expect(mocks.invoke).toHaveBeenCalled();
  });

  it("n'interrompt pas l'application si Supabase est injoignable (cas d'erreur)", async () => {
    mocks.getUser.mockRejectedValue(new Error("network down"));

    await expect(logSecurityEvent("logout", "low")).resolves.toBeUndefined();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("journalise l'échec d'envoi d'une alerte sans lever d'exception", async () => {
    mocks.invoke.mockResolvedValue({ error: new Error("smtp") });
    await expect(sendSecurityAlert("ip_blocked", "high")).resolves.toBeUndefined();

    mocks.invoke.mockRejectedValue(new Error("timeout"));
    await expect(sendSecurityAlert("ip_blocked", "high")).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
