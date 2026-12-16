import { test } from "node:test";
import assert from "node:assert/strict";
import { OpsError } from "../ops-contract";
import { loginIdentifierField,readLoginIdentifier } from "./login-identifier";

test("main LMS page sends a username without @ to LMS and accepts a verified-email-shaped identifier for server validation",()=>{
  assert.equal(loginIdentifierField(true,false).name,"username");
  assert.equal(loginIdentifierField(true,false).inputMode,"text");
  assert.equal(readLoginIdentifier(new URLSearchParams({username:" sample.user "}),true),"sample.user");
  assert.equal(readLoginIdentifier(new URLSearchParams({username:"sample@example.invalid"}),true),"sample@example.invalid");
});
test("old local email form keeps its name and a no-@ input returns a clear server message, with no fallback",()=>{
  assert.equal(loginIdentifierField(false,false).name,"email");
  assert.equal(readLoginIdentifier(new URLSearchParams({email:"sample@example.invalid"}),false),"sample@example.invalid");
  assert.throws(()=>readLoginIdentifier(new URLSearchParams({email:"sample.user"}),false), (e:unknown)=> e instanceof OpsError && e.status===400 && e.message.includes("ยังไม่เปิดใช้ Username ของ LMS"));
  assert.throws(()=>readLoginIdentifier(new URLSearchParams({username:"sample.user"}),false),OpsError);
});
test("rejects empty, over-length or repeated identifiers",()=>{
  for (const body of ["username=", "username=a&username=b", "username="+"x".repeat(255)]) {
    assert.throws(()=>readLoginIdentifier(new URLSearchParams(body),true),OpsError);
  }
});
