import type { BattleAction, BattleRoll, ItemType } from "../shared/world.ts";

export type BattleOutcome = {
  damage: [number, number];
  steal: [number, number];
  penalty: [number, number];
  flee: boolean;
  roll: BattleRoll | null;
  log: string;
};

export function resolveBattleRound(
  actions: [BattleAction | null, BattleAction | null],
  penalties: [number, number],
  names: [string, string],
  random: () => number,
  items: [ItemType | null, ItemType | null] = [null, null],
): BattleOutcome {
  const outcome: BattleOutcome = { damage: [0, 0], steal: [0, 0], penalty: [0, 0], flee: false, roll: null, log: "" };
  const [first, second] = actions;
  const other = (index: 0 | 1): 0 | 1 => index === 0 ? 1 : 0;
  const clampChance = (value: number) => Math.min(1, Math.max(0, Math.round(value * 100) / 100));
  const adjusted = (base: number, index: 0 | 1) => base - penalties[index] + penalties[other(index)];
  const chance = (base: number, index: 0 | 1) => clampChance(adjusted(base, index));
  const attackBonus = (index: 0 | 1) =>
    (items[index] === "sword" ? 0.1 : 0) - (items[other(index)] === "shield" ? 0.1 : 0);
  const attackChance = (base: number, index: 0 | 1) =>
    clampChance(adjusted(base, index) + attackBonus(index));
  const roll = (segments: BattleRoll["segments"]) => {
    const value = random();
    let cumulative = 0;
    let landedIndex = segments.length - 1;
    for (const [index, segment] of segments.entries()) {
      cumulative += segment.probability;
      if (value < cumulative) {
        landedIndex = index;
        break;
      }
    }
    outcome.roll = { value, segments, landedIndex };
    return landedIndex;
  };
  const indexOf = (action: BattleAction): 0 | 1 => first === action ? 0 : 1;
  const attack = (attacker: 0 | 1, probability: number, automatic = false) => {
    const target = other(attacker);
    const hitChance = automatic ? clampChance(probability + attackBonus(attacker)) : attackChance(probability, attacker);
    const hit = roll([
      { label: `${names[attacker]} hits`, probability: hitChance },
      { label: `${names[attacker]} misses`, probability: 1 - hitChance },
    ]) === 0;
    if (hit) outcome.damage[target] = 1;
    outcome.log = hit ? `${names[attacker]} hit ${names[target]}!` : `${names[attacker]}'s attack missed.`;
    return hit;
  };
  const steal = (thief: 0 | 1, probability: number) => {
    const stealChance = chance(probability, thief);
    const success = roll([
      { label: `${names[thief]} steals`, probability: stealChance },
      { label: `${names[thief]} fails to steal`, probability: 1 - stealChance },
    ]) === 0;
    if (success) outcome.steal[thief] = 3;
    outcome.log = success ? `${names[thief]} stole from ${names[other(thief)]}!` : `${names[thief]}'s steal failed.`;
    return success;
  };

  if (!first || !second) {
    if (!first && !second) {
      outcome.log = "Both players ran out of time.";
      return outcome;
    }
    const active: 0 | 1 = first ? 0 : 1;
    const action = actions[active];
    if (action === "attack" && attackBonus(active) < 0) {
      attack(active, 1, true);
      outcome.log = `${names[other(active)]} ran out of time. ${outcome.log}`;
      return outcome;
    }
    if (action === "attack") outcome.damage[other(active)] = 1;
    if (action === "steal") outcome.steal[active] = 3;
    if (action === "flee") outcome.flee = true;
    outcome.log = `${names[other(active)]} ran out of time. ${names[active]} ${action === "attack" ? "hit automatically" : action === "steal" ? "stole automatically" : action === "flee" ? "fled" : "defended"}.`;
    return outcome;
  }
  if (first === "attack" && second === "attack") {
    const firstChance = clampChance(adjusted(0.5, 0) + attackBonus(0) - attackBonus(1));
    const landed = roll([
      { label: `${names[0]} hits`, probability: firstChance },
      { label: `${names[1]} hits`, probability: 1 - firstChance },
    ]);
    if (landed === 0) {
      outcome.damage[1] = 1;
      outcome.log = `${names[0]} won the exchange!`;
    } else {
      outcome.damage[0] = 1;
      outcome.log = `${names[1]} won the exchange!`;
    }
  } else if (actions.includes("attack") && actions.includes("defend")) {
    const attacker = indexOf("attack");
    if (!attack(attacker, 0.25)) {
      outcome.penalty[attacker] = 0.25;
      outcome.log += ` ${names[attacker]}'s chance is reduced by 25 percentage points next turn, benefiting ${names[other(attacker)]}.`;
    }
  } else if (actions.includes("attack") && actions.includes("steal")) {
    const attacker = indexOf("attack");
    const thief = other(attacker);
    outcome.steal[thief] = 3;
    attack(attacker, 0.75);
    outcome.log += ` ${names[thief]} stole from ${names[attacker]}.`;
  } else if (actions.includes("attack") && actions.includes("flee")) {
    attack(indexOf("attack"), 0.4);
    outcome.flee = true;
    outcome.log += " The fleeing player escaped.";
  } else if (actions.includes("defend") && actions.includes("steal")) {
    const thief = indexOf("steal");
    if (!steal(thief, 0.25)) {
      outcome.penalty[thief] = 0.25;
      outcome.log += ` ${names[thief]}'s chance is reduced by 25 percentage points next turn, benefiting ${names[other(thief)]}.`;
    }
  } else if (actions.includes("steal") && actions.includes("flee")) {
    steal(indexOf("steal"), 0.4);
    outcome.flee = true;
    outcome.log += " The fleeing player escaped.";
  } else if (actions.includes("flee")) {
    outcome.flee = true;
    outcome.log = first === "flee" && second === "flee" ? "Both players fled." : `${names[indexOf("flee")]} fled safely.`;
  } else if (first === "steal" && second === "steal") {
    outcome.log = "Both players stole, so the exchange evened out.";
  } else {
    outcome.log = "Both players defended.";
  }
  return outcome;
}
