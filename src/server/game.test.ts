import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "./game.ts";
import { canOccupy } from "../shared/world.ts";

test("movement is server-controlled, bounded by walls, and expires", () => {
  const game = new Game();
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  game.setInput("a", { x: -1, z: 0 }, 0);
  for (let i = 0; i < 10; i++) game.update(0.1, 100);
  assert.ok(player.x >= 1.22);
  const stopped = player.x;
  game.setInput("a", { x: Infinity, z: 0 }, 200);
  game.update(0.1, 500);
  assert.equal(player.x, stopped);
});

test("nearby players take turns, cannot move during battle, and finish cleanly", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  game.interact("a");
  const battle = [...game.battles.values()][0]!;
  assert.equal(battle.turn, "a");
  game.attack("b");
  assert.equal(battle.firstHp, 3);
  game.setInput("a", { x: 1, z: 0 }, 0);
  game.update(0.1, 100);
  assert.equal(game.entities.get("a")!.x, 1.5);
  game.attack("a");
  game.attack("a");
  assert.equal(battle.secondHp, 2);
  game.attack("b");
  game.attack("a");
  game.attack("b");
  game.attack("a");
  assert.equal(game.battles.size, 0);
  assert.equal(game.entities.get("b")!.battleId, null);
  assert.match(game.takeNotices()[0]!.text, /wins/);
});

test("NPC fights back and a disconnected participant ends a battle", () => {
  const game = new Game();
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const npc = game.entities.get("npc")!;
  npc.x = 2.5;
  npc.z = 1.5;
  game.interact("a");
  const battle = [...game.battles.values()][0]!;
  game.attack("a");
  assert.equal(battle.firstHp, 2);
  assert.equal(battle.secondHp, 2);
  assert.equal(battle.turn, "a");
  game.removePlayer("a");
  assert.equal(game.battles.size, 0);
  assert.equal(npc.battleId, null);
  assert.equal(player.battleId, null);
});

test("interaction requires proximity and an unobstructed path", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  a.x = 2.5; a.z = 2.5;
  b.x = 4.1; b.z = 2.5;
  game.interact("a");
  assert.equal(game.battles.size, 0);
  a.x = 2.77;
  b.x = 4.23;
  assert.ok(canOccupy(a.x, a.z) && canOccupy(b.x, b.z));
  game.interact("a");
  assert.equal(game.battles.size, 0);
  assert.match(game.takeNotices()[0]!.text, /No one nearby/);
});
