import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { matchMaker, Server, Room } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { GameSession } from "./session.ts";

class MazeRoom extends Room {
  maxClients = 64;
  autoDispose = false;
  private session = new GameSession();

  onCreate(): void {
    this.onMessage("join", (client, value: unknown) => {
      const error = this.session.join(client.sessionId, value);
      if (error) client.send("join-error", error);
    });
    this.onMessage("start", (client) => {
      const error = this.session.start(client.sessionId);
      if (error) client.send("notice", error);
    });
    this.onMessage("move", (client, input: unknown) => {
      if (this.session.phase === "running") this.session.game.setInput(client.sessionId, input, Date.now());
    });
    this.onMessage("interact", (client) => {
      if (this.session.phase === "running") this.session.game.interact(client.sessionId);
    });
    this.onMessage("throw", (client, direction: unknown) => {
      if (this.session.phase === "running") this.session.game.throwItem(client.sessionId, Date.now(), direction);
    });
    this.onMessage("gift-choice", (client, value: unknown) => {
      if (this.session.phase !== "running") return;
      const error = this.session.game.chooseGift(client.sessionId, value, Date.now());
      if (error) client.send("notice", error);
    });
    this.onMessage("battle-choice", (client, value: unknown) => {
      if (this.session.phase !== "running") return;
      if (!value || typeof value !== "object" || !("action" in value) || !("round" in value)) {
        client.send("battle-error", "Invalid battle choice.");
        return;
      }
      const error = this.session.game.chooseAction(client.sessionId, value.action, value.round, Date.now());
      if (error) client.send("battle-error", error);
    });
    this.setSimulationInterval((delta) => {
      const now = Date.now();
      this.session.update(delta / 1000, now);
      for (const client of this.clients) client.send("snapshot", this.session.snapshot(client.sessionId, now));
      for (const notice of this.session.game.takeNotices()) {
        for (const client of this.clients) {
          if (notice.channel === "battle-log") {
            if (this.session.isAdmin(client.sessionId)) client.send("battle-log", notice.text);
          } else if (notice.recipients.includes(client.sessionId)) {
            client.send("notice", notice.text);
          }
        }
      }
    }, 100);
  }

  onJoin(client: { sessionId: string }): void {
    this.session.connect(client.sessionId);
  }

  onLeave(client: { sessionId: string }): void {
    this.session.leave(client.sessionId);
  }
}

const dist = resolve("dist");
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};
const httpServer = createServer((request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end("Method not allowed");
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
  } catch {
    response.writeHead(400).end("Invalid URL");
    return;
  }
  const file = resolve(dist, `.${pathname === "/" ? "/index.html" : pathname}`);
  if (!file.startsWith(`${dist}${sep}`)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  void stat(file).then((info) => {
    if (!info.isFile()) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, { "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream" });
    if (request.method === "HEAD") response.end();
    else {
      const stream = createReadStream(file);
      stream.on("error", (error) => {
        console.error("Could not read client file:", error);
        response.destroy(error);
      });
      stream.pipe(response);
    }
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT" && error.code !== "ENOTDIR") console.error("Could not serve client file:", error);
    response.writeHead(error.code === "ENOENT" || error.code === "ENOTDIR" ? 404 : 500).end("Client file unavailable");
  });
});

const port = Number(process.env.PORT ?? 2567);
const server = new Server({ transport: new WebSocketTransport({ server: httpServer }) });
server.define("maze", MazeRoom);
server.listen(port, "0.0.0.0").then(async () => {
  await matchMaker.createRoom("maze", {});
  console.log(`Game available on port ${port}`);
}).catch((error: unknown) => {
  console.error("Could not start game server:", error);
  process.exitCode = 1;
});
