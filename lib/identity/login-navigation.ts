/** Never redirect to user-supplied URLs. Only these literal in-app paths are allowed. */
export function loginDestination(next: unknown): "/assess" | "/operations" | "/company-transfers" {
  return next === "/assess" || next === "/company-transfers" ? next : "/operations";
}
