import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "./game.ts";
import { canOccupy, MAZE } from "../shared/world.ts";
import type { Item } from "../shared/world.ts";

test("the 60-by-60 maze has room for 100 canes and every open cell is reachable", () => {
  const width = MAZE[0].length;
  assert.equal(width, 60);
  assert.equal(MAZE.length, 60);
  assert.ok(MAZE.every((row) => row.length === width));
  assert.ok([...MAZE[0], ...MAZE[MAZE.length - 1]!].every((cell) => cell === "#"));
  assert.ok(MAZE.every((row) => row[0] === "#" && row[width - 1] === "#"));

  const openCount = MAZE.reduce((count, row) => count + [...row].filter((cell) => cell === ".").length, 0);
  assert.ok(openCount >= 4 * 100 + 5 + 5);
  assert.ok(MAZE.some((row, z) => [...row].some((cell, x) =>
    cell === "." && Array.from({ length: 5 }, (_, dz) =>
      MAZE[z + dz]?.slice(x, x + 5) === ".....").every(Boolean))));
  assert.ok(MAZE.some((row, z) => [...row].some((cell, x) =>
    cell === "." && row[x - 1] === "#" && row[x + 1] === "#" &&
    MAZE[z - 1]?.[x] === "." && MAZE[z + 1]?.[x] === ".")));
  const queue = [{ x: 1, z: 1 }];
  const visited = new Set(["1,1"]);
  for (let i = 0; i < queue.length; i++) {
    const { x, z } = queue[i]!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nextX = x + dx;
      const nextZ = z + dz;
      const key = `${nextX},${nextZ}`;
      if (MAZE[nextZ]?.[nextX] === "." && !visited.has(key)) {
        visited.add(key);
        queue.push({ x: nextX, z: nextZ });
      }
    }
  }
  assert.equal(visited.size, openCount);
  assert.ok(canOccupy(7.5, 7.5));
});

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

test("collisions start exclusive battles with simultaneous private choices and immunity", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  game.addPlayer("c");
  game.entities.get("b")!.x = 1.9;
  game.entities.get("c")!.x = 2.1;
  game.entities.get("c")!.z = 1.5;
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  assert.ok(battle);
  assert.equal(game.battles.size, 1);
  assert.equal(game.entities.get("c")!.battleId, null);
  game.setInput("a", { x: 1, z: 0 }, 1100);
  game.update(0.1, 1100);
  assert.equal(game.entities.get("a")!.x, 1.5);
  assert.equal(game.chooseAction("a", "attack", 1, 1100), undefined);
  assert.match(game.chooseAction("a", "defend", 1, 1100)!, /already locked/);
  assert.equal(JSON.stringify(game.snapshot(1100).battles).includes('"attack"'), false);
  assert.equal(game.snapshot(1100).battles[0]!.roll, null);
  assert.equal(game.entities.get("b")!.health, 3);
  assert.equal(game.chooseAction("b", "attack", 1, 1150), undefined);
  game.update(0, 1200);
  assert.equal(battle.phase, "rolling");
  const roll = game.snapshot(1200).battles[0]!.roll;
  assert.equal(roll!.value, 0.1);
  assert.equal(roll!.segments[roll!.landedIndex]!.label, "Explorer 1 hits");
  assert.equal(game.snapshot(1200).battles[0]!.rollEndsAt, 2900);
  assert.equal(game.entities.get("b")!.health, 3);
  game.update(0, 2899);
  assert.equal(battle.phase, "rolling");
  assert.equal(game.entities.get("b")!.health, 3);
  game.update(0, 2900);
  assert.equal(battle.phase, "result");
  assert.deepEqual(game.snapshot(2900).battles[0]!.roll, roll);
  assert.equal(game.entities.get("b")!.health, 2);
  game.update(0, 4700);
  assert.equal(battle.round, 2);
  assert.equal(game.snapshot(4700).battles[0]!.roll, null);
  assert.match(game.chooseAction("a", "attack", 1, 4700)!, /ended/);
  game.chooseAction("a", "flee", 2, 4701);
  game.chooseAction("b", "defend", 2, 4701);
  game.update(0, 4800);
  game.update(0, 6600);
  assert.equal(game.battles.size, 0);
  assert.equal(game.entities.get("b")!.battleId, null);
  assert.equal(game.entities.get("b")!.health, 2);
  assert.equal(game.entities.get("a")!.immuneUntil, 21600);
  game.update(0, 21599);
  assert.equal(game.battles.size, 0);
  game.update(0, 21600);
  assert.equal(game.battles.size, 1);
});

