import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "./game.ts";
import { NpcController } from "./npc.ts";
import { canOccupy, HEALING_ANIMATION_MS, MAZE, PLAYER_COLORS } from "../shared/world.ts";
import type { Item } from "../shared/world.ts";

test("Santa follows a continuous patrol through all four corners and repeats it", () => {
  const game = new Game(() => 0);
  const santa = game.entities.get("santa")!;
  const entities = new Map([[santa.id, santa]]);
  const controller = new NpcController();
  const corners = new Set<string>();
  const cells = new Set<string>();
  let completedLoop = false;
  for (let i = 0; i < 5000; i++) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, i * 100);
    assert.ok(canOccupy(santa.x, santa.z));
    cells.add(`${Math.floor(santa.x)},${Math.floor(santa.z)}`);
    if (santa.x < 15 && santa.z < 15) corners.add("northwest");
    if (santa.x > 45 && santa.z < 15) corners.add("northeast");
    if (santa.x > 45 && santa.z > 45) corners.add("southeast");
    if (santa.x < 15 && santa.z > 45) corners.add("southwest");
    if (corners.size === 4 && Math.hypot(santa.x - 9.5, santa.z - 7.5) < 0.1) {
      completedLoop = true;
      const position = { x: santa.x, z: santa.z };
      controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, (i + 1) * 100);
      assert.notDeepEqual({ x: santa.x, z: santa.z }, position);
      break;
    }
  }
  assert.ok(completedLoop, "Santa completes and restarts the patrol");
  assert.ok(cells.size > 200, "the patrol covers a substantial portion of the maze");
});

test("Santa interrupts his patrol to chase and then resumes his next checkpoint", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const santa = game.entities.get("santa")!;
  const player = game.entities.get("a")!;
  const entities = new Map([[santa.id, santa]]);
  const controller = new NpcController();
  let tick = 0;
  while (Math.hypot(santa.x - 31.5, santa.z - 5.5) > 0.001 && tick < 1000) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, tick++ * 100);
  }
  assert.ok(tick < 1000, "Santa reaches his first checkpoint");
  controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, tick++ * 100);
  const direction = [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]
    .find(([dx, dz]) => canOccupy(santa.x + dx!, santa.z + dz!))!;
  Object.assign(player, { x: santa.x + direction[0]!, z: santa.z + direction[1]! });
  entities.set(player.id, player);
  const before = Math.hypot(santa.x - player.x, santa.z - player.z);
  controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, tick++ * 100);
  assert.ok(Math.hypot(santa.x - player.x, santa.z - player.z) < before, "Santa leaves the patrol to follow the player");
  entities.delete(player.id);
  const limit = tick + 1000;
  while (Math.hypot(santa.x - 49.5, santa.z - 7.5) > 0.001 && tick < limit) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, tick++ * 100);
  }
  assert.ok(tick < limit, "Santa resumes toward his next checkpoint");
});

test("Gryla patrols a repeating loop, then resumes her checkpoint after a chase", () => {
  const game = new Game(() => 0.5);
  game.addPlayer("a");
  const gryla = game.entities.get("gryla")!;
  const player = game.entities.get("a")!;
  Object.assign(gryla, { x: 9.5, z: 7.5 });
  const entities = new Map([[gryla.id, gryla]]);
  const controller = new NpcController();
  const checkpoints = [
    { x: 7.5, z: 49.5 }, { x: 52.5, z: 51.5 },
    { x: 53.5, z: 22.5 }, { x: 9.5, z: 7.5 },
    { x: 7.5, z: 49.5 },
  ];
  let next = 0;
  for (let tick = 0; tick < 6000 && next < checkpoints.length; tick++) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, tick * 100);
    assert.ok(canOccupy(gryla.x, gryla.z));
    if (Math.hypot(gryla.x - checkpoints[next]!.x, gryla.z - checkpoints[next]!.z) < 0.001) next++;
  }
  assert.equal(next, checkpoints.length, "Gryla completes and repeats her loop");

  controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, 600_000);
  const direction = [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]
    .find(([dx, dz]) => canOccupy(gryla.x + dx!, gryla.z + dz!))!;
  Object.assign(player, { x: gryla.x + direction[0]!, z: gryla.z + direction[1]! });
  entities.set(player.id, player);
  const before = Math.hypot(gryla.x - player.x, gryla.z - player.z);
  controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, 600_100);
  assert.ok(Math.hypot(gryla.x - player.x, gryla.z - player.z) < before);
  entities.delete(player.id);
  let reached = false;
  for (let tick = 0; tick < 1500; tick++) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, 600_200 + tick * 100);
    if (Math.hypot(gryla.x - 28.5, gryla.z - 53.5) < 0.001) {
      reached = true;
      break;
    }
  }
  assert.ok(reached, "Gryla returns to the interrupted checkpoint");
});

