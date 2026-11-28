import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createSignedUrl: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ createSignedUrl: mocks.createSignedUrl }) },
  },
}));

import {
  downloadDocument,
  extractFilePathFromUrl,
  getSignedDocumentUrl,
  viewDocument,
} from "../lib/storageUtils";

const BASE = "https://proj.supabase.co/storage/v1/object";

describe("CNAM - extractFilePathFromUrl (documents privés)", () => {
  it("retourne null pour un chemin vide (cas d'erreur)", () => {
    expect(extractFilePathFromUrl("")).toBeNull();
  });

  it("laisse un chemin relatif inchangé", () => {
    expect(extractFilePathFromUrl("member-1/123.pdf")).toBe("member-1/123.pdf");
  });

  it("extrait le chemin d'une ancienne URL publique et retire la query string", () => {
    expect(extractFilePathFromUrl(`${BASE}/public/documents/member-1/scan%20A.pdf?t=1`)).toBe(
      "member-1/scan A.pdf",
    );
  });

  it("extrait le chemin d'une URL signée", () => {
    expect(extractFilePathFromUrl(`${BASE}/sign/documents/member-2/ordonnance.png?token=abc`)).toBe(
      "member-2/ordonnance.png",
    );
  });

  it("utilise le repli /documents/ pour un autre format d'URL", () => {
    expect(extractFilePathFromUrl("https://cdn.example.com/documents/a/b.pdf?x=1")).toBe("a/b.pdf");
  });

  it("retourne l'URL telle quelle si aucun format n'est reconnu", () => {
    expect(extractFilePathFromUrl("https://example.com/other/file.pdf")).toBe(
      "https://example.com/other/file.pdf",
    );
  });
});

describe("CNAM - URLs signées des documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("génère une URL signée valable 1 h par défaut", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://signed/url" }, error: null });

    await expect(getSignedDocumentUrl("member-1/a.pdf")).resolves.toBe("https://signed/url");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith("member-1/a.pdf", 3600);
  });

  it("retourne null si le stockage refuse la signature (cas d'erreur)", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: null, error: new Error("forbidden") });

    await expect(getSignedDocumentUrl("member-1/a.pdf")).resolves.toBeNull();
  });

  it("retourne null sans appeler le stockage pour un chemin vide", async () => {
    await expect(getSignedDocumentUrl("")).resolves.toBeNull();
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("ouvre le document dans un nouvel onglet", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://signed/view" }, error: null });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);

    await viewDocument("member-1/a.pdf");
    expect(open).toHaveBeenCalledWith("https://signed/view", "_blank");
  });

  it("refuse la visualisation si l'URL ne peut pas être signée (cas d'erreur)", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: null, error: new Error("denied") });

    await expect(viewDocument("member-1/a.pdf")).rejects.toThrow(/visualisation/);
  });

  it("déclenche le téléchargement avec le nom de fichier demandé", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://signed/dl" }, error: null });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await downloadDocument("member-1/a.pdf", "facture.pdf");
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("refuse le téléchargement si l'URL ne peut pas être signée (cas d'erreur)", async () => {
    mocks.createSignedUrl.mockResolvedValue({ data: null, error: new Error("denied") });

    await expect(downloadDocument("member-1/a.pdf", "f.pdf")).rejects.toThrow(/téléchargement/);
  });
});
