import assert from "node:assert/strict";
import test from "node:test";
import { canOccupy, PLAYER_COLORS } from "../shared/world.ts";
import { GameSession } from "./session.ts";

test("only Gryla can start and the world stays still until then", () => {
  const session = new GameSession();
  session.connect("admin");
  session.connect("player");
  assert.equal(session.join("admin", { name: "Gryla" }), undefined);
  assert.equal(session.join("player", { name: "Ada", color: PLAYER_COLORS[0] }), undefined);
  assert.equal(session.snapshot("admin", 0).role, "admin");
  assert.equal(session.isAdmin("admin"), true);
  assert.equal(session.isAdmin("player"), false);
  assert.equal(session.game.entities.has("admin"), false);
  assert.equal(session.game.entities.get("player")!.name, "Ada");
  assert.equal(session.game.entities.get("player")!.color, PLAYER_COLORS[0]);
  assert.match(session.start("player")!, /Only Gryla/);
  const npc = session.game.entities.get("npc")!;
  const position = { x: npc.x, z: npc.z };
  session.update(0.1, 2000);
  assert.deepEqual({ x: npc.x, z: npc.z }, position);
  assert.equal(session.start("admin"), undefined);
  assert.equal(session.phase, "running");
});

test("Santa's gift offer appears only in the recipient's room snapshot", () => {
  const session = new GameSession();
  for (const id of ["admin", "player", "other"]) session.connect(id);
  session.join("admin", { name: "Gryla" });
  session.join("player", { name: "First", color: PLAYER_COLORS[0] });
  session.join("other", { name: "Second", color: PLAYER_COLORS[1] });
  session.start("admin");
  Object.assign(session.game.entities.get("player")!, { x: 1.5, z: 1.5 });
  Object.assign(session.game.entities.get("other")!, { x: 10.5, z: 1.5 });
  Object.assign(session.game.entities.get("santa")!, { x: 1.5, z: 1.5 });
  Object.assign(session.game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(session.game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  session.update(0, 1000);
  assert.equal(session.snapshot("player", 1000).giftAvailable, true);
  assert.equal(session.snapshot("other", 1000).giftAvailable, false);
  assert.equal(session.snapshot("admin", 1000).giftAvailable, false);
});

test("players joining during results enter the next lobby without starting it", () => {
  const session = new GameSession();
  for (const id of ["admin", "player", "late"]) session.connect(id);
  session.join("admin", { name: "Gryla" });
  session.join("player", { name: "First", color: PLAYER_COLORS[0] });
  session.start("admin");
  session.game.candyCanes.clear();
  session.update(0, 1000);
  assert.equal(session.phase, "finished");
  session.join("late", { name: "Late", color: PLAYER_COLORS[1] }, 1000);
  assert.equal(session.snapshot("late", 1000).role, "waiting");
  assert.equal(session.game.entities.has("late"), false);
  session.update(0, 10999);
  assert.equal(session.snapshot("late", 10999).role, "waiting");
  session.update(0, 11000);
  assert.equal(session.phase, "lobby");
  assert.equal(session.snapshot("late", 11000).role, "player");
  assert.equal(session.game.entities.get("late")!.name, "Late");
  assert.equal(session.game.entities.get("player")!.name, "First");
  assert.equal(session.game.result, null);
});

test("players can join a running round with ten seconds of battle immunity", () => {
  const session = new GameSession();
  for (const id of ["admin", "player", "late"]) session.connect(id);
  session.join("admin", { name: "Gryla" });
  session.join("player", { name: "First", color: PLAYER_COLORS[0] }, 0);
  session.start("admin", 1000);
  assert.equal(session.game.entities.get("player")!.immuneUntil, 11000);
  session.join("late", { name: "Late", color: PLAYER_COLORS[11] }, 2000);
  const late = session.game.entities.get("late")!;
  assert.equal(session.snapshot("late", 2000).role, "player");
  assert.equal(late.color, PLAYER_COLORS[11]);
  assert.equal(late.immuneUntil, 12000);
  Object.assign(session.game.entities.get("player")!, { x: 1.5, z: 1.5 });
  Object.assign(late, { x: 1.5, z: 1.5 });
  Object.assign(session.game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(session.game.entities.get("gryla")!, { x: 15.5, z: 7.5 });
  Object.assign(session.game.entities.get("santa")!, { x: 10.5, z: 1.5 });
  session.update(0, 11999);
  assert.equal(session.game.battles.size, 0);
  session.update(0, 12000);
  assert.equal(session.game.battles.size, 1);
});

test("a full running game admits the next waiting player when a slot opens", () => {
  const session = new GameSession();
  session.connect("admin");
  session.join("admin", { name: "Gryla" });
  for (let i = 0; i < 25; i++) {
    session.connect(`p${i}`);
    assert.equal(session.join(`p${i}`, { name: `Player ${i}`, color: PLAYER_COLORS[i % PLAYER_COLORS.length] }, 0), undefined);
  }
  session.start("admin", 1000);
  assert.equal(session.snapshot("p23", 1000).role, "player");
  assert.equal(session.snapshot("p24", 1000).role, "waiting");
  session.leave("p1", 2000);
  assert.equal(session.phase, "running");
  assert.equal(session.snapshot("p24", 2000).role, "player");
  assert.equal(session.game.entities.get("p24")!.immuneUntil, 12000);
});

test("join immunity also prevents NPC battles until it expires", () => {
  const session = new GameSession();
  for (const id of ["admin", "player", "late"]) session.connect(id);
  session.join("admin", { name: "Gryla" });
  session.join("player", { name: "First", color: PLAYER_COLORS[0] }, 0);
  session.start("admin", 1000);
  session.join("late", { name: "Late", color: PLAYER_COLORS[1] }, 2000);
  Object.assign(session.game.entities.get("late")!, { x: 1.5, z: 1.5 });
  Object.assign(session.game.entities.get("gryla")!, { x: 1.5, z: 1.5 });
  Object.assign(session.game.entities.get("player")!, { x: 10.5, z: 1.5 });
  Object.assign(session.game.entities.get("npc")!, { x: 7.5, z: 7.5 });
  Object.assign(session.game.entities.get("santa")!, { x: 15.5, z: 7.5 });
  session.update(0, 11999);
  assert.equal(session.game.battles.size, 0);
  session.update(0, 12000);
  assert.equal(session.game.battles.size, 1);
});

test("validates names and colors and admits queued players when a lobby slot opens", () => {
  const session = new GameSession();
  session.connect("admin");
  session.join("admin", { name: "Gryla" });
  assert.match(session.start("admin")!, /one player/);
  for (let i = 0; i < 25; i++) {
    const id = `p${i}`;
    session.connect(id);
    if (i === 0) {
      assert.match(session.join(id, { name: "   ", color: PLAYER_COLORS[0] })!, /Name/);
      assert.match(session.join(id, { name: "Ada", color: "red" })!, /color/);
    }
    session.join(id, { name: `Player ${i}`, color: PLAYER_COLORS[0] });
  }
  assert.equal(session.snapshot("p23", 0).role, "player");
  assert.equal(session.snapshot("p24", 0).role, "waiting");
  session.leave("p1");
  assert.equal(session.snapshot("p24", 0).role, "player");
  const player = session.game.entities.get("p24")!;
  assert.ok(canOccupy(player.x, player.z));
});

test("an abandoned round ends and opens a new lobby", () => {
  const session = new GameSession();
  for (const id of ["admin", "player"]) session.connect(id);
  session.join("admin", { name: "Gryla" });
  session.join("player", { name: "First", color: PLAYER_COLORS[0] });
  session.start("admin");
  session.leave("player");
  assert.equal(session.phase, "lobby");
  assert.equal(session.game.entities.has("player"), false);
});