test("NPCs chase with the requested speeds and the cat abandons a player behind a wall", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const cat = game.entities.get("npc")!;
  const santa = game.entities.get("santa")!;
  const gryla = game.entities.get("gryla")!;
  const controller = new NpcController();
  Object.assign(cat, { x: 1.5, z: 1.5 });
  Object.assign(santa, { x: 1.5, z: 1.5 });
  Object.assign(gryla, { x: 1.5, z: 1.5 });
  Object.assign(player, { x: 8.5, z: 1.5 });
  game.candyCanes.clear();
  game.candyCanes.set("cane", { id: "cane", x: 1.5, z: 3.5 });
  controller.update(game.entities, game.candyCanes, new Set(), new Map(), 0.1, 1000);
  assert.ok(Math.abs(cat.x - 1.773) < 1e-9);
  assert.ok(Math.abs(santa.x - 1.734) < 1e-9);
  assert.ok(Math.abs(gryla.x - 1.773) < 1e-9);

  Object.assign(player, { x: 4.5, z: 3.5 });
  controller.update(game.entities, game.candyCanes, new Set(), new Map(), 0.1, 1100);
  assert.ok(cat.x < 1.773, "cat returns toward candy instead of chasing through the wall");
  assert.ok(gryla.x > 1.773 || gryla.z > 1.5, "Gryla continues pursuing behind the wall");
  assert.ok(santa.x > 1.734 || santa.z > 1.5, "Santa continues pursuing behind the wall");
});

test("Gryla acquires within 30 blocks and switches to a closer player", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  game.addPlayer("b");
  const gryla = game.entities.get("gryla")!;
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  Object.assign(gryla, { x: 5.5, z: 1.5 });
  Object.assign(a, { x: 10.5, z: 1.5 });
  Object.assign(b, { x: 15.5, z: 1.5 });
  const controller = new NpcController();
  controller.update(game.entities, game.candyCanes, new Set(), new Map(), 0.1, 1000);
  assert.ok(gryla.x > 5.5);
  Object.assign(b, { x: 3.5, z: 1.5 });
  const before = gryla.x;
  controller.update(game.entities, game.candyCanes, new Set(), new Map(), 0.1, 1100);
  assert.ok(gryla.x < before);
  Object.assign(b, { x: 40.5, z: 1.5 });
  a.battleId = "busy";
  controller.update(game.entities, game.candyCanes, new Set(), new Map(), 0.1, 1200);
  assert.ok(gryla.x > before - 0.273, "Gryla keeps tracking beyond the acquisition radius");
});

test("the cat acquires only visible players within 15 blocks", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const cat = game.entities.get("npc")!;
  const entities = new Map([[cat.id, cat], [player.id, player]]);
  const candy = new Map([["cane", { id: "cane", x: 1.5, z: 3.5 }]]);
  const controller = new NpcController();
  Object.assign(cat, { x: 1.5, z: 1.5 });
  Object.assign(player, { x: 17.5, z: 1.5 });
  controller.update(entities, candy, new Set(), new Map(), 0.1, 1000);
  assert.ok(cat.z > 1.5);
  Object.assign(cat, { x: 1.5, z: 1.5 });
  player.x = 16.5;
  controller.update(entities, candy, new Set(), new Map(), 0.1, 1100);
  assert.ok(cat.x > 1.5);
});

test("Gryla does not acquire a player outside 30 blocks", () => {
  const game = new Game(() => 0.9);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const gryla = game.entities.get("gryla")!;
  Object.assign(gryla, { x: 1.5, z: 1.5 });
  Object.assign(player, { x: 40.5, z: 1.5 });
  const controller = new NpcController();
  controller.update(new Map([[gryla.id, gryla], [player.id, player]]), game.candyCanes, new Set(), new Map(), 0.1, 1000);
  assert.ok(gryla.x > 1.5, "Gryla follows her patrol rather than acquiring the distant player");
});

