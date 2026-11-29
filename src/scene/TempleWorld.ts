import * as THREE from "three";
import { AUTOWALK_WAYPOINTS, PLACES } from "../data/templeData";
import type {
  AvatarStyleId,
  CameraMode,
  InteractiveSpot,
  PlaceId,
  PlayerSnapshot,
  RitualAction,
  TimePreset,
  WeatherPreset,
} from "../types";
import { AvatarMesh } from "./AvatarMesh";
import { tryReplaceWithGlb } from "./ModelLoader";

interface RemoteAvatarState {
  mesh: AvatarMesh;
  targetPos: THREE.Vector3;
  targetYaw: number;
  snapshot: PlayerSnapshot;
}

export interface WorldCallbacks {
  onPlaceChange: (place: PlaceId) => void;
  onNearSpotChange: (spot: InteractiveSpot | null) => void;
  onLocalStateTick: (state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    action: RitualAction;
    place: PlaceId;
  }) => void;
}

export class TempleWorld {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private rafId = 0;

  // Lighting & Atmosphere
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private lanternLights: THREE.PointLight[] = [];
  private starField!: THREE.Points;
  private weatherParticles!: THREE.Points;
  private weatherVelocities: Float32Array = new Float32Array(0);
  private fireflies!: THREE.Points;
  private smokeParticles: Array<{ mesh: THREE.Mesh; phase: number; baseX: number; baseZ: number }> = [];
  private floatingLanterns: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  private templeBellPivot!: THREE.Group;
  private bellSwingAmp = 0;
  private bellSwingPhase = 0;

  // Interactive Cairn
  private cairnGroup = new THREE.Group();
  private cairnLayers = 16;
  private interactiveSpots: InteractiveSpot[] = [
    { id: "cairn", label: "돌 얹기", x: 3.1, z: 21.8, radius: 3.4 },
    { id: "bell", label: "범종 울리기", x: -11.5, z: -2.0, radius: 4.0 },
    { id: "incense", label: "헌향하기", x: 0, z: -8.2, radius: 3.4 },
    { id: "cushion", label: "법당 좌복에 앉기", x: 0, z: -15.5, radius: 3.8 },
  ];

  // Ground & Click marker
  private groundMesh!: THREE.Mesh;
  private clickMarker!: THREE.Mesh;
  private clickMarkerLife = 0;

  // Player & Controls
  private localAvatar: AvatarMesh;
  private playerPos = new THREE.Vector3(0, 0, 26);
  private playerYaw = Math.PI;
  private moveTarget: THREE.Vector3 | null = null;
  private keys = new Set<string>();
  private isRunning = false;
  private autoWalk = false;
  private autoWalkIdx = 0;
  private currentPlace: PlaceId = "iljumun";
  private nearSpot: InteractiveSpot | null = null;
  private ritualTimeout = 0;

  // Camera orbit
  private cameraMode: CameraMode = "third";
  private camYaw = 0;
  private camPitch = 0.28;
  private camDist = 8.8;
  private isDragging = false;
  private dragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private raycaster = new THREE.Raycaster();

  // Remote players & NPCs
  private remotes = new Map<string, RemoteAvatarState>();
  private npcs: Array<{ mesh: AvatarMesh; home: THREE.Vector3; phase: number }> = [];

  // Environment settings
  private timePreset: TimePreset = "realtime";
  private weatherPreset: WeatherPreset = "clear";
  private netSyncAccum = 0;
  private callbacks: WorldCallbacks;

  constructor(
    container: HTMLElement,
    playerName: string,
    avatarStyle: AvatarStyleId,
    callbacks: WorldCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1020);
    this.scene.fog = new THREE.FogExp2(0x0c1020, 0.015);

