import { test } from "node:test";
import assert from "node:assert/strict";
import { loginDestination } from "./login-navigation";

test("login returns only to the assessment page or operations", () => {
  assert.equal(loginDestination("/assess"), "/assess");
  for (const value of [undefined, "", "/operations", "//example.invalid", "https://example.invalid", "/accounts", ["/assess"]]) {
    assert.equal(loginDestination(value), "/operations");
  }
});
