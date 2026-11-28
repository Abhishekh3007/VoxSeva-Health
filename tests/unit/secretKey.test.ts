import { describe, expect, it } from "vitest";
import { isSecretKey } from "../../src/shared/secretKey";

const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;

describe("isSecretKey", () => {
  it("flags Supabase secret keys", () => {
    expect(isSecretKey("sb_secret_abc")).toBe(true);
    expect(isSecretKey(jwt("service_role"))).toBe(true);
  });

  it("allows public keys and an empty value", () => {
    expect(isSecretKey("")).toBe(false);
    expect(isSecretKey("sb_publishable_abc")).toBe(false);
    expect(isSecretKey(jwt("anon"))).toBe(false);
  });
});
