import { test } from "node:test";
import assert from "node:assert/strict";
import { loginDestination } from "./login-navigation";

test("login returns only to the assessment page operations or the dedicated company transfer page", () => {
  assert.equal(loginDestination("/assess"), "/assess");
  assert.equal(loginDestination("/company-transfers"), "/company-transfers");
  for (const value of [undefined, "", "/operations", "//example.invalid", "https://example.invalid", "/accounts", "/company-transfers?redirect=//example.invalid", ["/assess"]]) {
    assert.equal(loginDestination(value), "/operations");
  }
});