test("NPC collisions start a battle and disconnect grants immunity to the survivor", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const npc = game.entities.get("npc")!;
  npc.x = 1.9;
  npc.z = 1.5;
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  assert.ok(battle);
  assert.equal(battle.firstReady, true);
  game.removePlayer("a", 2000);
  assert.equal(game.battles.size, 0);
  assert.equal(npc.battleId, null);
  assert.equal(player.battleId, null);
  assert.equal(npc.immuneUntil, 17000);
});

test("turns expire after 30 seconds and a steal takes only available candy", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  b.x = 1.9;
  a.candyCanes = 2;
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  assert.equal(battle.deadline, 31000);
  game.chooseAction("b", "steal", 1, 2000);
  game.update(0, 30999);
  assert.equal(battle.phase, "choosing");
  assert.match(game.chooseAction("a", "attack", 1, 31000)!, /ended/);
  game.update(0, 31000);
  assert.equal(battle.phase, "result");
  assert.equal(a.candyCanes, 0);
  assert.equal(b.candyCanes, 2);
  game.update(0, 32800);
  assert.equal(battle.round, 2);
  game.update(0, 62800);
  assert.equal(battle.phase, "result");
  assert.equal(a.health, 3);
  assert.equal(b.health, 3);
  assert.equal(b.candyCanes, 2);
});

test("a failed attack transfers chance to the opponent for the next turn only", () => {
  let roll = 0.8;
  const game = new Game(() => roll);
  game.addPlayer("a");
  game.addPlayer("b");
  game.entities.get("b")!.x = 1.9;
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  game.chooseAction("a", "attack", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  game.update(0, 2800);
  assert.equal(battle.penalties[0], 0.25);
  game.update(0, 4600);
  game.chooseAction("a", "attack", 2, 4601);
  game.chooseAction("b", "attack", 2, 4601);
  roll = 0.5;
  game.update(0, 4700);
  assert.deepEqual(game.snapshot(4700).battles[0]!.roll!.segments.map((segment) => segment.probability), [0.25, 0.75]);
  game.update(0, 6400);
  assert.equal(game.entities.get("a")!.health, 2);
  assert.equal(battle.penalties[0], 0);
  game.update(0, 8200);
  roll = 0.2;
  game.chooseAction("a", "attack", 3, 8201);
  game.chooseAction("b", "defend", 3, 8201);
  game.update(0, 8300);
  assert.equal(game.snapshot(8300).battles[0]!.roll!.segments[0]!.probability, 0.25);
  game.update(0, 10000);
  assert.equal(game.entities.get("b")!.health, 2);
});

test("defeated characters drop half their candy nearby and respawn with health and immunity", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  b.x = 1.9;
  b.health = 1;
  b.candyCanes = 5;
  game.update(0, 1000);
  game.chooseAction("a", "attack", 1, 1100);
  game.chooseAction("b", "defend", 1, 1100);
  game.update(0, 1200);
  game.update(0, 2900);
  assert.equal([...game.battles.values()][0]!.secondHp, 0);
  const dropped = [...game.candyCanes.values()].filter((cane) => cane.id.startsWith("dropped-candy-"));
  assert.equal(dropped.length, 3);
  assert.ok(dropped.every((cane) => canOccupy(cane.x, cane.z)));
  assert.equal(new Set(dropped.map((cane) => `${cane.x},${cane.z}`)).size, 3);
  assert.ok(dropped.every((cane) => Math.hypot(cane.x - 1.9, cane.z - 1.5) <= 1.5));
  assert.equal(b.candyCanes, 2);
  assert.equal(b.health, 3);
  assert.ok(canOccupy(b.x, b.z));
  assert.ok(Math.hypot(b.x - 1.9, b.z - 1.5) > 0.64);
  const npc = game.entities.get("npc")!;
  npc.x = dropped[0]!.x;
  npc.z = dropped[0]!.z;
  game.update(0, 3899);
  assert.ok(game.candyCanes.has(dropped[0]!.id));
  game.update(0, 3900);
  assert.ok(!game.candyCanes.has(dropped[0]!.id));
  game.update(0, 4700);
  assert.equal(b.immuneUntil, 19700);
  assert.equal(a.immuneUntil, 19700);
});