test("Gryla navigates around walls and snowballs stop her for three seconds", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const gryla = game.entities.get("gryla")!;
  const controller = new NpcController();
  const entities = new Map([[gryla.id, gryla], [player.id, player]]);
  Object.assign(gryla, { x: 2.5, z: 2.5 });
  Object.assign(player, { x: 4.5, z: 3.5 });
  for (let i = 0; i < 80 && Math.hypot(gryla.x - player.x, gryla.z - player.z) > 0.64; i++) {
    controller.update(entities, game.candyCanes, new Set(), new Map(), 0.1, i * 100);
    assert.ok(canOccupy(gryla.x, gryla.z));
  }
  assert.ok(Math.hypot(gryla.x - player.x, gryla.z - player.z) <= 0.64);

  Object.assign(player, { x: 4.5, z: 1.5 });
  Object.assign(gryla, { x: 8.5, z: 1.5 });
  const snowball = [...game.items.values()].find((item) => item.type === "snowball")!;
  snowball.carrierId = "a";
  game.setInput("a", { x: 1, z: 0 }, 10000);
  game.setInput("a", { x: 0, z: 0 }, 10000);
  game.throwItem("a", 10000);
  let hitAt = 0;
  for (let i = 1; i <= 5 && !gryla.stunnedUntil; i++) {
    hitAt = 10000 + i * 100;
    game.update(0.1, hitAt);
  }
  assert.ok(gryla.stunnedUntil > 10000);
  assert.equal(gryla.stunnedUntil, hitAt + 3000);
  const position = { x: gryla.x, z: gryla.z };
  game.update(0.1, gryla.stunnedUntil - 1);
  assert.deepEqual({ x: gryla.x, z: gryla.z }, position);
  game.update(0.1, gryla.stunnedUntil);
  assert.notDeepEqual({ x: gryla.x, z: gryla.z }, position);
});

test("NPC battle choices use the specified probability boundaries", () => {
  for (const [id, roll, expected] of [
    ["npc", 0.5999, "steal"], ["npc", 0.6, "attack"],
    ["gryla", 0.6999, "attack"], ["gryla", 0.7, "defend"],
  ] as const) {
    const game = new Game(() => roll);
    game.addPlayer("a");
    Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
    Object.assign(game.entities.get(id)!, { x: 1.9, z: 1.5 });
    game.update(0, 1000);
    const battle = [...game.battles.values()][0]!;
    const index = battle.first === id ? 0 : 1;
    assert.equal(battle.choices[index], expected);
  }
});

test("Santa offers a private choice with a per-player cooldown and moves existing items", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const santa = game.entities.get("santa")!;
  Object.assign(player, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  Object.assign(santa, { x: 1.9, z: 1.5 });
  const sword = [...game.items.values()].find((item) => item.type === "sword")!;
  const shield = [...game.items.values()].find((item) => item.type === "shield")!;
  sword.carrierId = "a";
  const itemCount = game.items.size;
  game.update(0, 1000);
  assert.equal(game.hasGift("a"), true);
  assert.equal(game.battles.size, 0);
  assert.match(game.chooseGift("a", "invalid")!, /not available/);
  assert.equal(game.chooseGift("a", "shield", 2000), undefined);
  assert.equal(shield.carrierId, "a");
  assert.equal(sword.carrierId, null);
  assert.equal(sword.x, player.x);
  assert.equal(game.items.size, itemCount);
  player.x = 3.5;
  game.update(0, 31998);
  player.x = 1.5;
  game.update(0, 31999);
  assert.equal(game.hasGift("a"), false);
  game.update(0, 32000);
  assert.equal(game.hasGift("a"), false);
  player.x = 3.5;
  game.update(0, 32100);
  player.x = 1.5;
  game.update(0, 32200);
  assert.equal(game.hasGift("a"), true);
  assert.equal(game.chooseGift("a", "candy", 32200), undefined);
  assert.equal(player.candyCanes, 5);
  assert.equal(game.chooseGift("a", "candy"), "No Santa gift is available.");
});

test("NPCs drop a cooled-down target but can pursue another player", () => {
  for (const id of ["npc", "santa", "gryla"]) {
    const game = new Game(() => 0);
    game.addPlayer("a");
    game.addPlayer("b");
    const npc = game.entities.get(id)!;
    const a = game.entities.get("a")!;
    const b = game.entities.get("b")!;
    Object.assign(npc, { x: 5.5, z: 1.5 });
    Object.assign(a, { x: 8.5, z: 1.5 });
    Object.assign(b, { x: 1.5, z: 1.5 });
    const entities = new Map([[id, npc], ["a", a], ["b", b]]);
    const controller = new NpcController();
    const cooldowns = new Map<string, Map<string, number>>();
    controller.update(entities, game.candyCanes, new Set(), cooldowns, 0.1, 1000);
    assert.ok(npc.x > 5.5, `${id} initially pursues a`);
    cooldowns.set(id, new Map([["a", 3000]]));
    const before = npc.x;
    controller.update(entities, game.candyCanes, new Set(), cooldowns, 0.1, 2000);
    assert.ok(npc.x < before, `${id} switches to b`);
    entities.delete("b");
    const afterSwitch = npc.x;
    controller.update(entities, game.candyCanes, new Set(), cooldowns, 0.1, 3000);
    assert.ok(npc.x > afterSwitch, `${id} can pursue a when the cooldown expires`);
  }
});

