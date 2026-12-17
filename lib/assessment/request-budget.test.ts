import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssessmentRequestBudget } from "./request-budget";

const request=(hint:string)=>new Request("https://example.test/assessment",{headers:{"x-forwarded-for":hint}});
test("search throttling leaves the same operator capacity to submit",()=>{
  const take=createAssessmentRequestBudget();
  const operator=request("office");
  for(let i=0;i<24;i++)assert.equal(take(operator,true),true);
  for(let i=0;i<150;i++)assert.equal(take(operator,true),false);
  for(let i=0;i<30;i++)assert.equal(take(operator),true);
  assert.equal(take(operator),false);
});
test("combined ceiling remains and bounded suggestions reserve submission capacity",()=>{
  let now=0;
  const take=createAssessmentRequestBudget(()=>now);
  for(let i=0;i<60;i++)assert.equal(take(request("lookup-"+i),true),true);
  assert.equal(take(request("more-search"),true),false);
  for(let i=0;i<60;i++)assert.equal(take(request("ordinary-"+i)),true);
  assert.equal(take(request("more-ordinary")),false);
  now=60_000;
  assert.equal(take(request("more-search"),true),true);
  assert.equal(take(request("more-ordinary")),true);
});