test("a defeat drops candy before another character can finish the maze", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  game.addPlayer("c");
  const b = game.entities.get("b")!;
  const c = game.entities.get("c")!;
  b.x = 1.9;
  b.health = 1;
  b.candyCanes = 2;
  c.x = 6.5;
  c.z = 1.5;
  game.candyCanes.clear();
  game.candyCanes.set("dummy", { id: "dummy", x: 8.5, z: 8.5 });
  game.update(0, 1000);
  game.chooseAction("a", "attack", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  game.candyCanes.clear();
  game.candyCanes.set("last", { id: "last", x: c.x, z: c.z });
  game.update(0, 2800);
  assert.equal(c.candyCanes, 1);
  assert.equal(game.candyCanes.size, 1);
  assert.equal(b.candyCanes, 1);
  assert.equal(game.result, null);
});

test("defeat drops rounded-up half in the closest reachable unoccupied cells", () => {
  for (const count of [0, 1, 2, 5, 6]) {
    const game = new Game(() => 0.1);
    game.addPlayer("a");
    game.addPlayer("b");
    const a = game.entities.get("a")!;
    const b = game.entities.get("b")!;
    a.x = 2.5; a.z = 2.9;
    b.x = 2.5; b.z = 3.5;
    b.health = 1;
    b.candyCanes = count;
    game.items.clear();
    game.items.set("item", { id: "item", x: 1.5, z: 3.5, carrierId: null });
    game.candyCanes.clear();
    game.candyCanes.set("existing", { id: "existing", x: 2.5, z: 3.5 });
    game.update(0, 1000);
    game.chooseAction("a", "attack", 1, 1001);
    game.chooseAction("b", "defend", 1, 1001);
    game.update(0, 1100);
    game.update(0, 2800);
    const dropped = [...game.candyCanes.values()].filter((cane) => cane.id.startsWith("dropped-candy-"));
    assert.equal(dropped.length, Math.ceil(count / 2));
    assert.equal(b.candyCanes, Math.floor(count / 2));
    const nearest = new Set(["2.5,4.5", "2.5,2.5"]);
    assert.ok(dropped.slice(0, 2).every(({ x, z }) => nearest.has(`${x},${z}`)));
    if (dropped.length >= 2) assert.equal(new Set(dropped.slice(0, 2).map(({ x, z }) => `${x},${z}`)).size, 2);
    if (dropped.length === 3) {
      assert.ok(new Set(["1.5,2.5", "1.5,4.5", "2.5,1.5", "2.5,5.5"])
        .has(`${dropped[2]!.x},${dropped[2]!.z}`));
    }
    assert.match([...game.battles.values()][0]!.log, new RegExp(`dropped ${Math.ceil(count / 2)} candy`));
  }
});

test("interaction away from items does not start a battle", () => {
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
  assert.match(game.takeNotices()[0]!.text, /No item nearby/);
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
  assert.equal(canes.length, 100);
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
  a.immuneUntil = 1000;
  b.immuneUntil = 1000;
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
  game.entities.get("b")!.x = 1.9;
  game.update(0, 0);
  assert.equal(game.battles.size, 1);
  game.candyCanes.clear();
  game.candyCanes.set("last", { id: "last", x: 7.5, z: 7.5 });
  game.update(0, 0);
  assert.equal(game.entities.get("npc")!.candyCanes, 1);
  assert.deepEqual(game.snapshot().result!.winnerIds, ["npc"]);
  assert.equal(game.battles.size, 0);
  assert.equal(game.entities.get("a")!.battleId, null);
  game.chooseAction("a", "attack", 1, 200);
  assert.equal(game.snapshot().result!.standings[0]!.candyCanes, 1);
});

test("characters in battle cannot collect until the battle ends", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  game.entities.get("b")!.x = 1.9;
  game.update(0, 0);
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

test("interact selects the nearest available item and is blocked during battle", () => {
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
  game.update(0, 100);
  assert.equal(nearer.carrierId, "a");
  assert.equal(game.battles.size, 1);
  game.items.set(farther.id, farther);
  game.interact("a");
  game.update(0, 200);
  assert.equal(farther.carrierId, null);
  assert.equal(nearer.carrierId, "a");
});
