import { Server, Room } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { Game } from "./game.ts";

class MazeRoom extends Room {
  maxClients = 4;
  private game = new Game();
  private roundLocked = false;

  onCreate(): void {
    this.onMessage("move", (client, input: unknown) => this.game.setInput(client.sessionId, input, Date.now()));
    this.onMessage("interact", (client) => this.game.interact(client.sessionId));
    this.onMessage("battle-choice", (client, value: unknown) => {
      if (!value || typeof value !== "object" || !("action" in value) || !("round" in value)) {
        client.send("battle-error", "Invalid battle choice.");
        return;
      }
      const error = this.game.chooseAction(client.sessionId, value.action, value.round, Date.now());
      if (error) client.send("battle-error", error);
    });
    this.setSimulationInterval((delta) => {
      const now = Date.now();
      this.game.update(delta / 1000, now);
      if (this.game.result && !this.roundLocked) {
        this.roundLocked = true;
        void this.lock().catch((error: unknown) => console.error("Could not lock finished room:", error));
      }
      this.broadcast("snapshot", this.game.snapshot(now));
      for (const notice of this.game.takeNotices()) {
        for (const client of this.clients) {
          if (notice.recipients.includes(client.sessionId)) client.send("notice", notice.text);
        }
      }
    }, 100);
  }

  onJoin(client: { sessionId: string }): void {
    this.game.addPlayer(client.sessionId);
  }

  onLeave(client: { sessionId: string }): void {
    this.game.removePlayer(client.sessionId);
  }
}

const port = Number(process.env.PORT ?? 2567);
const server = new Server({ transport: new WebSocketTransport() });
server.define("maze", MazeRoom);
server.listen(port).then(() => console.log(`Game server listening on port ${port}`)).catch((error: unknown) => {
  console.error("Could not start game server:", error);
  process.exitCode = 1;
});
