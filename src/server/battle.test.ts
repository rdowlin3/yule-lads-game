import assert from "node:assert/strict";
import test from "node:test";
import { resolveBattleRound } from "./battle.ts";
import type { BattleAction } from "../shared/world.ts";

type Expected = {
  damage?: [number, number];
  steal?: [number, number];
  penalty?: [number, number];
  flee?: boolean;
  rolled?: boolean;
};

const cases: { actions: [BattleAction, BattleAction]; roll: number; expected: Expected }[] = [
  { actions: ["attack", "attack"], roll: 0.49, expected: { damage: [0, 1], rolled: true } },
  { actions: ["attack", "attack"], roll: 0.5, expected: { damage: [1, 0], rolled: true } },
  { actions: ["attack", "defend"], roll: 0.249, expected: { damage: [0, 1], rolled: true } },
  { actions: ["attack", "defend"], roll: 0.25, expected: { penalty: [0.25, 0], rolled: true } },
  { actions: ["attack", "steal"], roll: 0.749, expected: { damage: [0, 1], steal: [0, 3], rolled: true } },
  { actions: ["attack", "steal"], roll: 0.75, expected: { steal: [0, 3], rolled: true } },
  { actions: ["attack", "flee"], roll: 0.399, expected: { damage: [0, 1], flee: true, rolled: true } },
  { actions: ["attack", "flee"], roll: 0.4, expected: { flee: true, rolled: true } },
  { actions: ["defend", "defend"], roll: 0.5, expected: {} },
  { actions: ["defend", "steal"], roll: 0.249, expected: { steal: [0, 3], rolled: true } },
  { actions: ["defend", "steal"], roll: 0.25, expected: { penalty: [0, 0.25], rolled: true } },
  { actions: ["defend", "flee"], roll: 0.5, expected: { flee: true } },
  { actions: ["steal", "steal"], roll: 0.5, expected: {} },
  { actions: ["steal", "flee"], roll: 0.399, expected: { steal: [3, 0], flee: true, rolled: true } },
  { actions: ["steal", "flee"], roll: 0.4, expected: { flee: true, rolled: true } },
  { actions: ["flee", "flee"], roll: 0.5, expected: { flee: true } },
];

test("all action pairings honor probability boundaries and work in either player order", () => {
  for (const { actions, roll, expected } of cases) {
    for (const reversed of actions[0] === actions[1] ? [false] : [false, true]) {
      const order: [BattleAction, BattleAction] = reversed ? [actions[1], actions[0]] : actions;
      const result = resolveBattleRound(order, [0, 0], ["A", "B"], () => roll);
      const orient = (value: [number, number] | undefined): [number, number] =>
        value ? (reversed ? [value[1], value[0]] : value) : [0, 0];
      assert.deepEqual(result.damage, orient(expected.damage), `${order} at ${roll}: damage`);
      assert.deepEqual(result.steal, orient(expected.steal), `${order} at ${roll}: steal`);
      assert.deepEqual(result.penalty, orient(expected.penalty), `${order} at ${roll}: penalty`);
      assert.equal(result.flee, expected.flee ?? false, `${order} at ${roll}: flee`);
      assert.equal(result.roll !== null, expected.rolled ?? false, `${order} at ${roll}: rolled`);
      if (result.roll) {
        assert.equal(result.roll.value, roll);
        const before = result.roll.segments.slice(0, result.roll.landedIndex)
          .reduce((sum, segment) => sum + segment.probability, 0);
        assert.ok(roll >= before && roll < before + result.roll.segments[result.roll.landedIndex]!.probability);
      }
    }
  }
});

