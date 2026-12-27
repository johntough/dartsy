import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkCode, codeExample, wrongKind } from "@/lib/creation-codes";
import { api, resetFakes } from "@/test/fakes";
import { TOURNAMENT_CODE } from "@/test/fake-match-engine";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

beforeEach(resetFakes);

describe("creation codes", () => {
  it("knows a code for the other kind by its letter", () => {
    expect(wrongKind(" l-7k4m", "tournament")).toBe("That's a league code. This needs a tournament code.");
    expect(wrongKind("T-7K4M", "league")).toBe("That's a tournament code. This needs a league code.");
    for (const code of ["", "T-7K4M", "7K4M"]) expect(wrongKind(code, "tournament")).toBeNull();
    expect(wrongKind("l-7K4M", "league")).toBeNull();
    expect([codeExample("tournament"), codeExample("league")]).toEqual(["T-XXXX-XXXX-XXXX", "L-XXXX-XXXX-XXXX"]);
  });

  it("asks the server whether a code can be used", async () => {
    await checkCode("tournament", TOURNAMENT_CODE);
    expect(api.requests.at(-1)).toMatchObject({ method: "POST", path: "/tournament-codes/check", body: { code: TOURNAMENT_CODE } });
    await expect(checkCode("tournament", "T-0")).rejects.toMatchObject({ status: 404, message: "Couldn't check the code: HTTP 404" });
  });
});