test("NPC battle cooldown lasts 30 seconds from battle end and blocks collisions", () => {
  for (const id of ["npc", "gryla"]) {
    const game = new Game(() => 0.1);
    game.addPlayer("a");
    const player = game.entities.get("a")!;
    const npc = game.entities.get(id)!;
    Object.assign(player, { x: 1.5, z: 1.5 });
    Object.assign(npc, { x: 1.9, z: 1.5 });
    game.update(0, 1000);
    assert.equal(game.chooseAction("a", "flee", 1, 1001), undefined);
    game.update(0, 1100);
    game.update(0, 5800);
    game.update(0, 7600);
    assert.equal(game.battles.size, 0);
    Object.assign(player, { x: 1.5, z: 1.5 });
    Object.assign(npc, { x: 1.9, z: 1.5 });
    game.update(0, 22600);
    assert.equal(game.battles.size, 0);
    game.update(0, 37599);
    assert.equal(game.battles.size, 0);
    game.update(0, 37600);
    assert.equal(game.battles.size, 1);
  }
});

test("NPC cooldowns are independent for each NPC and player", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  const santa = game.entities.get("santa")!;
  const cat = game.entities.get("npc")!;
  Object.assign(a, { x: 1.5, z: 1.5 });
  Object.assign(cat, { x: 7.5, z: 7.5 });
  Object.assign(game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  Object.assign(b, { x: 10.5, z: 1.5 });
  Object.assign(santa, { x: 1.9, z: 1.5 });
  game.update(0, 1000);
  assert.equal(game.chooseGift("a", "candy", 2000), undefined);
  Object.assign(a, { x: 10.5, z: 1.5 });
  Object.assign(b, { x: 1.5, z: 1.5 });
  game.update(0, 2100);
  assert.equal(game.hasGift("b"), true);
  assert.equal(game.chooseGift("b", "candy", 2200), undefined);
  Object.assign(a, { x: 4.5, z: 1.5 });
  Object.assign(cat, { x: 4.9, z: 1.5 });
  game.update(0, 2300);
  assert.ok(a.battleId, "another NPC can interact with a during Santa's cooldown");
});

test("only the cat collects among NPCs and only it appears in standings", () => {
  const game = new Game(() => 0);
  const santa = game.entities.get("santa")!;
  const gryla = game.entities.get("gryla")!;
  const cat = game.entities.get("npc")!;
  game.candyCanes.clear();
  game.candyCanes.set("santa", { id: "santa", x: santa.x, z: santa.z });
  game.candyCanes.set("gryla", { id: "gryla", x: gryla.x, z: gryla.z });
  game.candyCanes.set("cat", { id: "cat", x: cat.x, z: cat.z });
  game.update(0, 1000);
  assert.deepEqual([...game.candyCanes.keys()], ["santa", "gryla"]);
  assert.equal(cat.candyCanes, 1);
  assert.equal(santa.candyCanes + gryla.candyCanes, 0);
  game.candyCanes.clear();
  game.update(0, 1100);
  assert.deepEqual(game.result!.standings.map((standing) => standing.id), ["npc"]);
});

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
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("b")!, { x: 1.9, z: 1.5 });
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
  assert.equal(game.snapshot(1200).battles[0]!.rollEndsAt, 5900);
  assert.equal(game.entities.get("b")!.health, 3);
  game.update(0, 5899);
  assert.equal(battle.phase, "rolling");
  assert.equal(game.entities.get("b")!.health, 3);
  game.update(0, 5900);
  assert.equal(battle.phase, "result");
  assert.deepEqual(game.snapshot(5900).battles[0]!.roll, roll);
  assert.deepEqual(game.snapshot(5900).battles[0]!.lastActions, ["attack", "attack"]);
  assert.deepEqual(game.snapshot(5900).battles[0]!.lastSteals, [0, 0]);
  assert.equal(game.entities.get("b")!.health, 2);
  game.update(0, 7700);
  assert.equal(battle.round, 2);
  assert.equal(game.snapshot(7700).battles[0]!.roll, null);
  assert.match(game.chooseAction("a", "attack", 1, 7700)!, /ended/);
  game.chooseAction("a", "flee", 2, 7701);
  game.chooseAction("b", "defend", 2, 7701);
  game.update(0, 7800);
  game.update(0, 9600);
  assert.equal(game.battles.size, 0);
  assert.equal(game.entities.get("b")!.battleId, null);
  assert.equal(game.entities.get("b")!.health, 2);
  assert.equal(game.entities.get("a")!.immuneUntil, 24600);
  const notices = game.takeNotices();
  assert.equal(notices.length, 1);
  assert.equal(notices[0]!.channel, "battle-log");
  game.update(0, 24599);
  assert.equal(game.battles.size, 0);
  game.update(0, 24600);
  assert.equal(game.battles.size, 1);
});

