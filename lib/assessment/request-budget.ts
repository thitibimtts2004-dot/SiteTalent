/** Per-process ceilings; address hints are not used to authorize access. */
export function createAssessmentRequestBudget(now:()=>number=Date.now) {
  const ordinary=new Map<string,number>(), search=new Map<string,number>();
  let windowStarted=now(), total=0, searchTotal=0;
  return (request:Request,isSearch=false):boolean=>{
    const time=now();
    if(time-windowStarted>=60_000){
      windowStarted=time;total=0;searchTotal=0;ordinary.clear();search.clear();
    }
    const hint=(request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()??"unknown").slice(0,64);
    const counters=isSearch?search:ordinary;
    const count=counters.get(hint)??0;
    // Retain the old combined ceiling and ordinary per-address ceiling.
    // Suggestions alone may use at most half the shared capacity.
    if(total>=120||count>=(isSearch?24:30)||(isSearch&&searchTotal>=60))return false;
    total++;if(isSearch)searchTotal++;
    counters.set(hint,count+1);
    return true;
  };
}
