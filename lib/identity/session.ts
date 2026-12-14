import { cookies } from "next/headers";
import { getSessionFromToken } from "./service";
export const SESSION_COOKIE = "sitetalent_session";
export async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? getSessionFromToken(token) : null;
}
export async function currentActor() {
  return (await currentSession())?.actor ?? null;
}
