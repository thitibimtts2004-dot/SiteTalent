import { cookies } from "next/headers";
import { actorFromToken } from "./service";
export const SESSION_COOKIE = "sitetalent_session";
export async function currentActor() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? actorFromToken(token) : null;
}