test("NPC collisions start a battle and disconnect grants immunity to the survivor", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const npc = game.entities.get("npc")!;
  Object.assign(player, { x: 1.5, z: 1.5 });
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
  Object.assign(a, { x: 1.5, z: 1.5 });
  Object.assign(b, { x: 1.9, z: 1.5 });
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
  assert.deepEqual(game.snapshot(31000).battles[0]!.lastActions, [null, "steal"]);
  assert.deepEqual(game.snapshot(31000).battles[0]!.lastSteals, [0, 2]);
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

test("fleeing moves a character away from battle without crossing maze walls", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  a.x = 8.5;
  a.z = 1.5;
  b.x = 8.9;
  b.z = 1.5;
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  game.chooseAction("a", "flee", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  assert.deepEqual(battle.lastActions, ["flee", "defend"]);
  assert.ok(a.x <= 6.1);
  assert.ok(canOccupy(a.x, a.z));
});

test("a failed attack transfers chance to the opponent for the next turn only", () => {
  let roll = 0.8;
  const game = new Game(() => roll);
  game.addPlayer("a");
  game.addPlayer("b");
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("b")!, { x: 1.9, z: 1.5 });
  game.update(0, 1000);
  const battle = [...game.battles.values()][0]!;
  game.chooseAction("a", "attack", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  game.update(0, 5800);
  assert.equal(battle.penalties[0], 0.25);
  game.update(0, 7600);
  game.chooseAction("a", "attack", 2, 7601);
  game.chooseAction("b", "attack", 2, 7601);
  roll = 0.5;
  game.update(0, 7700);
  assert.deepEqual(game.snapshot(7700).battles[0]!.roll!.segments.map((segment) => segment.probability), [0.25, 0.75]);
  game.update(0, 12400);
  assert.equal(game.entities.get("a")!.health, 2);
  assert.equal(battle.penalties[0], 0);
  game.update(0, 14200);
  roll = 0.2;
  game.chooseAction("a", "attack", 3, 14201);
  game.chooseAction("b", "defend", 3, 14201);
  game.update(0, 14300);
  assert.equal(game.snapshot(14300).battles[0]!.roll!.segments[0]!.probability, 0.25);
  game.update(0, 19000);
  assert.equal(game.entities.get("b")!.health, 2);
});

test("defeated characters drop half their candy nearby and respawn with health and immunity", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  Object.assign(a, { x: 1.5, z: 1.5 });
  Object.assign(b, { x: 1.9, z: 1.5 });
  b.health = 1;
  b.candyCanes = 5;
  game.update(0, 1000);
  game.chooseAction("a", "attack", 1, 1100);
  game.chooseAction("b", "defend", 1, 1100);
  game.update(0, 1200);
  game.update(0, 5900);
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
  game.update(0, 6899);
  assert.ok(game.candyCanes.has(dropped[0]!.id));
  game.update(0, 6900);
  assert.ok(!game.candyCanes.has(dropped[0]!.id));
  game.update(0, 7700);
  assert.equal(b.immuneUntil, 22700);
  assert.equal(a.immuneUntil, 22700);
});

test("a defeat drops candy before another character can finish the maze", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  game.addPlayer("c");
  const b = game.entities.get("b")!;
  const c = game.entities.get("c")!;
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(b, { x: 1.9, z: 1.5 });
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
  game.update(0, 5800);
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
    game.items.set("item", { id: "item", type: "sword", x: 1.5, z: 3.5, carrierId: null, inFlight: false });
    game.candyCanes.clear();
    game.candyCanes.set("existing", { id: "existing", x: 2.5, z: 3.5 });
    game.update(0, 1000);
    game.chooseAction("a", "attack", 1, 1001);
    game.chooseAction("b", "defend", 1, 1001);
    game.update(0, 1100);
    game.update(0, 5800);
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
  game.items.clear();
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
  assert.equal(items.length, 41);
  for (const type of ["sword", "shield", "eggnog"]) {
    assert.equal(items.filter((item) => item.type === type).length, 5);
  }
  assert.equal(items.filter((item) => item.type === "snowball").length, 25);
  assert.equal(items.filter((item) => item.type === "key").length, 1);
  assert.ok(canOccupy(game.safe.x, game.safe.z));
  assert.ok(items.every((item) => item.x !== game.safe.x || item.z !== game.safe.z));
  assert.equal(new Set(items.map((item) => `${item.x},${item.z}`)).size, items.length);
  for (const item of items) {
    assert.ok(canOccupy(item.x, item.z));
    assert.equal(item.carrierId, null);
    assert.ok([...game.entities.values()].every((entity) => item.x !== entity.x || item.z !== entity.z));
  }
});

