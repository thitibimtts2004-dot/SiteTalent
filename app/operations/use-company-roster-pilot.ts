"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserRosterStorage, fetchAuthorizedRoster, RosterDeviceError, rosterDeviceTrusted,
  setRosterDeviceTrusted, ROSTER_DEVICE_LOGOUT, ROSTER_DEVICE_INVALIDATED, ROSTER_DEVICE_PREFIX } from "@/lib/company-roster-device-cache";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";

export function useCompanyRosterPilot(account:string|undefined,projectId:string,revision:number){
  const enabled=!!account&&!!projectId&&projectId!=="*";
  const [trusted,setTrusted]=useState(false);
  const [paused,setPaused]=useState(false);
  const [stopped,setStopped]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [view,setView]=useState<{key:string;rows:LmsCompanyWorker[]|null;error:string}|null>(null);
  const abort=useRef<AbortController|null>(null);
  const runKey=JSON.stringify([account,projectId,revision,attempt]);
  useEffect(()=>{
    if(!enabled || !account)return;
    setTrusted(rosterDeviceTrusted(browserRosterStorage(),account));
    let timer:number|undefined;
    const close=()=>{
      abort.current?.abort();
      setView(null);
    };
    const logout=()=>{
      close();
      setTrusted(false);
      setStopped(true);
    };
    const wake=()=>{
      close();
      window.clearTimeout(timer);
      if(document.visibilityState!=="visible"){setPaused(true);return;}
      // Focus + visibilitychange may be delivered together, so coalesce the
      // request without displaying the previously authorized view meanwhile.
      setPaused(true);
      timer=window.setTimeout(()=>{
        setTrusted(rosterDeviceTrusted(browserRosterStorage(),account));
        setAttempt(n=>n+1);
        setPaused(false);
      },100);
    };
    const onStorage=(event:StorageEvent)=>{
      if(event.key===ROSTER_DEVICE_LOGOUT){logout();return;}
      if(event.key===null || ((event.key?.startsWith(ROSTER_DEVICE_PREFIX) ?? false)&&event.newValue===null))wake();
    };
    const pagehide=()=>{close();window.clearTimeout(timer);setPaused(true);};
    const pageshow=(event:PageTransitionEvent)=>{if(event.persisted)wake();};
    document.addEventListener("visibilitychange",wake);
    window.addEventListener("focus",wake);
    window.addEventListener("online",wake);
    window.addEventListener("offline",wake);
    window.addEventListener("pagehide",pagehide);
    window.addEventListener("pageshow",pageshow);
    window.addEventListener(ROSTER_DEVICE_INVALIDATED,wake);
    window.addEventListener(ROSTER_DEVICE_LOGOUT,logout);
    window.addEventListener("storage",onStorage);
    return ()=>{
      abort.current?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",wake);
      window.removeEventListener("focus",wake);
      window.removeEventListener("online",wake);
      window.removeEventListener("offline",wake);
      window.removeEventListener("pagehide",pagehide);
      window.removeEventListener("pageshow",pageshow);
      window.removeEventListener(ROSTER_DEVICE_INVALIDATED,wake);
      window.removeEventListener(ROSTER_DEVICE_LOGOUT,logout);
      window.removeEventListener("storage",onStorage);
    };
  },[account,enabled]);
  useEffect(()=>{
    if(!account||!enabled||paused||stopped||document.visibilityState!=="visible")return;
    const controller=new AbortController();
    abort.current=controller;
    const {signal}=controller;
    void fetchAuthorizedRoster({account,projectId},{
      storage:browserRosterStorage(),
      signal,
      read:async(cursor,s)=>{
        const res=await fetch("/api/company-roster/sync",{
          method:"POST",cache:"no-store",credentials:"same-origin",redirect:"error",signal:s,
          headers:{"Content-Type":"application/json"},body:JSON.stringify({projectId,cursor}),
        });
        const data=await res.json().catch(()=>null);
        if(!res.ok)throw new RosterDeviceError(res.status,typeof data?.error==="string"?data.error:"อ่านทะเบียนแรงงานบริษัทจาก LMS ไม่ได้");
        return data;
      },
    }).then(rows=>{
      if(!signal.aborted)setView({key:runKey,rows,error:""});
    }).catch(e=>{
      if(!signal.aborted){
        if(e instanceof RosterDeviceError&&e.status===401)setTrusted(false);
        setView({key:runKey,rows:null,error:e instanceof Error?e.message:"อ่านทะเบียนแรงงานบริษัทจาก LMS ไม่ได้"});
      }
    });
    return ()=>controller.abort();
  },[account,enabled,paused,projectId,runKey,stopped]);
  const active=!paused&&!stopped&&view?.key===runKey?view:null;
  const setPortraits=useCallback((patch:(rows:LmsCompanyWorker[])=>LmsCompanyWorker[])=>{
    setView(current=>{
      if(!current||current.key!==runKey||!current.rows)return current;
      const rows=patch(current.rows);
      return rows===current.rows?current:{...current,rows};
    });
  },[runKey]);
  return {
    enabled,trusted,rows:active?.rows??null,error:stopped?"กรุณาเข้าสู่ระบบใหม่":active?.error??"",
    setTrusted:(value:boolean)=>{
      if(!account||stopped||!active?.rows)return;
      abort.current?.abort();
      setView(null);
      setTrusted(setRosterDeviceTrusted(browserRosterStorage(),account,value));
      setAttempt(n=>n+1);
    },
    trustControl:!!active?.rows,
    setPortraits,
  };
}
