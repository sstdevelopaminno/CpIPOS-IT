import { createHmac,timingSafeEqual } from "node:crypto";
export const SCHEDULER_SIGNING_CONTEXT="cpi-host-monitor-v1";
export function verifySchedulerSignature(secret:string|undefined,stamp:string|null,signature:string|null,now:number):number|null{
 if(!secret||!/^[a-f0-9]{64}$/.test(secret)||!stamp||!/^[0-9]{13}$/.test(stamp)||!signature||!/^[a-f0-9]{64}$/.test(signature))return null;
 const t=Number(stamp);
 if(!Number.isSafeInteger(t)||!Number.isFinite(now)||t%60000!==0||t>now+5000||now-t>90000)return null;
 const expected=createHmac("sha256",secret).update(SCHEDULER_SIGNING_CONTEXT+":"+stamp).digest();
 return timingSafeEqual(expected,Buffer.from(signature,"hex"))?t:null;
}