test("players and NPCs start at random open, unoccupied locations", () => {
  const games = [new Game(() => 0), new Game(() => 0.999)];
  for (const game of games) {
    for (const id of ["a", "b", "c", "d"]) game.addPlayer(id);
    for (let i = 4; i < 24; i++) game.addPlayer(`p${i}`);
    const entities = [...game.entities.values()];
    const occupied = new Set([
      `${game.safe.x},${game.safe.z}`,
      ...[...game.items.values()].map(({ x, z }) => `${x},${z}`),
      ...[...game.candyCanes.values()].map(({ x, z }) => `${x},${z}`),
    ]);
    assert.equal(new Set(entities.map(({ x, z }) => `${x},${z}`)).size, entities.length);
    for (const entity of entities) {
      assert.ok(canOccupy(entity.x, entity.z));
      assert.ok(!occupied.has(`${entity.x},${entity.z}`));
      if (entity.kind === "player") {
        assert.ok(entities.every((other) => other === entity || Math.hypot(other.x - entity.x, other.z - entity.z) > 1));
        assert.ok(PLAYER_COLORS.some((color) => color === entity.color));
      }
    }
    assert.throws(() => game.addPlayer("extra"), /full/);
  }
  for (const id of ["npc", "santa", "gryla", "a", "b", "c", "d"]) {
    assert.notDeepEqual(
      { x: games[0]!.entities.get(id)!.x, z: games[0]!.entities.get(id)!.z },
      { x: games[1]!.entities.get(id)!.x, z: games[1]!.entities.get(id)!.z },
    );
  }
});

test("a joining player avoids cells containing dropped collectibles", () => {
  const game = new Game(() => 0);
  Object.assign(game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(game.entities.get("santa")!, { x: 9.5, z: 7.5 });
  Object.assign(game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  game.items.clear();
  game.candyCanes.clear();
  game.candyCanes.set("dropped", { id: "dropped", x: 1.7, z: 1.5 });
  game.addPlayer("a");
  assert.notEqual(Math.floor(game.entities.get("a")!.x), 1);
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
    assert.ok([...game.entities.values()].every((entity) => cane.x !== entity.x || cane.z !== entity.z));
  }
});

test("candy canes are collected once, independently of held items, and ties share the win", () => {
  const game = new Game();
  game.addPlayer("a");
  game.addPlayer("b");
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("b")!, { x: 2.5, z: 1.5 });
  game.items.clear();
  game.items.set("item", { id: "item", type: "sword", x: 1.5, z: 1.5, carrierId: null, inFlight: false });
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
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("b")!, { x: 1.9, z: 1.5 });
  Object.assign(game.entities.get("npc")!, { x: 7.5, z: 7.5 });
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
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(game.entities.get("b")!, { x: 1.9, z: 1.5 });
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
  const first: Item = { id: "first", type: "sword", x: 4.5, z: 1.5, carrierId: null, inFlight: false };
  const second: Item = { id: "second", type: "shield", x: 5.5, z: 1.5, carrierId: null, inFlight: false };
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
  const farther: Item = { id: "farther", type: "sword", x: 4.9, z: 1.5, carrierId: null, inFlight: false };
  const nearer: Item = { id: "nearer", type: "shield", x: 4.6, z: 1.5, carrierId: null, inFlight: false };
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

test("the key unlocks the safe for 15 bonus canes and both relocate without duplication", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  const key = [...game.items.values()].find((item) => item.type === "key")!;
  player.x = key.x;
  player.z = key.z;
  game.interact("a", 0);
  assert.equal(key.carrierId, "a");
  player.x = game.safe.x;
  player.z = game.safe.z;
  const oldSafe = { ...game.safe };
  game.interact("a", 0);
  assert.equal(player.candyCanes, 15);
  assert.equal(game.candyCanes.size, 100);
  assert.equal(key.carrierId, null);
  assert.equal([...game.items.values()].filter((item) => item.type === "key").length, 1);
  assert.notDeepEqual(game.safe, oldSafe);
  assert.ok(canOccupy(key.x, key.z) && canOccupy(game.safe.x, game.safe.z));
  assert.notDeepEqual({ x: key.x, z: key.z }, game.safe);
  game.interact("a", 0);
  assert.equal(player.candyCanes, 15);
});

test("defeated players drop their carried item at the battle location", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const b = game.entities.get("b")!;
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(b, { x: 1.9, z: 1.5 });
  b.health = 1;
  const key = [...game.items.values()].find((item) => item.type === "key")!;
  key.carrierId = "b";
  game.update(0, 1000);
  game.chooseAction("a", "attack", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  game.update(0, 5800);
  assert.equal(key.carrierId, null);
  assert.deepEqual({ x: key.x, z: key.z }, { x: 1.9, z: 1.5 });
  assert.notDeepEqual({ x: b.x, z: b.z }, { x: key.x, z: key.z });
});

test("large safe-bonus scores can be dropped even when there are fewer open cells", () => {
  const game = new Game(() => 0.1);
  game.addPlayer("a");
  game.addPlayer("b");
  const b = game.entities.get("b")!;
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(b, { x: 1.9, z: 1.5 });
  b.health = 1;
  b.candyCanes = 6000;
  game.update(0, 1000);
  game.chooseAction("a", "attack", 1, 1001);
  game.chooseAction("b", "defend", 1, 1001);
  game.update(0, 1100);
  game.update(0, 5800);
  assert.equal(b.candyCanes, 3000);
  assert.equal([...game.candyCanes.keys()].filter((id) => id.startsWith("dropped-candy-")).length, 3000);
});