test("penalties transfer percentage points to the opponent's next roll", () => {
  const attack = resolveBattleRound(["attack", "steal"], [0.25, 0], ["A", "B"], () => 0.5);
  assert.deepEqual(attack.damage, [0, 0]);
  const steal = resolveBattleRound(["steal", "flee"], [0.25, 0], ["A", "B"], () => 0.15);
  assert.deepEqual(steal.steal, [0, 0]);
  const opposed = resolveBattleRound(["attack", "attack"], [0.25, 0], ["A", "B"], () => 0.8);
  assert.deepEqual(opposed.damage, [1, 0]);
  assert.deepEqual(opposed.roll, {
    value: 0.8,
    segments: [
      { label: "A hits", probability: 0.25 },
      { label: "B hits", probability: 0.75 },
    ],
    landedIndex: 1,
  });
  const reversed = resolveBattleRound(["attack", "attack"], [0, 0.25], ["A", "B"], () => 0.74);
  assert.deepEqual(reversed.damage, [0, 1]);
  assert.deepEqual(reversed.roll!.segments.map((segment) => segment.probability), [0.75, 0.25]);
  const canceled = resolveBattleRound(["attack", "attack"], [0.25, 0.25], ["A", "B"], () => 0.5);
  assert.deepEqual(canceled.roll!.segments.map((segment) => segment.probability), [0.5, 0.5]);
  const boostedSteal = resolveBattleRound(["steal", "defend"], [0, 0.25], ["A", "B"], () => 0.49);
  assert.deepEqual(boostedSteal.steal, [3, 0]);
  assert.equal(boostedSteal.roll!.segments[0]!.probability, 0.5);
  const capped = resolveBattleRound(["attack", "steal"], [0, 0.25], ["A", "B"], () => 0.999);
  assert.deepEqual(capped.damage, [0, 1]);
  assert.equal(capped.roll!.segments[0]!.probability, 1);
  const zero = resolveBattleRound(["attack", "defend"], [0.25, 0], ["A", "B"], () => 0);
  assert.deepEqual(zero.damage, [0, 0]);
  assert.equal(zero.roll!.segments[0]!.probability, 0);
  assert.equal(zero.roll!.landedIndex, 1);
});

test("timed-out players lose to the chosen action without a roll", () => {
  for (const action of ["attack", "defend", "steal", "flee"] as const) {
    const outcome = resolveBattleRound([null, action], [0, 0], ["A", "B"], () => 0.5);
    assert.deepEqual(outcome.damage, action === "attack" ? [1, 0] : [0, 0]);
    assert.deepEqual(outcome.steal, action === "steal" ? [0, 3] : [0, 0]);
    assert.equal(outcome.flee, action === "flee");
    assert.equal(outcome.roll, null);
  }
  const both = resolveBattleRound([null, null], [0, 0], ["A", "B"], () => 0.5);
  assert.deepEqual(both.damage, [0, 0]);
  assert.deepEqual(both.steal, [0, 0]);
  assert.equal(both.flee, false);
});

test("swords and shields adjust attack odds, not steal odds, including opposed attacks and timeouts", () => {
  const sword = resolveBattleRound(["attack", "defend"], [0, 0], ["A", "B"], () => 0.34, ["sword", null]);
  assert.equal(sword.roll!.segments[0]!.probability, 0.35);
  assert.deepEqual(sword.damage, [0, 1]);
  const shield = resolveBattleRound(["attack", "steal"], [0, 0], ["A", "B"], () => 0.65, [null, "shield"]);
  assert.equal(shield.roll!.segments[0]!.probability, 0.65);
  assert.deepEqual(shield.damage, [0, 0]);
  const combined = resolveBattleRound(["attack", "defend"], [0, 0], ["A", "B"], () => 0.25, ["sword", "shield"]);
  assert.equal(combined.roll!.segments[0]!.probability, 0.25);
  const opposed = resolveBattleRound(["attack", "attack"], [0, 0], ["A", "B"], () => 0.59, ["sword", null]);
  assert.equal(opposed.roll!.segments[0]!.probability, 0.6);
  const reversed = resolveBattleRound(["attack", "attack"], [0, 0], ["A", "B"], () => 0.4, [null, "sword"]);
  assert.equal(reversed.roll!.segments[0]!.probability, 0.4);
  const steal = resolveBattleRound(["steal", "defend"], [0, 0], ["A", "B"], () => 0.3, ["sword", "shield"]);
  assert.equal(steal.roll!.segments[0]!.probability, 0.25);
  const timeout = resolveBattleRound(["attack", null], [0.25, 0], ["A", "B"], () => 0.9, [null, "shield"]);
  assert.equal(timeout.roll!.segments[0]!.probability, 0.9);
  assert.deepEqual(timeout.damage, [0, 0]);
});
