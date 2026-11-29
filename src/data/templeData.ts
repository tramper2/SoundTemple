import type { AvatarStyle, PlaceInfo, SoundChannel } from "../types";

const ADJECTIVES = [
  "물소리 듣는",
  "솔바람 품은",
  "새벽 안개 속",
  "달빛 머금은",
  "풍경 아래",
  "차향기 깃든",
  "고요히 앉은",
  "단풍길 걷는",
  "연등 밝히는",
  "산새 벗 삼은",
  "별빛 바라보는",
  "빗소리 즐기는",
];

const NOUNS = [
  "석탑",
  "연꽃",
  "소나무",
  "산새",
  "목탁",
  "구름",
  "다완",
  "풍경",
  "대나무",
  "돌탑",
  "행자",
  "초승달",
];

export function generateDharmaName(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adj} ${noun}`;
}

export const AVATAR_STYLES: AvatarStyle[] = [
  {
    id: "short_jeogori",
    label: "짧은 저고리",
    icon: "🧘",
    robeColor: 0x7c746e,
    accentColor: 0x5c3c2e,
    hairStyle: "shaved",
    longRobe: false,
  },
  {
    id: "long_jangsam",
    label: "긴 장삼",
    icon: "🪷",
    robeColor: 0x5f6569,
    accentColor: 0x9b6b3e,
    hairStyle: "shaved",
    longRobe: true,
  },
  {
    id: "satgat",
    label: "삿갓 행자",
    icon: "👒",
    robeColor: 0x6f685a,
    accentColor: 0xc29b61,
    hairStyle: "satgat",
    longRobe: true,
  },
  {
    id: "braid",
    label: "땋은 머리",
    icon: "🌿",
    robeColor: 0x786c63,
    accentColor: 0x8f5646,
    hairStyle: "braid",
    longRobe: false,
  },
  {
    id: "chignon",
    label: "쪽머리",
    icon: "🍵",
    robeColor: 0x67706a,
    accentColor: 0xb68b57,
    hairStyle: "chignon",
    longRobe: true,
  },
  {
    id: "tied",
    label: "묶은 머리",
    icon: "🌙",
    robeColor: 0x596270,
    accentColor: 0xc5a268,
    hairStyle: "tied",
    longRobe: false,
  },
];

export const PLACES: PlaceInfo[] = [
  {
    id: "iljumun",
    name: "일주문 숲길",
    description: "속세의 걸음을 늦추고 물소리와 함께 들어서는 산사 어귀",
    spawn: [0, 0, 26],
    lookAt: [0, 2, 12],
    radius: 14,
  },
  {
    id: "courtyard",
    name: "대웅전 앞마당",
    description: "하늘의 소원 연등과 천년 석탑, 범종 소리가 어우러진 마당",
    spawn: [0, 0, 4],
    lookAt: [0, 3, -12],
    radius: 16,
  },
  {
    id: "hall",
    name: "대웅전 법당",
    description: "말없이 나란히 앉아 절과 염주, 사경으로 내면을 비우는 성소",
    spawn: [0, 0.9, -14.5],
    lookAt: [0, 2.5, -24],
    radius: 10,
  },
  {
    id: "teahouse",
    name: "후원 다실",
    description: "댓바람과 차 향기 속에서 고요히 마음을 나누는 다실",
    spawn: [19, 0.25, -4],
    lookAt: [22, 1.5, -10],
    radius: 10,
  },
  {
    id: "study",
    name: "정진당",
    description: "나란히 앉아 저마다 집중 정진하는 숲속 별채",
    spawn: [-19, 0.25, -4],
    lookAt: [-22, 1.5, -10],
    radius: 10,
  },
];

export const SOUND_CHANNELS: SoundChannel[] = [
  { id: "stream", label: "계곡 물소리", icon: "💧", defaultVolume: 0.45 },
  { id: "wind", label: "솔바람", icon: "🍃", defaultVolume: 0.35 },
  { id: "birds", label: "산새 · 풀벌레", icon: "🐦", defaultVolume: 0.3 },
  { id: "chime", label: "처마 풍경", icon: "🎐", defaultVolume: 0.38 },
  { id: "rain", label: "산사 빗소리", icon: "🌧️", defaultVolume: 0.0 },
];

export const AUTOWALK_WAYPOINTS: Array<[number, number]> = [
  [0, 24],
  [0, 12],
  [7, 4],
  [17, -1],
  [16, -9],
  [6, -9],
  [0, -4],
  [-8, -7],
  [-17, -3],
  [-15, 6],
  [-6, 13],
  [0, 20],
];