test("drinking held eggnog restores health and consumes it before picking up nearby items", () => {
  const game = new Game(() => 0.5);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  Object.assign(player, { x: 4.5, z: 1.5, health: 1 });
  game.items.clear();
  const eggnog: Item = { id: "nog", type: "eggnog", x: 4.5, z: 1.5, carrierId: null, inFlight: false };
  game.items.set(eggnog.id, eggnog);
  game.interact("a", 1000);
  assert.equal(eggnog.carrierId, "a");
  assert.equal(player.health, 1, "picking up eggnog does not drink it");
  assert.match(game.takeNotices().at(-1)!.text, /Interact again/);
  const sword: Item = { id: "sword", type: "sword", x: 4.5, z: 1.5, carrierId: null, inFlight: false };
  game.items.set(sword.id, sword);
  game.interact("a", 1100);
  assert.equal(player.health, 3);
  assert.equal(game.items.has(eggnog.id), false);
  assert.equal(sword.carrierId, null);
  assert.equal(game.snapshot(1100).entities.find((entity) => entity.id === "a")!.healingUntil, 1100 + HEALING_ANIMATION_MS);
  assert.match(game.takeNotices().at(-1)!.text, /restored your health/);
  game.interact("a", 1200);
  assert.equal(sword.carrierId, "a");
});

test("full-health players keep their eggnog and can swap it", () => {
  const game = new Game(() => 0.5);
  game.addPlayer("a");
  const player = game.entities.get("a")!;
  game.items.clear();
  const eggnog: Item = { id: "nog", type: "eggnog", x: player.x, z: player.z, carrierId: "a", inFlight: false };
  game.items.set(eggnog.id, eggnog);
  game.interact("a", 1000);
  assert.equal(eggnog.carrierId, "a");
  assert.equal(player.healingUntil, 0);
  assert.match(game.takeNotices().at(-1)!.text, /already full/);
  const shield: Item = { id: "shield", type: "shield", x: player.x, z: player.z, carrierId: null, inFlight: false };
  game.items.set(shield.id, shield);
  game.interact("a", 1100);
  assert.equal(shield.carrierId, "a");
  assert.equal(eggnog.carrierId, null);
});

