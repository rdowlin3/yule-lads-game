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

test("items spawn in distinct open cells away from player and NPC spawns", () => {
  const game = new Game();
  const items = [...game.items.values()];
  assert.equal(items.length, 5);
  assert.equal(new Set(items.map((item) => `${item.x},${item.z}`)).size, items.length);
  for (const item of items) {
    assert.ok(canOccupy(item.x, item.z));
    assert.equal(item.carrierId, null);
    assert.ok(![[1.5, 1.5], [2.5, 1.5], [1.5, 2.5], [2.5, 2.5], [7.5, 7.5]]
      .some(([x, z]) => item.x === x && item.z === z));
  }
});

test("pickup is shared, limited to one per player, and dropped on disconnect", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  const [first, second] = [...game.items.values()];
  assert.ok(first && second);
  a.x = first.x;
  a.z = first.z;
  game.update(0, 0);
  assert.equal(game.snapshot().items.find((item) => item.id === first.id)!.carrierId, "a");

  a.x = second.x;
  a.z = second.z;
  game.update(0, 100);
  assert.equal(second.carrierId, null);
  b.x = second.x;
  b.z = second.z;
  game.update(0, 200);
  assert.equal(second.carrierId, "b");
  assert.equal(first.carrierId, "a");

  game.removePlayer("a");
  assert.equal(first.carrierId, null);
  assert.deepEqual({ x: first.x, z: first.z }, { x: a.x, z: a.z });
  game.removePlayer("b");
  game.addPlayer("c");
  const c = game.entities.get("c")!;
  c.x = first.x;
  c.z = first.z;
  game.update(0, 300);
  assert.equal(first.carrierId, "c");
  assert.equal(second.carrierId, null);
});

test("NPCs and players in battle do not collect items", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const [item] = [...game.items.values()];
  assert.ok(item);
  const npc = game.entities.get("npc")!;
  npc.x = item.x;
  npc.z = item.z;
  game.update(0, 0);
  assert.equal(item.carrierId, null);
  npc.x = 7.5;
  npc.z = 7.5;

  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  a.x = item.x; a.z = item.z;
  b.x = item.x; b.z = item.z;
  game.interact("a");
  game.update(0, 100);
  assert.equal(item.carrierId, null);
});
