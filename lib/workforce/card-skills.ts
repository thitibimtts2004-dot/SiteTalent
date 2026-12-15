import { SKILLS } from "../skills";
import type { Skills } from "./types";

export function workerCardSkills(scores: Skills) {
  // Ties retain the catalog order. Never count zero, pending or unknown IDs.
  return SKILLS.flatMap(skill => {
    const score=scores[skill.id];
    return score===1||score===2?[{...skill,score}]:[];
  }).sort((a,b)=>b.score-a.score||a.order-b.order);
}
