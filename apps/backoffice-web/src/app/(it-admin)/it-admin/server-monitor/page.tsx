import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth-context";
import { getCurrentLanguage } from "@/lib/i18n";
import { ServerMonitorConsole } from "@/components/it-admin/server-monitor-console";
export default async function ServerMonitorPage() {
  const auth = await getAuthContext({ requireBranchScope: false }).catch(() => null);
  if (auth?.platformRole !== "it_support") redirect("/it-admin");
  return <ServerMonitorConsole language={await getCurrentLanguage()} />;
}
