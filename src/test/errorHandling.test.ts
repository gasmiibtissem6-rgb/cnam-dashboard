import { describe, it, expect } from "vitest";
import {
  normalizeAuthError,
  normalizeUploadError,
  normalizeError,
  normalizeUserCreationError,
} from "../lib/errorHandling";

const GENERIC_LOGIN_ERROR = "Email ou mot de passe incorrect.";

describe("normalizeAuthError (anti account-enumeration)", () => {
  it("maps invalid credentials to the generic login message", () => {
    expect(normalizeAuthError("Invalid login credentials")).toBe(GENERIC_LOGIN_ERROR);
  });

  it("returns the same message whether the user exists or not", () => {
    const unknownUser = normalizeAuthError(new Error("User not found"));
    const wrongPassword = normalizeAuthError({ message: "Invalid password" });
    const unconfirmed = normalizeAuthError("Email not confirmed");

    expect(unknownUser).toBe(GENERIC_LOGIN_ERROR);
    expect(wrongPassword).toBe(GENERIC_LOGIN_ERROR);
    expect(unconfirmed).toBe(GENERIC_LOGIN_ERROR);
  });

  it("matches patterns case-insensitively", () => {
    expect(normalizeAuthError("INVALID_CREDENTIALS")).toBe(GENERIC_LOGIN_ERROR);
  });

  it("never leaks raw internal error text (error case)", () => {
    const raw = "database exploded at 10.0.0.5 table=users";
    const result = normalizeAuthError(raw);

    expect(result).toBe(GENERIC_LOGIN_ERROR);
    expect(result).not.toContain("database");
    expect(result).not.toContain("10.0.0.5");
  });

  it("does not reveal that an email is already registered (error case)", () => {
    const result = normalizeAuthError("User already registered");

    expect(result).toMatch(/^Une erreur s'est produite/);
    expect(result).not.toMatch(/already|registered/i);
  });

  it("returns a rate-limit message on too many requests", () => {
    expect(normalizeAuthError("Too many requests")).toMatch(/^Trop de tentatives/);
  });
});

describe("normalizeUploadError", () => {
  it("maps a known storage error to its friendly message", () => {
    expect(normalizeUploadError("storage/file-too-large")).toBe(
      "Le fichier est trop volumineux."
    );
  });

  it("maps row-level security violations to a permissions message", () => {
    const result = normalizeUploadError(
      new Error('new row violates row-level security policy for table "documents"')
    );

    expect(result).toMatch(/permissions/);
    expect(result).not.toContain("documents");
  });

  it("falls back to a generic upload message for unknown errors (error case)", () => {
    const result = normalizeUploadError("S3 bucket xyz returned 500");

    expect(result).toMatch(/^Erreur lors du/);
    expect(result).not.toContain("S3");
  });
});

describe("normalizeError", () => {
  it("maps network and timeout errors", () => {
    expect(normalizeError("Network Error")).toMatch(/^Erreur de connexion/);
    expect(normalizeError("request timeout")).toMatch(/^La requ/);
  });

  it("maps JWT problems to session messages", () => {
    expect(normalizeError("JWT expired")).toMatch(/session a expir/);
    expect(normalizeError("invalid JWT")).toMatch(/^Session invalide/);
  });

  it("returns a generic message for unknown errors (error case)", () => {
    const result = normalizeError("stack trace: at Object.<anonymous> line 42");

    expect(result).toMatch(/^Une erreur s'est produite/);
    expect(result).not.toContain("stack trace");
  });
});

describe("normalizeUserCreationError", () => {
  it("detects duplicate users", () => {
    expect(normalizeUserCreationError("duplicate key value violates unique constraint")).toMatch(
      /^Un utilisateur avec cet email existe/
    );
    expect(normalizeUserCreationError("User already exists")).toMatch(
      /^Un utilisateur avec cet email existe/
    );
  });

  it("detects password policy errors", () => {
    expect(normalizeUserCreationError("Password should be at least 12 characters")).toMatch(
      /^Le mot de passe ne respecte pas/
    );
  });

  it("detects invalid email errors", () => {
    expect(normalizeUserCreationError("Unable to validate email address: invalid format")).toMatch(
      /adresse email/
    );
  });

  it("falls back to a generic creation error (error case)", () => {
    expect(normalizeUserCreationError("something unexpected happened")).toMatch(
      /^Impossible de cr/
    );
  });
});
