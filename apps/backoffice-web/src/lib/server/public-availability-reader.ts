import "server-only";
import {probeDatabaseAvailability} from "../availability-probe";
import {buildPublicDatabaseHealth} from "../public-health-bridge";
/** Disabled by default; no route, timer, persistence or automatic invocation. */
export async function readCurrentPublicDatabaseHealth(){
 if(process.env.CPI_PUBLIC_AVAILABILITY_ENABLED!=="true")return buildPublicDatabaseHealth([]);
 const evidence=await probeDatabaseAvailability({
  primary:{publishableKey:process.env.CPI_AVAILABILITY_PRIMARY_PUBLISHABLE_KEY??"",token:process.env.CPI_AVAILABILITY_PRIMARY_PROBE_TOKEN??""},
  communications:{publishableKey:process.env.CPI_AVAILABILITY_COMMUNICATIONS_PUBLISHABLE_KEY??"",token:process.env.CPI_AVAILABILITY_COMMUNICATIONS_PROBE_TOKEN??""}
 });
 return buildPublicDatabaseHealth(evidence);
}