test("eggnog cannot be drunk while stunned or in battle and no longer blocks fleeing", () => {
  const game = new Game(() => 0);
  game.addPlayer("a");
  game.addPlayer("b");
  Object.assign(game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(game.entities.get("santa")!, { x: 9.5, z: 7.5 });
  Object.assign(game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  const player = game.entities.get("b")!;
  Object.assign(game.entities.get("a")!, { x: 1.5, z: 1.5 });
  Object.assign(player, { x: 1.9, z: 1.5, health: 1, stunnedUntil: 1000 });
  const eggnog = [...game.items.values()].find((item) => item.type === "eggnog")!;
  eggnog.carrierId = "b";
  game.interact("b", 999);
  assert.equal(player.health, 1);
  assert.equal(eggnog.carrierId, "b");
  game.update(0, 1000);
  assert.ok(player.battleId);
  game.interact("b", 1001);
  assert.equal(player.health, 1);
  assert.equal(eggnog.carrierId, "b");
  assert.equal(game.chooseAction("a", "flee", 1, 1001), undefined);
});

test("aimed throws use the supplied direction and reject invalid directions", () => {
  for (const type of ["snowball", "sword"] as const) {
    const game = new Game(() => 0.5);
    game.addPlayer("a");
    const player = game.entities.get("a")!;
    player.x = 4.5; player.z = 1.5;
    const item = [...game.items.values()].find((candidate) => candidate.type === type)!;
    item.carrierId = "a";
    if (type === "sword") {
      game.setInput("a", { x: 1, z: 0 }, 0);
      game.setInput("a", { x: 0, z: 0 }, 0);
    }
    for (const invalid of [{ x: 0, z: 0 }, { x: Infinity, z: 1 }, { x: "1", z: 0 }]) {
      game.throwItem("a", 0, invalid);
      assert.equal(item.carrierId, "a");
      assert.match(game.takeNotices().at(-1)!.text, /Invalid throw direction/);
    }
    game.throwItem("a", 0, { x: 0, z: 5 });
    assert.equal(item.carrierId, null);
    if (type === "snowball") {
      const projectile = [...game.projectiles.values()][0]!;
      assert.equal(projectile.dx, 0);
      assert.equal(projectile.dz, 1);
    } else {
      game.update(0.1, 100);
      assert.equal(item.x, player.x);
      assert.ok(item.z > player.z);
    }
  }
});

test("snowballs travel, stun for three seconds, and are replaced; walls stop them", () => {
  const game = new Game(() => 0.5);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  a.x = 4.5; a.z = 1.5;
  b.x = 6.5; b.z = 1.5;
  const snowball = [...game.items.values()].find((item) => item.type === "snowball")!;
  snowball.carrierId = "a";
  const previousPosition = { x: snowball.x, z: snowball.z };
  game.throwItem("a", 0);
  assert.equal(snowball.carrierId, "a");
  game.setInput("a", { x: 1, z: 0 }, 0);
  game.setInput("a", { x: 0, z: 0 }, 0);
  game.throwItem("a", 0);
  assert.equal(snowball.carrierId, null);
  assert.equal(snowball.inFlight, false);
  assert.notDeepEqual({ x: snowball.x, z: snowball.z }, previousPosition);
  assert.ok(canOccupy(snowball.x, snowball.z));
  assert.equal([...game.items.values()].filter((item) => item.type === "snowball").length, 25);
  assert.equal(game.snapshot(0).projectiles.length, 1);
  game.update(0.1, 100);
  game.update(0.1, 200);
  game.update(0.1, 300);
  assert.equal(b.stunnedUntil, 3300);
  assert.equal(game.projectiles.size, 0);
  const x = b.x;
  game.setInput("b", { x: 1, z: 0 }, 400);
  game.update(0.1, 400);
  assert.equal(b.x, x);
  game.setInput("b", { x: 1, z: 0 }, 3300);
  game.update(0.1, 3300);
  assert.ok(b.x > x);

  a.x = 2.5; a.z = 2.5;
  snowball.carrierId = "a";
  game.setInput("a", { x: 1, z: 0 }, 3400);
  game.setInput("a", { x: 0, z: 0 }, 3400);
  game.throwItem("a", 3400);
  game.update(0.1, 3500);
  assert.equal(game.projectiles.size, 0);
});

test("non-snowball items travel three spaces, pass characters harmlessly, and can be picked up after landing", () => {
  for (const type of ["sword", "shield", "eggnog", "key"] as const) {
    const game = new Game(() => 0.5);
    game.addPlayer("a");
    game.addPlayer("b");
    const a = game.entities.get("a")!;
    const b = game.entities.get("b")!;
    a.x = 4.5; a.z = 1.5;
    b.x = 6.5; b.z = 1.5;
    b.immuneUntil = 10000;
    game.items.clear();
    const item: Item = { id: "thrown", type, x: a.x, z: a.z, carrierId: "a", inFlight: false };
    game.items.set(item.id, item);
    game.throwItem("a", 0);
    assert.equal(item.carrierId, "a");
    game.setInput("a", { x: 1, z: 0 }, 0);
    game.setInput("a", { x: 0, z: 0 }, 0);
    game.throwItem("a", 0);
    assert.equal(item.carrierId, null);
    assert.equal(item.inFlight, true);
    assert.equal(game.snapshot(0).items[0]!.inFlight, true);
    game.update(0.1, 100);
    b.x = item.x;
    game.interact("b", 100);
    assert.equal(item.carrierId, null);
    b.x = 6.5;
    for (let i = 2; i <= 5; i++) game.update(0.1, i * 100);
    assert.equal(item.inFlight, false);
    assert.ok(Math.abs(item.x - 7.5) < 1e-9);
    assert.equal(item.z, 1.5);
    assert.equal(b.stunnedUntil, 0);
    assert.equal(game.projectiles.size, 0);
    b.x = item.x;
    game.interact("b", 500);
    assert.equal(item.carrierId, "b");
    assert.equal(game.items.size, 1);
  }
});

test("a thrown key lands before a wall and remains available after its thrower disconnects", () => {
  const game = new Game(() => 0.5);
  game.addPlayer("a");
  game.addPlayer("b");
  const a = game.entities.get("a")!;
  const b = game.entities.get("b")!;
  a.x = 2.5; a.z = 2.5;
  const key = [...game.items.values()].find((item) => item.type === "key")!;
  key.carrierId = "a";
  game.setInput("a", { x: 1, z: 0 }, 0);
  game.throwItem("a", 0);
  game.removePlayer("a", 1);
  game.update(0.1, 100);
  assert.equal(key.inFlight, false);
  assert.equal(key.carrierId, null);
  assert.ok(key.x > 2.5 && key.x < 3);
  assert.ok(canOccupy(key.x, key.z));
  assert.equal([...game.items.values()].filter((item) => item.type === "key").length, 1);
  game.items.forEach((item) => { if (item.id !== key.id) game.items.delete(item.id); });
  b.x = key.x; b.z = key.z;
  game.interact("b", 100);
  assert.equal(key.carrierId, "b");
});
