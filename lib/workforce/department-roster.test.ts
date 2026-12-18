import assert from "node:assert/strict";
import { test } from "node:test";
import { listDepartmentRoster } from "./service";

test("only the proven project is queried; no worker identifiers, photos, or audit data escape",async()=>{
  const calls:unknown[]=[];
  const reader={
    async get<T>(bucket:string,id:string){calls.push([bucket,id]);return {id,active:true,name:"Sample"} as T;},
    async list<T>(bucket:string,filters?:Record<string,unknown>,limit?:number){
      calls.push([bucket,filters,limit]);
      return Array.from({length:201},()=>({name:"Test worker",position:"Tech",contractor:"Demo",code:"PRIVATE",portrait:"PRIVATE",skills:{test:2}})) as T[];
    },
  };
  await assert.rejects(()=>listDepartmentRoster([{id:"peer"}],"outside","CONTRACTOR",reader),{status:403});
  assert.deepEqual(calls,[]);
  const result=await listDepartmentRoster([{id:"peer"}],"peer","CONTRACTOR",reader);
  assert.deepEqual(calls,[["projects","peer"],["contractorWorkforce",{projectId:"peer",status:"ACTIVE"},201]]);
  assert.equal(result.people.length,200);
  assert.equal(result.truncated,true);
  assert.deepEqual(result.people[0],{name:"Test worker",position:"Tech",contractor:"Demo"});
});
