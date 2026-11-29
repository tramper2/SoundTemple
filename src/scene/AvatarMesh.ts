import * as THREE from "three";
import { AVATAR_STYLES } from "../data/templeData";
import type { AvatarStyleId, RitualAction } from "../types";

export class AvatarMesh {
  public readonly root = new THREE.Group();
  private bodyPivot = new THREE.Group();
  private headGroup = new THREE.Group();
  private leftArm = new THREE.Mesh();
  private rightArm = new THREE.Mesh();
  private leftLeg = new THREE.Mesh();
  private rightLeg = new THREE.Mesh();
  private matMesh: THREE.Mesh;
  private incenseGlow: THREE.Mesh;
  private labelSprite: THREE.Sprite;
  private action: RitualAction = "idle";
  private actionTimer = 0;
  private walkPhase = 0;
  private isNpc: boolean;
  private styleId: AvatarStyleId;
  private displayName: string;

  constructor(name: string, styleId: AvatarStyleId, isNpc = false) {
    this.displayName = name;
    this.styleId = styleId;
    this.isNpc = isNpc;

    this.root.add(this.bodyPivot);

    // Meditation mat (visible during meditate/prostrate)
    this.matMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.72, 0.05, 24),
      new THREE.MeshStandardMaterial({
        color: 0xb79964,
        roughness: 0.9,
      }),
    );
    this.matMesh.position.y = 0.025;
    this.matMesh.visible = false;
    this.matMesh.receiveShadow = true;
    this.root.add(this.matMesh);

    // Incense warm glow orb
    this.incenseGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffc864,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.incenseGlow.position.set(0, 1.05, 0.45);
    this.incenseGlow.visible = false;
    this.bodyPivot.add(this.incenseGlow);

    this.buildBody(styleId);

    this.labelSprite = this.createNameSprite(name, isNpc);
    this.labelSprite.position.set(0, 2.08, 0);
    this.root.add(this.labelSprite);
  }

  public setProfile(name: string, styleId: AvatarStyleId): void {
    if (this.styleId !== styleId) {
      this.styleId = styleId;
      this.rebuildBody(styleId);
    }
    if (this.displayName !== name) {
      this.displayName = name;
      this.root.remove(this.labelSprite);
      this.labelSprite.material.map?.dispose();
      this.labelSprite.material.dispose();
      this.labelSprite = this.createNameSprite(name, this.isNpc);
      this.labelSprite.position.set(0, 2.08, 0);
      this.root.add(this.labelSprite);
    }
  }

  public setAction(action: RitualAction): void {
    if (this.action !== action) {
      this.action = action;
      this.actionTimer = 0;
    }
  }

  public getAction(): RitualAction {
    return this.action;
  }

  private rebuildBody(styleId: AvatarStyleId): void {
    while (this.bodyPivot.children.length > 0) {
      const child = this.bodyPivot.children[0];
      if (child === this.incenseGlow) {
        this.bodyPivot.remove(child);
        continue;
      }
      this.bodyPivot.remove(child);
    }
    this.bodyPivot.add(this.incenseGlow);
    this.headGroup = new THREE.Group();
    this.buildBody(styleId);
  }

  private buildBody(styleId: AvatarStyleId): void {
    const style = AVATAR_STYLES.find((s) => s.id === styleId) ?? AVATAR_STYLES[0];
    const robeMat = new THREE.MeshStandardMaterial({
      color: style.robeColor,
      roughness: 0.88,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: style.accentColor,
      roughness: 0.85,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf1d4ba,
      roughness: 0.72,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x26211e,
      roughness: 0.9,
    });

    // Legs
    const legGeo = new THREE.CapsuleGeometry(0.085, 0.24, 6, 8);
    this.leftLeg = new THREE.Mesh(legGeo, accentMat);
    this.leftLeg.position.set(-0.12, 0.22, 0);
    this.leftLeg.castShadow = true;

    this.rightLeg = new THREE.Mesh(legGeo, accentMat);
    this.rightLeg.position.set(0.12, 0.22, 0);
    this.rightLeg.castShadow = true;
    this.bodyPivot.add(this.leftLeg, this.rightLeg);

    // Torso / Robe
    const torsoGeo = style.longRobe
      ? new THREE.CylinderGeometry(0.19, 0.31, 0.84, 14)
      : new THREE.CylinderGeometry(0.19, 0.26, 0.62, 14);
    const torso = new THREE.Mesh(torsoGeo, robeMat);
    torso.position.y = style.longRobe ? 0.66 : 0.72;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.bodyPivot.add(torso);

    // Sash / Kasaya strap
    const sash = new THREE.Mesh(
      new THREE.TorusGeometry(0.21, 0.045, 8, 18),
      accentMat,
    );
    sash.position.set(0, 0.76, 0);
    sash.rotation.set(Math.PI / 2.2, 0.35, 0.4);
    this.bodyPivot.add(sash);

    // Arms
    const armGeo = new THREE.CapsuleGeometry(0.072, 0.28, 6, 8);
    this.leftArm = new THREE.Mesh(armGeo, robeMat);
    this.leftArm.position.set(-0.27, 0.82, 0);
    this.leftArm.castShadow = true;

    this.rightArm = new THREE.Mesh(armGeo, robeMat);
    this.rightArm.position.set(0.27, 0.82, 0);
    this.rightArm.castShadow = true;
    this.bodyPivot.add(this.leftArm, this.rightArm);

    // Head
    this.headGroup.position.set(0, 1.25, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 18, 16), skinMat);
    head.castShadow = true;
    this.headGroup.add(head);

    // Eyes
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1d1816 });
    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), eyeMat);
    leftEye.position.set(-0.085, 0.02, 0.235);
    const rightEye = leftEye.clone();
    rightEye.position.x = 0.085;
    this.headGroup.add(leftEye, rightEye);

    // Hair or Hat
    if (style.hairStyle === "satgat") {
      const hat = new THREE.Mesh(
        new THREE.ConeGeometry(0.56, 0.24, 24),
        new THREE.MeshStandardMaterial({ color: 0xc29e65, roughness: 0.92 }),
      );
      hat.position.y = 0.22;
      hat.castShadow = true;
      this.headGroup.add(hat);
    } else if (style.hairStyle !== "shaved") {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.272, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        hairMat,
      );
      cap.position.y = 0.02;
      this.headGroup.add(cap);

      if (style.hairStyle === "chignon" || style.hairStyle === "tied") {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), hairMat);
        bun.position.set(0, style.hairStyle === "tied" ? 0.14 : -0.02, -0.25);
        this.headGroup.add(bun);
      } else if (style.hairStyle === "braid") {
        const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.28, 6, 8), hairMat);
        braid.position.set(0, -0.18, -0.23);
        braid.rotation.x = 0.18;
        this.headGroup.add(braid);
      }
    }

    this.bodyPivot.add(this.headGroup);
  }

  private createNameSprite(name: string, isNpc: boolean): THREE.Sprite {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d")!;

    ctx.font = "600 30px 'Noto Sans KR', sans-serif";
    const textWidth = ctx.measureText(name).width;
    const dotSpace = isNpc ? 0 : 28;
    const padX = 28;
    const boxW = Math.min(490, textWidth + dotSpace + padX * 2);
    const boxH = 56;
    const x = (canvas.width - boxW) / 2;
    const y = (canvas.height - boxH) / 2;

    ctx.fillStyle = isNpc ? "rgba(18, 16, 14, 0.45)" : "rgba(18, 15, 12, 0.72)";
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 28);
    ctx.fill();

    ctx.strokeStyle = isNpc ? "rgba(255,255,255,0.12)" : "rgba(240, 210, 140, 0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (!isNpc) {
      ctx.fillStyle = "#5ce28a";
      ctx.beginPath();
      ctx.arc(x + padX + 4, canvas.height / 2, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = isNpc ? "rgba(245, 239, 230, 0.62)" : "#f6efe4";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(name, x + padX + dotSpace, canvas.height / 2 + 1);

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(2.3, 0.44, 1);
    return sprite;
  }

  public update(dt: number, moveSpeed: number): void {
    this.actionTimer += dt;
    this.matMesh.visible = this.action === "meditate" || this.action === "prostrate";
    this.incenseGlow.visible = this.action === "incense";

    // Reset base transforms smoothly
    let targetBodyY = 0;
    let targetBodyRotX = 0;
    let lArmX = 0;
    let rArmX = 0;
    let lArmZ = 0.08;
    let rArmZ = -0.08;
    let lLegX = 0;
    let rLegX = 0;

    if (moveSpeed > 0.15 && (this.action === "walk" || this.action === "run" || this.action === "idle")) {
      const freq = this.action === "run" ? 13 : 8.5;
      this.walkPhase += dt * freq;
      const amp = this.action === "run" ? 0.65 : 0.4;
      lLegX = Math.sin(this.walkPhase) * amp;
      rLegX = -Math.sin(this.walkPhase) * amp;
      lArmX = -Math.sin(this.walkPhase) * amp * 0.7;
      rArmX = Math.sin(this.walkPhase) * amp * 0.7;
      targetBodyY = Math.abs(Math.sin(this.walkPhase)) * 0.05;
    } else if (this.action === "bow") {
      const p = Math.sin(Math.min(1, this.actionTimer / 1.8) * Math.PI);
      targetBodyRotX = p * 0.55;
      lArmX = -0.95;
      rArmX = -0.95;
      lArmZ = -0.35;
      rArmZ = 0.35;
    } else if (this.action === "prostrate") {
      const p = Math.sin(Math.min(1, this.actionTimer / 3.0) * Math.PI);
      targetBodyY = -p * 0.42;
      targetBodyRotX = p * 1.15;
      lArmX = -1.2 * p;
      rArmX = -1.2 * p;
    } else if (this.action === "meditate") {
      targetBodyY = -0.28 + Math.sin(this.actionTimer * 1.6) * 0.015;
      lArmX = -0.55;
      rArmX = -0.55;
      lArmZ = -0.28;
      rArmZ = 0.28;
      lLegX = -1.2;
      rLegX = -1.2;
    } else if (this.action === "incense") {
      lArmX = -1.05;
      rArmX = -1.05;
      lArmZ = -0.22;
      rArmZ = 0.22;
      this.incenseGlow.scale.setScalar(0.9 + Math.sin(this.actionTimer * 6) * 0.18);
    } else if (this.action === "moktak" || this.action === "beads") {
      const pulse = Math.sin(this.actionTimer * 9) * 0.25;
      lArmX = -0.75;
      rArmX = -0.75 + pulse;
      lArmZ = -0.25;
      rArmZ = 0.25;
    } else if (this.action === "stone") {
      const p = Math.sin(Math.min(1, this.actionTimer / 1.1) * Math.PI);
      targetBodyRotX = p * 0.38;
      lArmX = -0.8 * p;
      rArmX = -0.8 * p;
    } else {
      // Gentle idle breathing
      targetBodyY = Math.sin(this.actionTimer * 2.1) * 0.014;
    }

    const lerp = Math.min(1, dt * 10);
    this.bodyPivot.position.y += (targetBodyY - this.bodyPivot.position.y) * lerp;
    this.bodyPivot.rotation.x += (targetBodyRotX - this.bodyPivot.rotation.x) * lerp;
    this.leftArm.rotation.x += (lArmX - this.leftArm.rotation.x) * lerp;
    this.rightArm.rotation.x += (rArmX - this.rightArm.rotation.x) * lerp;
    this.leftArm.rotation.z += (lArmZ - this.leftArm.rotation.z) * lerp;
    this.rightArm.rotation.z += (rArmZ - this.rightArm.rotation.z) * lerp;
    this.leftLeg.rotation.x += (lLegX - this.leftLeg.rotation.x) * lerp;
    this.rightLeg.rotation.x += (rLegX - this.rightLeg.rotation.x) * lerp;
  }
}
