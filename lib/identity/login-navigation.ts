/** Never redirect to user-supplied URLs. Only these literal in-app paths are allowed. */
export function loginDestination(next: unknown): "/assess" | "/operations" {
  return next === "/assess" ? "/assess" : "/operations";
}
