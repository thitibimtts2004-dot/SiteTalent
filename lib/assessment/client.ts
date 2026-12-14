export async function assessmentRequest<T>(action: string, data?: FormData | object): Promise<T> {
  const res=await fetch("/api/assessment/"+action,{
    cache:"no-store",
    ...(data ? {method:"POST",...(data instanceof FormData
      ? {body:data} : {headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})} : {}),
  });
  const parsed=await res.json().catch(()=>null);
  if (!res.ok || !parsed) throw new Error(parsed?.error??"ดำเนินการไม่ได้ กรุณาลองใหม่");
  return parsed as T;
}
