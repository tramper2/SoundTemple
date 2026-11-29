export type PlaceId = "iljumun" | "courtyard" | "hall" | "teahouse" | "study";

export type TimePreset = "realtime" | "dawn" | "noon" | "sunset" | "night";

export type WeatherPreset = "clear" | "rain" | "snow";

export type CameraMode = "third" | "first";

export type AvatarStyleId =
  | "short_jeogori"
  | "long_jangsam"
  | "satgat"
  | "braid"
  | "chignon"
  | "tied";

export type RitualAction =
  | "idle"
  | "walk"
  | "run"
  | "bow"
  | "prostrate"
  | "meditate"
  | "incense"
  | "moktak"
  | "beads"
  | "stone";

export interface AvatarStyle {
  id: AvatarStyleId;
  label: string;
  icon: string;
  robeColor: number;
  accentColor: number;
  hairStyle: "shaved" | "satgat" | "braid" | "chignon" | "tied";
  longRobe: boolean;
}

export interface PlaceInfo {
  id: PlaceId;
  name: string;
  description: string;
  spawn: [number, number, number];
  lookAt: [number, number, number];
  radius: number;
}

export interface SoundChannel {
  id: "stream" | "wind" | "birds" | "rain" | "chime";
  label: string;
  icon: string;
  defaultVolume: number;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  avatarStyle: AvatarStyleId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  action: RitualAction;
  place: PlaceId;
  merit: number;
  isNpc?: boolean;
}

export interface InteractiveSpot {
  id: "cairn" | "bell" | "incense" | "cushion";
  label: string;
  x: number;
  z: number;
  radius: number;
}

export type ClientToServerMessage =
  | {
      type: "join";
      name: string;
      avatarStyle: AvatarStyleId;
      x: number;
      y: number;
      z: number;
      yaw: number;
      place: PlaceId;
    }
  | {
      type: "state";
      x: number;
      y: number;
      z: number;
      yaw: number;
      action: RitualAction;
      place: PlaceId;
      merit: number;
    }
  | {
      type: "profile";
      name: string;
      avatarStyle: AvatarStyleId;
    }
  | {
      type: "stack_stone";
    }
  | {
      type: "ring_bell";
    };

export type ServerToClientMessage =
  | {
      type: "welcome";
      id: string;
      cairnLayers: number;
      players: PlayerSnapshot[];
    }
  | {
      type: "player_join";
      player: PlayerSnapshot;
    }
  | {
      type: "player_update";
      player: PlayerSnapshot;
    }
  | {
      type: "player_leave";
      id: string;
    }
  | {
      type: "cairn_update";
      cairnLayers: number;
      byName: string;
    }
  | {
      type: "bell_rung";
      byName: string;
    };
