import { describe, expect, it } from "vitest";
import { readServerOrigin } from "../lib/server-config";

describe("readServerOrigin", () => {
  it("accepts HTTPS origins and local HTTP origins without trailing slash", () => {
    expect(
      readServerOrigin({ NOVO_ORIGIN: "https://novo.up.railway.app" }).origin,
    ).toBe("https://novo.up.railway.app");
    expect(
      readServerOrigin({ NOVO_ORIGIN: "http://127.0.0.1:3000" }).origin,
    ).toBe("http://127.0.0.1:3000");
    expect(
      readServerOrigin({ NOVO_ORIGIN: "http://localhost:3000" }).origin,
    ).toBe("http://localhost:3000");
  });

  it("rejects missing, trailing-slash, and non-local HTTP origins", () => {
    expect(() => readServerOrigin({})).toThrow("Missing configuration");
    expect(() =>
      readServerOrigin({ NOVO_ORIGIN: "https://novo.up.railway.app/" }),
    ).toThrow("Invalid origin");
    expect(() =>
      readServerOrigin({ NOVO_ORIGIN: "http://novo.up.railway.app" }),
    ).toThrow("Invalid origin");
  });
});