    this.camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / container.clientHeight,
      0.1,
      240,
    );

    this.hemiLight = new THREE.HemisphereLight(0x88a4d4, 0x26201a, 0.65);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffdfaa, 1.05);
    this.sunLight.position.set(24, 38, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 120;
    const d = 42;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);

    this.buildTerrainAndPaths();
    this.buildIljumunGate();
    this.buildDaeungjeonHall();
    this.buildCourtyardFeatures();
    this.buildBellPavilion();
    this.buildSidePavilions();
    this.buildForestAndMountains();
    this.buildSkyAndParticles();
    this.buildNpcCompanions();

    // Local Player
    this.localAvatar = new AvatarMesh(playerName, avatarStyle, false);
    this.localAvatar.root.position.copy(this.playerPos);
    this.localAvatar.root.rotation.y = this.playerYaw;
    this.scene.add(this.localAvatar.root);

    this.applyEnvironment();
    this.bindEvents();
    this.animate();
  }

  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public setLocalProfile(name: string, style: AvatarStyleId): void {
    this.localAvatar.setProfile(name, style);
  }

  public setTimePreset(preset: TimePreset): void {
    this.timePreset = preset;
    this.applyEnvironment();
  }

  public setWeatherPreset(preset: WeatherPreset): void {
    this.weatherPreset = preset;
    this.rebuildWeatherParticles();
    this.applyEnvironment();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.localAvatar.root.visible = mode === "third";
  }

  public toggleRun(): boolean {
    this.isRunning = !this.isRunning;
    return this.isRunning;
  }

  public toggleAutoWalk(): boolean {
    this.autoWalk = !this.autoWalk;
    if (this.autoWalk) {
      this.moveTarget = null;
      this.localAvatar.setAction("walk");
    } else {
      this.localAvatar.setAction("idle");
    }
    return this.autoWalk;
  }

  public teleportTo(placeId: PlaceId): void {
    const place = PLACES.find((p) => p.id === placeId);
    if (!place) return;
    this.autoWalk = false;
    this.moveTarget = null;
    this.playerPos.set(place.spawn[0], place.spawn[1], place.spawn[2]);
    const dx = place.lookAt[0] - place.spawn[0];
    const dz = place.lookAt[2] - place.spawn[2];
    this.playerYaw = Math.atan2(dx, dz);
    this.camYaw = this.playerYaw + Math.PI;
    this.localAvatar.setAction("idle");
    this.currentPlace = placeId;
    this.callbacks.onPlaceChange(placeId);
  }

  public performRitual(action: RitualAction): void {
    this.autoWalk = false;
    this.moveTarget = null;
    this.localAvatar.setAction(action);

    if (action === "meditate") {
      this.ritualTimeout = 0; // stays seated until player moves
    } else {
      this.ritualTimeout = action === "prostrate" ? 3.1 : 1.9;
    }
  }

  public setCairnLayers(layers: number): void {
    this.cairnLayers = Math.max(1, Math.min(40, layers));
    this.rebuildCairn();
  }

  public triggerBellSwing(): void {
    this.bellSwingAmp = 0.28;
    this.bellSwingPhase = 0;
  }

  public getNearSpot(): InteractiveSpot | null {
    return this.nearSpot;
  }

  public upsertRemotePlayer(snapshot: PlayerSnapshot): void {
    const existing = this.remotes.get(snapshot.id);
    if (existing) {
      existing.mesh.setProfile(snapshot.name, snapshot.avatarStyle);
      existing.mesh.setAction(snapshot.action);
      existing.targetPos.set(snapshot.x, snapshot.y, snapshot.z);
      existing.targetYaw = snapshot.yaw;
      existing.snapshot = snapshot;
      return;
    }

    const mesh = new AvatarMesh(snapshot.name, snapshot.avatarStyle, false);
    mesh.root.position.set(snapshot.x, snapshot.y, snapshot.z);
    mesh.root.rotation.y = snapshot.yaw;
    mesh.setAction(snapshot.action);
    this.scene.add(mesh.root);

    this.remotes.set(snapshot.id, {
      mesh,
      targetPos: new THREE.Vector3(snapshot.x, snapshot.y, snapshot.z),
      targetYaw: snapshot.yaw,
      snapshot,
    });
  }

  public removeRemotePlayer(id: string): void {
    const existing = this.remotes.get(id);
    if (!existing) return;
    this.scene.remove(existing.mesh.root);
    this.remotes.delete(id);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.renderer.dispose();
  }

  // ==================== WORLD BUILDERS ====================

  private buildTerrainAndPaths(): void {
    // Ground plane
    const groundGeo = new THREE.PlaneGeometry(160, 160, 32, 32);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x3b3328,
      roughness: 0.96,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);

    // Central stone path from Iljumun to Courtyard
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0x625a50,
      roughness: 0.92,
    });
    const mainPath = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.05, 42), pathMat);
    mainPath.position.set(0, 0.025, 10);
    mainPath.receiveShadow = true;
    this.scene.add(mainPath);

    // Courtyard gravel plaza
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(14.5, 14.8, 0.06, 36),
      new THREE.MeshStandardMaterial({ color: 0x6a6154, roughness: 0.95 }),
    );
    plaza.position.set(0, 0.03, -2);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Side stepping stone paths to Teahouse (right) & Study Hall (left)
    for (const dir of [-1, 1]) {
      const sidePath = new THREE.Mesh(new THREE.BoxGeometry(16, 0.05, 2.8), pathMat);
      sidePath.position.set(dir * 14, 0.025, -4);
      sidePath.receiveShadow = true;
      this.scene.add(sidePath);
    }

    // Stream running across near z = 14
    const stream = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 3.6),
      new THREE.MeshStandardMaterial({
        color: 0x22495e,
        roughness: 0.2,
        metalness: 0.35,
      }),
    );
    stream.rotation.x = -Math.PI / 2;
    stream.position.set(0, 0.015, 14.5);
    this.scene.add(stream);

    // Wooden arched bridge over the stream
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5d3d28, roughness: 0.85 });
    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 4.6), woodMat);
    bridgeDeck.position.set(0, 0.22, 14.5);
    bridgeDeck.castShadow = true;
    bridgeDeck.receiveShadow = true;
    this.scene.add(bridgeDeck);

    for (const side of [-2.7, 2.7]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 4.6), woodMat);
      rail.position.set(side, 0.62, 14.5);
      rail.castShadow = true;
      this.scene.add(rail);
    }

    // Click target ground ring
    this.clickMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.42, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf0d28c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
      }),
    );
    this.clickMarker.rotation.x = -Math.PI / 2;
    this.clickMarker.position.y = 0.08;
    this.scene.add(this.clickMarker);
  }

  private buildIljumunGate(): void {
    const gate = new THREE.Group();
    gate.position.set(0, 0, 19.2);

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x7c2d22, roughness: 0.78 });
    const dancheongMat = new THREE.MeshStandardMaterial({ color: 0x266556, roughness: 0.75 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c303a, roughness: 0.85 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8b857c, roughness: 0.92 });

    // Two pillars + stone bases
    for (const x of [-2.7, 2.7]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, 0.65, 12), stoneMat);
      base.position.set(x, 0.32, 0);
      base.castShadow = true;
      gate.add(base);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 4.2, 16), pillarMat);
      pillar.position.set(x, 2.7, 0);
      pillar.castShadow = true;
      gate.add(pillar);
    }

    // Dancheong crossbeam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.65, 1.1), dancheongMat);
    beam.position.set(0, 4.6, 0);
    beam.castShadow = true;
    gate.add(beam);

    // Curved Korean tiled roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.1, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.25, 0.85, 0.72);
    roof.position.set(0, 5.7, 0);
    roof.castShadow = true;
    gate.add(roof);

    // Signboard ("시뮬레이션")
    const signCanvas = document.createElement("canvas");
    signCanvas.width = 512;
    signCanvas.height = 160;
    const ctx = signCanvas.getContext("2d")!;
    ctx.fillStyle = "#2b1912";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#d9ad5b";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = "#f4d78e";
    ctx.font = "700 64px 'Gowun Batang', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("시뮬레이션", 256, 84);

    const signTex = new THREE.CanvasTexture(signCanvas);
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.82, 0.14),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 }),
    );
    signBoard.position.set(0, 4.18, 0.56);
    gate.add(signBoard);

    this.scene.add(gate);
    void tryReplaceWithGlb(gate, { url: "/models/iljumun.glb", targetHeight: 6.8 });

    // Stone lanterns flanking the forest path & gate
    this.addStoneLantern(-3.8, 22.8);
    this.addStoneLantern(3.8, 22.8);
    this.addStoneLantern(-4.2, 10.5);
    this.addStoneLantern(4.2, 10.5);
    this.addStoneLantern(-4.6, -7.2);
    this.addStoneLantern(4.6, -7.2);

    // Wish Stone Cairn near Iljumun
    this.cairnGroup.position.set(3.1, 0, 21.8);
    this.scene.add(this.cairnGroup);
    this.rebuildCairn();

    // Glowing ring around interactive cairn
    const cairnRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.05, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf0d28c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      }),
    );
    cairnRing.rotation.x = -Math.PI / 2;
    cairnRing.position.set(3.1, 0.05, 21.8);
    this.scene.add(cairnRing);
  }

  private rebuildCairn(): void {
    while (this.cairnGroup.children.length > 0) {
      this.cairnGroup.remove(this.cairnGroup.children[0]);
    }
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6f6c66, roughness: 0.94 });
    let y = 0.09;
    for (let i = 0; i < this.cairnLayers; i++) {
      const t = i / Math.max(1, this.cairnLayers);
      const radius = 0.42 - t * 0.24;
      const height = 0.14 - t * 0.04;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius, height, 10), stoneMat);
      stone.position.set(Math.sin(i * 1.7) * 0.03, y, Math.cos(i * 2.1) * 0.03);
      stone.rotation.y = i * 0.7;
      stone.castShadow = true;
      stone.receiveShadow = true;
      this.cairnGroup.add(stone);
      y += height * 0.92;
    }
  }

  private buildDaeungjeonHall(): void {
    const hall = new THREE.Group();
    hall.position.set(0, 0, -18.5);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.9 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dac5, roughness: 0.85 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x822e23, roughness: 0.75 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x262a34, roughness: 0.82 });
    const dancheongMat = new THREE.MeshStandardMaterial({ color: 0x266556, roughness: 0.75 });

    // Stone platform
    const platform = new THREE.Mesh(new THREE.BoxGeometry(17, 0.9, 11), stoneMat);
    platform.position.y = 0.45;
    platform.receiveShadow = true;
    hall.add(platform);

    // Front stairs
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, 1.0), stoneMat);
      step.position.set(0, 0.15 + s * 0.3, 6.2 - s * 0.65);
      step.receiveShadow = true;
      hall.add(step);
    }

    // Hall walls
    const body = new THREE.Mesh(new THREE.BoxGeometry(14.6, 5.2, 8.6), wallMat);
    body.position.set(0, 3.5, -0.4);
    body.castShadow = true;
    body.receiveShadow = true;
    hall.add(body);

    // Front crimson pillars
    for (const x of [-6.8, -3.4, 0, 3.4, 6.8]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.29, 5.2, 12), pillarMat);
      pillar.position.set(x, 3.5, 4.1);
      pillar.castShadow = true;
      hall.add(pillar);
    }

    // Dancheong frieze
    const frieze = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.7, 9.6), dancheongMat);
    frieze.position.set(0, 6.1, -0.2);
    hall.add(frieze);

    // Double-eave hip roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(13.2, 3.8, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.25, 0.9, 0.88);
    roof.position.set(0, 8.1, -0.2);
    roof.castShadow = true;
    hall.add(roof);

    // Warm golden sanctuary glow inside doorway
    const doorGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.6),
      new THREE.MeshBasicMaterial({ color: 0xffd584, transparent: true, opacity: 0.72 }),
    );
    doorGlow.position.set(0, 2.8, 3.92);
    hall.add(doorGlow);

    const sanctuaryLight = new THREE.PointLight(0xffc971, 2.2, 16);
    sanctuaryLight.position.set(0, 3.4, 4.8);
    hall.add(sanctuaryLight);
    this.lanternLights.push(sanctuaryLight);

    // Meditation cushions on front veranda
    for (const x of [-2.2, 0, 2.2]) {
      const cushion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.6, 0.14, 18),
        new THREE.MeshStandardMaterial({ color: 0x8b4634, roughness: 0.9 }),
      );
      cushion.position.set(x, 0.97, 3.0);
      cushion.receiveShadow = true;
      hall.add(cushion);
    }

    this.scene.add(hall);
    void tryReplaceWithGlb(hall, { url: "/models/daeungjeon.glb", targetHeight: 9.5 });
  }

  private buildCourtyardFeatures(): void {
    // 3-Story Stone Pagoda (삼층석탑)
    const pagoda = new THREE.Group();
    pagoda.position.set(0, 0, -2.5);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x999287, roughness: 0.9 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 2.6), stoneMat);
    base.position.y = 0.45;
    base.castShadow = true;
    pagoda.add(base);

    let curY = 0.9;
    for (let i = 0; i < 3; i++) {
      const w = 1.75 - i * 0.36;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 0.85 - i * 0.1, w * 0.65), stoneMat);
      body.position.y = curY + (0.85 - i * 0.1) / 2;
      body.castShadow = true;
      pagoda.add(body);
      curY += 0.85 - i * 0.1;

      const eave = new THREE.Mesh(new THREE.ConeGeometry(w, 0.42, 4), stoneMat);
      eave.rotation.y = Math.PI / 4;
      eave.position.y = curY + 0.18;
      eave.castShadow = true;
      pagoda.add(eave);
      curY += 0.32;
    }

    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.9, 8), stoneMat);
    finial.position.y = curY + 0.45;
    pagoda.add(finial);
    this.scene.add(pagoda);
    void tryReplaceWithGlb(pagoda, {
      url: "/models/pagoda.glb",
      targetHeight: 6.2,
      rotationX: -Math.PI / 2,
    });

    // Bronze Incense Burner (향로) at (0, 0, -8.2)
    const burner = new THREE.Group();
    burner.position.set(0, 0, -8.2);
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0x4d4337,
      metalness: 0.6,
      roughness: 0.42,
    });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.85, 16), bronzeMat);
    ped.position.y = 0.42;
    ped.castShadow = true;
    burner.add(ped);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.48, 0.48, 18), bronzeMat);
    bowl.position.y = 1.02;
    bowl.castShadow = true;
    burner.add(bowl);

    // Rising smoke particles
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xe6e0d5,
      transparent: true,
      opacity: 0.25,
    });
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), smokeMat);
      p.position.set(0, 1.3 + i * 0.3, -8.2);
      this.scene.add(p);
      this.smokeParticles.push({ mesh: p, phase: i * 0.8, baseX: 0, baseZ: -8.2 });
    }
    this.scene.add(burner);
    void tryReplaceWithGlb(burner, { url: "/models/incense.glb", targetHeight: 1.3 });

    // Floating Lotus Wish Lanterns across Courtyard
    const lanternColors = [0xffa6b8, 0xffdf80, 0xffb76b, 0xffe8c2, 0xf2a6ff];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const r = 5.5 + (i % 3) * 3.1;
      const x = Math.cos(angle) * r;
      const z = -2.2 + Math.sin(angle) * r;
      const baseY = 5.2 + (i % 4) * 0.6;
      const color = lanternColors[i % lanternColors.length];

      const group = new THREE.Group();
      group.position.set(x, baseY, z);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 10),
        new THREE.MeshBasicMaterial({ color }),
      );
      group.add(bulb);
      const tassel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.04, 0.45, 6),
        new THREE.MeshBasicMaterial({ color: 0xe8b95b }),
      );
      tassel.position.y = -0.45;
      group.add(tassel);

      this.scene.add(group);
      this.floatingLanterns.push({ group, baseY, phase: i * 0.65 });
    }
  }

  private buildBellPavilion(): void {
    const pav = new THREE.Group();
    pav.position.set(-11.5, 0, -2.0);

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x7c2d22, roughness: 0.78 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.84 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x868077, roughness: 0.9 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.5, 5.6), stoneMat);
    base.position.y = 0.25;
    base.receiveShadow = true;
    pav.add(base);

    for (const [x, z] of [
      [-2.2, -2.2],
      [2.2, -2.2],
      [-2.2, 2.2],
      [2.2, 2.2],
    ]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 4.1, 12), pillarMat);
      p.position.set(x, 2.5, z);
      p.castShadow = true;
      pav.add(p);
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.2, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 5.4;
    roof.castShadow = true;
    pav.add(roof);

    // Bronze Temple Bell (범종) hanging from top
    this.templeBellPivot = new THREE.Group();
    this.templeBellPivot.position.set(0, 4.2, 0);
    const bellMat = new THREE.MeshStandardMaterial({
      color: 0x5c513d,
      metalness: 0.68,
      roughness: 0.36,
    });
    const bellBody = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.88, 1.9, 20), bellMat);
    bellBody.position.y = -1.35;
    bellBody.castShadow = true;
    this.templeBellPivot.add(bellBody);
    pav.add(this.templeBellPivot);
    void tryReplaceWithGlb(this.templeBellPivot, { url: "/models/bell.glb", targetHeight: 1.9 });

    const bellLight = new THREE.PointLight(0xffc974, 1.4, 10);
    bellLight.position.set(0, 3.6, 0);
    pav.add(bellLight);
    this.lanternLights.push(bellLight);

    this.scene.add(pav);
  }

  private buildSidePavilions(): void {
    // Right: 후원 다실 (Teahouse) at (22, 0, -6)
    const teahouse = this.buildSimplePavilion(22, -6, 0xc9b492, "茶室");
    void tryReplaceWithGlb(teahouse, { url: "/models/teahouse.glb", targetHeight: 5.8 });
    // Left: 정진당 (Study Hall) at (-22, 0, -6)
    const study = this.buildSimplePavilion(-22, -6, 0xd4c8b2, "精進堂");
    void tryReplaceWithGlb(study, { url: "/models/study.glb", targetHeight: 5.8 });
  }

  private buildSimplePavilion(x: number, z: number, wallColor: number, title: string): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 0.45, 7.5),
      new THREE.MeshStandardMaterial({ color: 0x7a7369, roughness: 0.9 }),
    );
    base.position.y = 0.22;
    base.receiveShadow = true;
    g.add(base);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 3.4, 5.8),
      new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.84 }),
    );
    body.position.y = 2.15;
    body.castShadow = true;
    g.add(body);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(6.6, 2.3, 4),
      new THREE.MeshStandardMaterial({ color: 0x2c313b, roughness: 0.85 }),
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 4.9;
    roof.castShadow = true;
    g.add(roof);

    // Warm window glow
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.6),
      new THREE.MeshBasicMaterial({ color: 0xffd584, transparent: true, opacity: 0.8 }),
    );
    win.position.set(0, 2.2, 2.92);
    g.add(win);

    const light = new THREE.PointLight(0xffc970, 1.8, 12);
    light.position.set(0, 2.8, 4.1);
    g.add(light);
    this.lanternLights.push(light);

    // Small nameplate
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#2b1912";
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = "#f0d28c";
    ctx.font = "700 44px 'Gowun Batang', serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 128, 50);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.62, 0.1),
      new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c) }),
    );
    sign.position.set(0, 3.65, 2.98);
    g.add(sign);

    this.scene.add(g);
    return g;
  }

  private addStoneLantern(x: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const visualGroup = new THREE.Group();
    g.add(visualGroup);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8f897f, roughness: 0.9 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.32, 8), stoneMat);
    base.position.y = 0.16;
    visualGroup.add(base);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.1, 8), stoneMat);
    post.position.y = 0.85;
    post.castShadow = true;
    visualGroup.add(post);

    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.42),
      new THREE.MeshBasicMaterial({ color: 0xffdf99 }),
    );
    lamp.position.y = 1.56;
    visualGroup.add(lamp);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.35, 6), stoneMat);
    cap.position.y = 1.92;
    visualGroup.add(cap);

    const light = new THREE.PointLight(0xffb85c, 2.2, 11);
    light.position.set(0, 1.6, 0);
    g.add(light);
    this.lanternLights.push(light);

    this.scene.add(g);
    void tryReplaceWithGlb(visualGroup, { url: "/models/lantern.glb", targetHeight: 2.1 });
  }

  private buildForestAndMountains(): void {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3525, roughness: 0.94 });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x1f3f2b, roughness: 0.9 });
    const mapleColors = [0xb94127, 0xd46a29, 0xc98b2a];

    // Deterministic pseudo-random ring of pine & autumn maple trees
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2 + (i % 3) * 0.12;
      const dist = 24 + (i % 5) * 6.5;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist + 2;

      // Keep front entrance and main pathways clear
      if (Math.abs(x) < 6 && z > 12) continue;
      if (Math.abs(x - 22) < 6 && Math.abs(z + 6) < 6) continue;
      if (Math.abs(x + 22) < 6 && Math.abs(z + 6) < 6) continue;

      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const scale = 0.85 + (i % 4) * 0.25;
      tree.scale.setScalar(scale);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.6, 7), trunkMat);
      trunk.position.y = 1.3;
      trunk.castShadow = true;
      tree.add(trunk);

      if (i % 3 === 0) {
        // Autumn Maple
        const foliageMat = new THREE.MeshStandardMaterial({
          color: mapleColors[i % mapleColors.length],
          roughness: 0.88,
        });
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), foliageMat);
        crown.position.y = 3.5;
        crown.castShadow = true;
        tree.add(crown);
      } else {
        // Pine tree (3 tiers)
        for (let t = 0; t < 3; t++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1 - t * 0.45, 2.2, 8), pineMat);
          cone.position.y = 2.7 + t * 1.35;
          cone.castShadow = true;
          tree.add(cone);
        }
      }

      this.scene.add(tree);
    }

    // Distant mountain silhouettes
    const mtnMat = new THREE.MeshStandardMaterial({ color: 0x18212b, roughness: 1 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.ConeGeometry(26 + (i % 3) * 8, 28 + (i % 4) * 7, 7), mtnMat);
      m.position.set(Math.cos(a) * 82, 12, Math.sin(a) * 82);
      this.scene.add(m);
    }
  }

  private buildSkyAndParticles(): void {
    // Night Starfield
    const starCount = 450;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.42;
      const r = 110;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) + 8;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xfff5dc, size: 0.7, transparent: true, opacity: 0.85 }),
    );
    this.scene.add(this.starField);

    // Gentle Fireflies
    const ffCount = 65;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      ffPos[i * 3] = (Math.random() - 0.5) * 48;
      ffPos[i * 3 + 1] = 0.7 + Math.random() * 4.5;
      ffPos[i * 3 + 2] = (Math.random() - 0.5) * 48;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
    this.fireflies = new THREE.Points(
      ffGeo,
      new THREE.PointsMaterial({
        color: 0xffe48f,
        size: 0.16,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.scene.add(this.fireflies);

    this.rebuildWeatherParticles();
  }

  private rebuildWeatherParticles(): void {
    if (this.weatherParticles) {
      this.scene.remove(this.weatherParticles);
      this.weatherParticles.geometry.dispose();
    }
    const count = this.weatherPreset === "clear" ? 0 : 750;
    const pos = new Float32Array(count * 3);
    this.weatherVelocities = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 24;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
      this.weatherVelocities[i] = this.weatherPreset === "rain" ? 16 + Math.random() * 6 : 1.6 + Math.random() * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: this.weatherPreset === "rain" ? 0xaec8e8 : 0xffffff,
      size: this.weatherPreset === "rain" ? 0.12 : 0.22,
      transparent: true,
      opacity: this.weatherPreset === "rain" ? 0.65 : 0.85,
    });
    this.weatherParticles = new THREE.Points(geo, mat);
    this.scene.add(this.weatherParticles);
  }

  private buildNpcCompanions(): void {
    const npcConfigs: Array<{ name: string; style: AvatarStyleId; x: number; z: number; action: RitualAction }> = [
      { name: "행자", style: "long_jangsam", x: -4.2, z: 2.2, action: "meditate" },
      { name: "동자승", style: "short_jeogori", x: 5.5, z: 16.5, action: "idle" },
      { name: "선사", style: "satgat", x: 19.5, z: -4.2, action: "meditate" },
    ];
    for (const cfg of npcConfigs) {
      const mesh = new AvatarMesh(cfg.name, cfg.style, true);
      mesh.root.position.set(cfg.x, 0, cfg.z);
      mesh.setAction(cfg.action);
      this.scene.add(mesh.root);
      this.npcs.push({ mesh, home: new THREE.Vector3(cfg.x, 0, cfg.z), phase: Math.random() * 6 });
    }
  }

  private resolveEffectiveHour(): number {
    if (this.timePreset === "dawn") return 5;
    if (this.timePreset === "noon") return 13;
    if (this.timePreset === "sunset") return 18;
    if (this.timePreset === "night") return 22;
    // Realtime KST
    const now = new Date();
    const kstHour = (now.getUTCHours() + 9) % 24;
    return kstHour + now.getUTCMinutes() / 60;
  }

  private applyEnvironment(): void {
    const hour = this.resolveEffectiveHour();
    let skyColor = 0x10172b;
    let sunColor = 0xa8c2eb;
    let sunInt = 0.68;
    let hemiInt = 0.72;
    let lanternInt = 3.2;
    let starsOpacity = 0.9;

    if (hour >= 4.5 && hour < 7.5) {
      // Dawn
      skyColor = 0x2c3654;
      sunColor = 0xffc694;
      sunInt = 0.85;
      hemiInt = 0.65;
      lanternInt = 1.6;
      starsOpacity = 0.35;
    } else if (hour >= 7.5 && hour < 16.5) {
      // Noon / Day
      skyColor = this.weatherPreset === "rain" ? 0x6f7f8c : 0x86b3d4;
      sunColor = 0xfff5e0;
      sunInt = this.weatherPreset === "rain" ? 0.75 : 1.5;
      hemiInt = 0.95;
      lanternInt = 0.4;
      starsOpacity = 0;
    } else if (hour >= 16.5 && hour < 19.5) {
      // Sunset
      skyColor = 0x5c363e;
      sunColor = 0xff9352;
      sunInt = 1.15;
      hemiInt = 0.68;
      lanternInt = 1.9;
      starsOpacity = 0.25;
    }

    this.scene.background = new THREE.Color(skyColor);
    const fogDensity = this.weatherPreset === "rain" ? 0.022 : this.weatherPreset === "snow" ? 0.019 : 0.013;
    this.scene.fog = new THREE.FogExp2(skyColor, fogDensity);
    this.sunLight.color.setHex(sunColor);
    this.sunLight.intensity = sunInt;
    this.hemiLight.intensity = hemiInt;

    for (const l of this.lanternLights) {
      l.intensity = lanternInt;
    }
    (this.starField.material as THREE.PointsMaterial).opacity = starsOpacity;
    this.fireflies.visible = starsOpacity > 0.2;
  }

  // ==================== INPUT & LOOP ====================

  private bindEvents(): void {
    window.addEventListener("resize", () => {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    window.addEventListener("keydown", (e) => {
      if (document.activeElement?.tagName === "INPUT") return;
      this.keys.add(e.code);
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener("pointermove", (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.dragMoved = true;
      this.camYaw -= dx * 0.0055;
      this.camPitch = Math.max(0.06, Math.min(1.05, this.camPitch + dy * 0.0045));
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener("pointerup", (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (!this.dragMoved && e.target === el) {
        this.handleGroundClick(e.clientX, e.clientY);
      }
    });

    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.camDist = Math.max(3.6, Math.min(18, this.camDist + e.deltaY * 0.006));
      },
      { passive: false },
    );
  }

  private handleGroundClick(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.groundMesh);
    if (hits.length > 0) {
      const p = hits[0].point;
      this.autoWalk = false;
      this.moveTarget = new THREE.Vector3(
        Math.max(-36, Math.min(36, p.x)),
        0,
        Math.max(-24, Math.min(34, p.z)),
      );
      this.clickMarker.position.set(this.moveTarget.x, 0.08, this.moveTarget.z);
      this.clickMarkerLife = 1.0;
    }
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    this.updateLocalPlayer(dt);
    this.updateRemotesAndNpcs(dt, elapsed);
    this.updateAmbientAnimations(dt, elapsed);
    this.updateCamera();

    this.renderer.render(this.scene, this.camera);
  };

  private updateLocalPlayer(dt: number): void {
    let moveX = 0;
    let moveZ = 0;

    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveZ -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveZ += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) moveX -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) moveX += 1;

    let speed = 0;
    const baseSpeed = this.isRunning ? 7.2 : 3.9;

    if (moveX !== 0 || moveZ !== 0) {
      this.autoWalk = false;
      this.moveTarget = null;
      const forward = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      const dir = new THREE.Vector3()
        .addScaledVector(forward, -moveZ)
        .addScaledVector(right, moveX)
        .normalize();

      this.playerPos.addScaledVector(dir, baseSpeed * dt);
      this.playerYaw = Math.atan2(dir.x, dir.z);
      speed = baseSpeed;
      this.localAvatar.setAction(this.isRunning ? "run" : "walk");
      this.ritualTimeout = 0;
    } else if (this.autoWalk) {
      const [tx, tz] = AUTOWALK_WAYPOINTS[this.autoWalkIdx];
      const dx = tx - this.playerPos.x;
      const dz = tz - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.8) {
        this.autoWalkIdx = (this.autoWalkIdx + 1) % AUTOWALK_WAYPOINTS.length;
      } else {
        const autoSpeed = 2.6;
        this.playerPos.x += (dx / dist) * autoSpeed * dt;
        this.playerPos.z += (dz / dist) * autoSpeed * dt;
        this.playerYaw = Math.atan2(dx, dz);
        speed = autoSpeed;
        this.localAvatar.setAction("walk");
      }
    } else if (this.moveTarget) {
      const dx = this.moveTarget.x - this.playerPos.x;
      const dz = this.moveTarget.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.35) {
        this.moveTarget = null;
        this.localAvatar.setAction("idle");
      } else {
        this.playerPos.x += (dx / dist) * baseSpeed * dt;
        this.playerPos.z += (dz / dist) * baseSpeed * dt;
        this.playerYaw = Math.atan2(dx, dz);
        speed = baseSpeed;
        this.localAvatar.setAction(this.isRunning ? "run" : "walk");
      }
    } else {
      if (this.ritualTimeout > 0) {
        this.ritualTimeout -= dt;
        if (this.ritualTimeout <= 0) {
          this.localAvatar.setAction("idle");
        }
      } else if (this.localAvatar.getAction() === "walk" || this.localAvatar.getAction() === "run") {
        this.localAvatar.setAction("idle");
      }
    }

    // Clamp world bounds
    this.playerPos.x = Math.max(-36, Math.min(36, this.playerPos.x));
    this.playerPos.z = Math.max(-24, Math.min(34, this.playerPos.z));

    // Simple elevation for Daeungjeon veranda
    this.playerPos.y =
      Math.abs(this.playerPos.x) < 8.5 && this.playerPos.z < -13 && this.playerPos.z > -24 ? 0.9 : 0;

    this.localAvatar.root.position.copy(this.playerPos);
    this.localAvatar.root.rotation.y = this.playerYaw;
    this.localAvatar.update(dt, speed);

    // Detect current place
    let bestPlace: PlaceId = this.currentPlace;
    let bestDist = Infinity;
    for (const p of PLACES) {
      const d = Math.hypot(this.playerPos.x - p.spawn[0], this.playerPos.z - p.spawn[2]);
      if (d < p.radius && d < bestDist) {
        bestDist = d;
        bestPlace = p.id;
      }
    }
    if (bestPlace !== this.currentPlace) {
      this.currentPlace = bestPlace;
      this.callbacks.onPlaceChange(bestPlace);
    }

    // Detect nearest interactive spot
    let foundSpot: InteractiveSpot | null = null;
    for (const spot of this.interactiveSpots) {
      if (Math.hypot(this.playerPos.x - spot.x, this.playerPos.z - spot.z) < spot.radius) {
        foundSpot = spot;
        break;
      }
    }
    if (foundSpot?.id !== this.nearSpot?.id) {
      this.nearSpot = foundSpot;
      this.callbacks.onNearSpotChange(foundSpot);
    }

    // Throttled network state callback (~15Hz)
    this.netSyncAccum += dt;
    if (this.netSyncAccum >= 0.066) {
      this.netSyncAccum = 0;
      this.callbacks.onLocalStateTick({
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerPos.y.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
        yaw: Number(this.playerYaw.toFixed(2)),
        action: this.localAvatar.getAction(),
        place: this.currentPlace,
      });
    }
  }

  private updateRemotesAndNpcs(dt: number, elapsed: number): void {
    for (const remote of this.remotes.values()) {
      const pos = remote.mesh.root.position;
      const dist = pos.distanceTo(remote.targetPos);
      pos.lerp(remote.targetPos, Math.min(1, dt * 8));
      remote.mesh.root.rotation.y = remote.targetYaw;
      remote.mesh.update(dt, dist > 0.05 ? 3.5 : 0);
    }

    for (const npc of this.npcs) {
      npc.mesh.root.rotation.y = Math.sin(elapsed * 0.35 + npc.phase) * 0.4;
      npc.mesh.update(dt, 0);
    }
  }

  private updateAmbientAnimations(dt: number, elapsed: number): void {
    // Floating lanterns gentle bob
    for (const l of this.floatingLanterns) {
      l.group.position.y = l.baseY + Math.sin(elapsed * 1.1 + l.phase) * 0.16;
    }

    // Incense smoke rising
    for (const s of this.smokeParticles) {
      const cycle = ((elapsed * 0.45 + s.phase) % 2.4) / 2.4;
      s.mesh.position.set(
        s.baseX + Math.sin(elapsed * 1.4 + s.phase) * 0.22 * cycle,
        1.25 + cycle * 2.4,
        s.baseZ + Math.cos(elapsed * 1.1 + s.phase) * 0.15 * cycle,
      );
      s.mesh.scale.setScalar(0.5 + cycle * 1.4);
    }

    // Temple bell damped swing
    if (this.bellSwingAmp > 0.002) {
      this.bellSwingPhase += dt * 3.8;
      this.bellSwingAmp *= Math.pow(0.55, dt);
      this.templeBellPivot.rotation.z = Math.sin(this.bellSwingPhase) * this.bellSwingAmp;
    } else if (this.templeBellPivot) {
      this.templeBellPivot.rotation.z = 0;
    }

    // Click marker fade
    if (this.clickMarkerLife > 0) {
      this.clickMarkerLife = Math.max(0, this.clickMarkerLife - dt * 1.6);
      (this.clickMarker.material as THREE.MeshBasicMaterial).opacity = this.clickMarkerLife * 0.8;
      this.clickMarker.scale.setScalar(1 + (1 - this.clickMarkerLife) * 0.6);
    }

    // Weather particles fall
    if (this.weatherParticles && this.weatherVelocities.length > 0) {
      const attr = this.weatherParticles.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.weatherVelocities.length; i++) {
        let y = attr.getY(i) - this.weatherVelocities[i] * dt;
        let x = attr.getX(i) + (this.weatherPreset === "snow" ? Math.sin(elapsed + i) * 0.4 * dt : 0);
        if (y < 0) {
          y = 24;
          x = this.playerPos.x + (Math.random() - 0.5) * 56;
          attr.setZ(i, this.playerPos.z + (Math.random() - 0.5) * 56);
        }
        attr.setXY(i, x, y);
      }
      attr.needsUpdate = true;
    }
  }

  private updateCamera(): void {
    if (this.cameraMode === "first") {
      this.camera.position.set(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
      const look = new THREE.Vector3(
        this.playerPos.x - Math.sin(this.camYaw) * 6,
        this.playerPos.y + 1.55 - Math.sin(this.camPitch - 0.15) * 3,
        this.playerPos.z - Math.cos(this.camYaw) * 6,
      );
      this.camera.lookAt(look);
    } else {
      const offsetX = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
      const offsetY = Math.sin(this.camPitch) * this.camDist + 1.6;
      const offsetZ = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
      this.camera.position.set(
        this.playerPos.x + offsetX,
        this.playerPos.y + offsetY,
        this.playerPos.z + offsetZ,
      );
      this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.35, this.playerPos.z);
    }
  }
}
