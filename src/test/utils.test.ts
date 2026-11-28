import { describe, expect, it } from "vitest";
import { cn } from "../lib/utils";

describe("CNAM - cn (fusion des classes CSS)", () => {
  it("fusionne les classes et ignore les valeurs falsy", () => {
    const isHidden = false;
fix/ci-lint-and-mac-setup
    expect(cn("p-2", isHidden && "hidden", undefined, null, "text-sm")).toBe("p-2 text-sm");

    expect(cn("p-2", isHidden ? "hidden" : undefined, undefined, "text-sm")).toBe("p-2 text-sm");
 main
  });

  it("résout les conflits Tailwind en gardant la dernière classe", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });
});
