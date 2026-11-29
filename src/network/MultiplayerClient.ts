import type {
  AvatarStyleId,
  ClientToServerMessage,
  PlaceId,
  PlayerSnapshot,
  RitualAction,
  ServerToClientMessage,
} from "../types";

export interface MultiplayerCallbacks {
  onStatusChange: (connected: boolean) => void;
  onWelcome: (selfId: string, cairnLayers: number, players: PlayerSnapshot[]) => void;
  onPlayerJoin: (player: PlayerSnapshot) => void;
  onPlayerUpdate: (player: PlayerSnapshot) => void;
  onPlayerLeave: (id: string) => void;
  onCairnUpdate: (cairnLayers: number, byName: string) => void;
  onBellRung: (byName: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private selfId: string | null = null;
  private reconnectTimer: number | null = null;
  private callbacks: MultiplayerCallbacks;
  private latestJoinPayload: Extract<ClientToServerMessage, { type: "join" }> | null = null;
  private disposed = false;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  public connect(initialJoin: Extract<ClientToServerMessage, { type: "join" }>): void {
    this.latestJoinPayload = initialJoin;
    this.openSocket();
  }

  private resolveWsUrl(): string | null {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl) return envUrl;
    if (!import.meta.env.DEV) {
      // Static hosting (e.g. GitHub Pages) without a WebSocket backend
      return null;
    }
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}/ws`;
  }

  private openSocket(): void {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = this.resolveWsUrl();
    if (!url) {
      this.callbacks.onStatusChange(false);
      return;
    }
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.callbacks.onStatusChange(true);
      if (this.latestJoinPayload) {
        this.send(this.latestJoinPayload);
      }
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
        switch (msg.type) {
          case "welcome":
            this.selfId = msg.id;
            this.callbacks.onWelcome(msg.id, msg.cairnLayers, msg.players);
            break;
          case "player_join":
            if (msg.player.id !== this.selfId) {
              this.callbacks.onPlayerJoin(msg.player);
            }
            break;
          case "player_update":
            if (msg.player.id !== this.selfId) {
              this.callbacks.onPlayerUpdate(msg.player);
            }
            break;
          case "player_leave":
            if (msg.id !== this.selfId) {
              this.callbacks.onPlayerLeave(msg.id);
            }
            break;
          case "cairn_update":
            this.callbacks.onCairnUpdate(msg.cairnLayers, msg.byName);
            break;
          case "bell_rung":
            this.callbacks.onBellRung(msg.byName);
            break;
        }
      } catch {
        // Ignore malformed server frames
      }
    });

    ws.addEventListener("close", () => {
      this.callbacks.onStatusChange(false);
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 3000);
      }
    });

    ws.addEventListener("error", () => {
      ws.close();
    });
  }

  public sendState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    action: RitualAction;
    place: PlaceId;
    merit: number;
  }): void {
    this.send({ type: "state", ...state });
  }

  public sendProfile(name: string, avatarStyle: AvatarStyleId): void {
    if (this.latestJoinPayload) {
      this.latestJoinPayload.name = name;
      this.latestJoinPayload.avatarStyle = avatarStyle;
    }
    this.send({ type: "profile", name, avatarStyle });
  }

  public sendStackStone(): void {
    this.send({ type: "stack_stone" });
  }

  public sendRingBell(): void {
    this.send({ type: "ring_bell" });
  }

  private send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
