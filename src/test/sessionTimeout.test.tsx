import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

type AuthCallback = (event: string, session: unknown) => void;

const mocks = vi.hoisted(() => ({
  signOut: vi.fn(),
  unsubscribe: vi.fn(),
  toast: vi.fn(),
  authCallback: null as null | ((event: string, session: unknown) => void),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signOut: mocks.signOut,
      onAuthStateChange: (cb: AuthCallback) => {
        mocks.authCallback = cb;
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
      },
    },
  },
}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

import { useSessionTimeout } from "../hooks/useSessionTimeout";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

describe("CNAM - Expiration de session (sécurité)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    mocks.signOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("déconnecte l'utilisateur après 15 minutes d'inactivité", async () => {
    renderHook(() => useSessionTimeout());
    mocks.authCallback?.("SIGNED_IN", { user: { id: "u-1" } });

    await vi.advanceTimersByTimeAsync(15 * MIN);

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("15 minutes") }),
    );
    expect(localStorage.getItem("cnam_session_start")).toBeNull();
  });

  it("repousse la déconnexion tant que l'utilisateur est actif", async () => {
    renderHook(() => useSessionTimeout());
    mocks.authCallback?.("SIGNED_IN", { user: { id: "u-1" } });

    await vi.advanceTimersByTimeAsync(10 * MIN);
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(10 * MIN);

    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("déconnecte immédiatement une session de plus de 3 heures (cas d'erreur)", async () => {
    localStorage.setItem("cnam_session_start", String(Date.now() - 4 * HOUR));
    localStorage.setItem("cnam_last_activity", String(Date.now()));

    renderHook(() => useSessionTimeout());
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("3 heures") }),
    );
  });

  it("déconnecte au rechargement si la dernière activité date de plus de 15 minutes", async () => {
    localStorage.setItem("cnam_session_start", String(Date.now() - HOUR));
    localStorage.setItem("cnam_last_activity", String(Date.now() - 20 * MIN));

    renderHook(() => useSessionTimeout());
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it("reprend une session valide au rechargement sans déconnecter", async () => {
    localStorage.setItem("cnam_session_start", String(Date.now() - HOUR));
    localStorage.setItem("cnam_last_activity", String(Date.now() - 5 * MIN));

    renderHook(() => useSessionTimeout());
    await vi.advanceTimersByTimeAsync(MIN);

    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("nettoie les minuteurs à la déconnexion explicite et au démontage", async () => {
    const { unmount } = renderHook(() => useSessionTimeout());
    mocks.authCallback?.("SIGNED_IN", { user: { id: "u-1" } });
    mocks.authCallback?.("SIGNED_OUT", null);

    await vi.advanceTimersByTimeAsync(4 * HOUR);
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(localStorage.getItem("cnam_session_start")).toBeNull();

    unmount();
    expect(mocks.unsubscribe).toHaveBeenCalled();
  });
});
