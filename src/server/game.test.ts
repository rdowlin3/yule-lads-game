import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "./game.ts";
import { canOccupy } from "../shared/world.ts";
import type { Item } from "../shared/world.ts";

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
  assert.match(game.takeNotices()[0]!.text, /Nothing nearby/);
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

test("candy canes spawn in distinct open cells without overlapping items or spawns", () => {
  const game = new Game();
  const canes = [...game.candyCanes.values()];
  const itemCells = new Set([...game.items.values()].map((item) => `${item.x},${item.z}`));
  assert.equal(canes.length, 12);
  assert.equal(new Set(canes.map((cane) => `${cane.x},${cane.z}`)).size, canes.length);
  for (const cane of canes) {
    assert.ok(canOccupy(cane.x, cane.z));
    assert.ok(!itemCells.has(`${cane.x},${cane.z}`));
    assert.ok(![[1.5, 1.5], [2.5, 1.5], [1.5, 2.5], [2.5, 2.5], [7.5, 7.5]]
      .some(([x, z]) => cane.x === x && cane.z === z));
  }
});

test("candy canes are collected once, independently of held items, and ties share the win", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  game.items.clear();
  game.items.set("item", { id: "item", x: 1.5, z: 1.5, carrierId: null });
  game.interact("a");
  game.candyCanes.clear();
  game.candyCanes.set("first", { id: "first", x: 1.5, z: 1.5 });
  game.candyCanes.set("second", { id: "second", x: 2.5, z: 1.5 });
  game.update(0, 0);

  const snapshot = game.snapshot();
  assert.equal(snapshot.candyCanes.length, 0);
  assert.equal(game.items.get("item")!.carrierId, "a");
  assert.equal(game.entities.get("a")!.candyCanes, 1);
  assert.equal(game.entities.get("b")!.candyCanes, 1);
  assert.deepEqual(new Set(snapshot.result!.winnerIds), new Set(["a", "b"]));
  assert.equal(snapshot.result!.standings.find((entry) => entry.id === "npc")!.candyCanes, 0);

  const x = game.entities.get("a")!.x;
  game.setInput("a", { x: 1, z: 0 }, 100);
  game.update(0.1, 100);
  game.interact("a");
  assert.equal(game.entities.get("a")!.x, x);
  assert.equal(game.entities.get("a")!.candyCanes, 1);
  assert.equal(game.battles.size, 0);
  assert.throws(() => game.addPlayer("c"), /ended/);
  game.removePlayer("a");
  assert.deepEqual(new Set(game.snapshot().result!.winnerIds), new Set(["a", "b"]));
});

test("overlapping characters cannot collect the same candy cane twice", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  b.x = a.x;
  b.z = a.z;
  game.candyCanes.clear();
  game.candyCanes.set("shared", { id: "shared", x: a.x, z: a.z });
  game.candyCanes.set("other", { id: "other", x: 8.5, z: 8.5 });
  game.update(0, 0);
  assert.equal(a.candyCanes + b.candyCanes, 1);
  assert.equal(game.candyCanes.size, 1);
  game.update(0, 100);
  assert.equal(a.candyCanes + b.candyCanes, 1);
});

test("NPC collection can end a round and cancel active battles", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  game.interact("a");
  assert.equal(game.battles.size, 1);
  game.candyCanes.clear();
  game.candyCanes.set("last", { id: "last", x: 7.5, z: 7.5 });
  game.update(0, 0);
  assert.equal(game.entities.get("npc")!.candyCanes, 1);
  assert.deepEqual(game.snapshot().result!.winnerIds, ["npc"]);
  assert.equal(game.battles.size, 0);
  assert.equal(game.entities.get("a")!.battleId, null);
  game.attack("a");
  assert.equal(game.snapshot().result!.standings[0]!.candyCanes, 1);
});

test("characters in battle cannot collect until the battle ends", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  game.interact("a");
  game.candyCanes.clear();
  game.candyCanes.set("cane", { id: "cane", x: 1.5, z: 1.5 });
  game.update(0, 0);
  assert.equal(game.candyCanes.size, 1);
  assert.equal(game.entities.get("a")!.candyCanes, 0);
  game.removePlayer("b");
  game.update(0, 100);
  assert.equal(game.entities.get("a")!.candyCanes, 1);
  assert.deepEqual(game.result!.winnerIds, ["a"]);
});

test("interaction picks up and swaps items, which remain available to other players", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  game.items.clear();
  const first: Item = { id: "first", x: 4.5, z: 1.5, carrierId: null };
  const second: Item = { id: "second", x: 5.5, z: 1.5, carrierId: null };
  game.items.set(first.id, first);
  game.items.set(second.id, second);
  a.x = first.x;
  a.z = first.z;
  game.update(0, 0);
  assert.equal(first.carrierId, null);
  game.interact("a");
  assert.equal(game.snapshot().items.find((item) => item.id === first.id)!.carrierId, "a");

  a.x = second.x;
  a.z = second.z;
  game.interact("a");
  assert.equal(second.carrierId, "a");
  assert.equal(first.carrierId, null);
  assert.deepEqual({ x: first.x, z: first.z }, { x: a.x, z: a.z });
  assert.equal([...game.items.values()].filter((item) => item.carrierId === "a").length, 1);
  assert.match(game.takeNotices().at(-1)!.text, /swapped/);

  b.x = first.x;
  b.z = first.z;
  game.interact("b");
  assert.equal(first.carrierId, "b");
  game.removePlayer("b");
  assert.equal(first.carrierId, null);
  assert.deepEqual({ x: first.x, z: first.z }, { x: b.x, z: b.z });
  game.addPlayer("c");
  const c = game.entities.get("c")!;
  c.x = first.x;
  c.z = first.z;
  game.interact("c");
  assert.equal(first.carrierId, "c");
  assert.equal(second.carrierId, "a");
});

test("interact prioritizes the nearest available item over a character, but not during battle", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  game.items.clear();
  const farther: Item = { id: "farther", x: 4.9, z: 1.5, carrierId: null };
  const nearer: Item = { id: "nearer", x: 4.6, z: 1.5, carrierId: null };
  game.items.set(farther.id, farther);
  game.items.set(nearer.id, nearer);
  a.x = 4.5; a.z = 1.5;
  b.x = 4.5; b.z = 1.5;
  game.interact("npc");
  assert.equal(nearer.carrierId, null);
  game.interact("a");
  assert.equal(nearer.carrierId, "a");
  assert.equal(farther.carrierId, null);
  assert.equal(game.battles.size, 0);

  game.items.delete(farther.id);
  game.interact("b");
  assert.equal(nearer.carrierId, "a");
  assert.equal(game.battles.size, 1);
  game.items.set(farther.id, farther);
  game.interact("a");
  game.update(0, 100);
  assert.equal(farther.carrierId, null);
  assert.equal(nearer.carrierId, "a");
});
