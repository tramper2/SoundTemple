import { WebSocketServer, WebSocket } from "ws";
import type {
  ClientToServerMessage,
  PlayerSnapshot,
  ServerToClientMessage,
} from "../src/types";

const PORT = Number(process.env.WS_PORT || 3001);

const wss = new WebSocketServer({ port: PORT });
const players = new Map<string, PlayerSnapshot>();
const sockets = new Map<string, WebSocket>();
let cairnLayers = 16;
let nextId = 1;

function sendJson(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(msg: ServerToClientMessage, excludeId?: string): void {
  const payload = JSON.stringify(msg);
  for (const [id, ws] of sockets.entries()) {
    if (id === excludeId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

wss.on("connection", (ws) => {
  const id = `p-${nextId++}`;
  sockets.set(id, ws);

  ws.on("message", (raw) => {
    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientToServerMessage;
    } catch {
      return;
    }

    if (msg.type === "join") {
      const snapshot: PlayerSnapshot = {
        id,
        name: String(msg.name || "산사 도반").slice(0, 20),
        avatarStyle: msg.avatarStyle || "short_jeogori",
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 26,
        yaw: Number(msg.yaw) || Math.PI,
        action: "idle",
        place: msg.place || "iljumun",
        merit: 0,
      };
      players.set(id, snapshot);

      sendJson(ws, {
        type: "welcome",
        id,
        cairnLayers,
        players: [...players.values()],
      });

      broadcast({ type: "player_join", player: snapshot }, id);
      console.log(`[WS] + ${snapshot.name} (${id}) joined. Online: ${players.size}`);
      return;
    }

    const current = players.get(id);
    if (!current) return;

    if (msg.type === "state") {
      current.x = Number(msg.x) || 0;
      current.y = Number(msg.y) || 0;
      current.z = Number(msg.z) || 0;
      current.yaw = Number(msg.yaw) || 0;
      current.action = msg.action || "idle";
      current.place = msg.place || "iljumun";
      current.merit = Number(msg.merit) || 0;
      broadcast({ type: "player_update", player: current }, id);
    } else if (msg.type === "profile") {
      current.name = String(msg.name || current.name).slice(0, 20);
      current.avatarStyle = msg.avatarStyle || current.avatarStyle;
      broadcast({ type: "player_update", player: current }, id);
    } else if (msg.type === "stack_stone") {
      cairnLayers = cairnLayers >= 36 ? 12 : cairnLayers + 1;
      broadcast({
        type: "cairn_update",
        cairnLayers,
        byName: current.name,
      });
    } else if (msg.type === "ring_bell") {
      broadcast({
        type: "bell_rung",
        byName: current.name,
      });
    }
  });

  ws.on("close", () => {
    const leaving = players.get(id);
    sockets.delete(id);
    players.delete(id);
    if (leaving) {
      broadcast({ type: "player_leave", id });
      console.log(`[WS] - ${leaving.name} (${id}) left. Online: ${players.size}`);
    }
  });
});

console.log(`[SoundTemple WS] Presence server listening on ws://localhost:${PORT}`);
