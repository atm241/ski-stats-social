import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { parseSkierKit, type SkierKit } from "../skierKit";
import type { TrickFrame } from "./park";
import { paint } from "./props";
import type { Activity } from "./replay";

/** Diorama scale for the rider, in line with the oversized trees and chairs. */
const SKIER_SCALE = 9;

/**
 * Stylized low-poly skier OR snowboarder with exact hex-color customization (SkierKit):
 * - Skis (twin upturned tips + contrasting bases + poles) or Snowboard (twin-tip + regular/goofy stance)
 * - Helmet or knit pom-pom beanie
 * - Reflective custom-tinted goggles
 * - Optional freeride backpack
 * - Cheap ground contact shadow disk so airtime reads clearly without per-frame shadow-map updates.
 */
export function createSkier(kitOrJacket?: string | Partial<SkierKit>, scale = SKIER_SCALE) {
  const kit: SkierKit =
    typeof kitOrJacket === "string"
      ? parseSkierKit(undefined, kitOrJacket)
      : parseSkierKit(kitOrJacket);

  const isBoard = kit.style === "snowboard";
  const stanceSign = kit.stance === "goofy" ? -1 : 1;

  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const goggleMat = new THREE.MeshStandardMaterial({ color: kit.goggles, roughness: 0.16, metalness: 0.48, flatShading: true });
  const SHADOW_OPACITY = 0.28;
  // dark alpine-blue, faded to clear at the rim by per-vertex alpha (a radial gradient with no texture)
  const shadowMat = new THREE.MeshBasicMaterial({ color: "#2c4670", vertexColors: true, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false });

  const cJacket = new THREE.Color(kit.jacket);
  const cPants = new THREE.Color(kit.pants);
  const cHeadgear = new THREE.Color(kit.headgearColor);
  const cHeadgearAccent = cHeadgear.clone().offsetHSL(0, 0, 0.14);
  const cPack = new THREE.Color(kit.packColor);
  const cBoardTop = new THREE.Color(kit.boardTop);
  const cBoardBase = new THREE.Color(kit.boardBase);
  const cPole = new THREE.Color(kit.poleColor);

  const mergedMesh = (parts: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return new THREE.Mesh(g, bodyMat);
  };

  const root = new THREE.Group(); // positioned & yawed by the replay
  const body = new THREE.Group(); // leans / sways
  body.rotation.order = "YXZ";
  root.add(body);
  root.scale.setScalar(scale);

  // Soft ground-projected contact shadow disk (stays glued to snow during jumps)
  const shadowGeo = new THREE.CircleGeometry(0.62, 18).rotateX(-Math.PI / 2);
  {
    // vertex 0 is the disc centre: opaque there, transparent on the rim (RGBA → three picks up vertex alpha)
    const count = shadowGeo.attributes.position.count;
    const rgba = new Float32Array(count * 4).fill(1);
    for (let i = 1; i < count; i++) rgba[i * 4 + 3] = 0;
    shadowGeo.setAttribute("color", new THREE.BufferAttribute(rgba, 4));
  }
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.04;
  contactShadow.renderOrder = 3;
  root.add(contactShadow);

  // Lower body: skis vs twin-tip snowboard
  const legs = new THREE.Group();
  legs.position.y = 0.8;
  const hips: THREE.Group[] = [];

  if (isBoard) {
    // Sideways stance: torso & hips angled ~45° across the twin-tip snowboard
    const boardGroup = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [
      // Left & right legs planted wide into bindings along the board
      paint(new THREE.BoxGeometry(0.16, 0.78, 0.17).translate(0, -0.39, 0.24), cPants),
      paint(new THREE.BoxGeometry(0.16, 0.78, 0.17).translate(0, -0.39, -0.24), cPants),
      // Twin-tip snowboard deck
      paint(new THREE.BoxGeometry(0.32, 0.032, 1.46).translate(0, -0.78, 0), cBoardTop),
      // Bright contrasting snowboard base (visible in airs/grabs!)
      paint(new THREE.BoxGeometry(0.305, 0.018, 1.44).translate(0, -0.804, 0), cBoardBase),
      // Upturned nose & tail
      paint(new THREE.BoxGeometry(0.3, 0.032, 0.24).rotateX(-0.38).translate(0, -0.738, 0.82), cBoardTop),
      paint(new THREE.BoxGeometry(0.3, 0.032, 0.24).rotateX(0.38).translate(0, -0.738, -0.82), cBoardTop),
    ];
    boardGroup.add(mergedMesh(parts));
    hips.push(boardGroup);
    legs.add(boardGroup);
  } else {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.x = side * 0.12;
      const legMesh = mergedMesh([
        paint(new THREE.BoxGeometry(0.15, 0.78, 0.17).translate(0, -0.39, 0), cPants),
        // ski top deck
        paint(new THREE.BoxGeometry(0.11, 0.028, 1.56).translate(0, -0.78, 0.08), cBoardTop),
        // bright contrasting ski base (visible in grabs/flips!)
        paint(new THREE.BoxGeometry(0.105, 0.016, 1.54).translate(0, -0.802, 0.08), cBoardBase),
        // upturned ski tip
        paint(new THREE.BoxGeometry(0.11, 0.028, 0.24).rotateX(-0.42).translate(0, -0.735, 0.94), cBoardTop),
      ]);
      hip.add(legMesh);
      hips.push(hip);
      legs.add(hip);
    }
  }
  body.add(legs);

  // Upper body group hinged at the waist (y = 0.8) so forward ski tuck bends at the hips
  // while keeping skis/snowboard 100% flush on top of the snow slope.
  const upperGroup = new THREE.Group();
  upperGroup.position.y = 0.8;
  if (isBoard) upperGroup.rotation.y = stanceSign * 0.62;

  const upperParts: THREE.BufferGeometry[] = [
    paint(new THREE.BoxGeometry(0.44, 0.56, 0.27).translate(0, 0.28, 0), cJacket),
  ];
  if (kit.hasPack) {
    upperParts.push(paint(new THREE.BoxGeometry(0.32, 0.42, 0.14).translate(0, 0.3, -0.18), cPack));
  }
  if (kit.headgear === "beanie") {
    // Knit beanie cuff + dome + pom-pom
    upperParts.push(
      paint(new THREE.CylinderGeometry(0.175, 0.175, 0.08, 8).translate(0, 0.73, 0), cHeadgearAccent),
      paint(new THREE.IcosahedronGeometry(0.165, 1).scale(1, 0.95, 1).translate(0, 0.78, 0), cHeadgear),
      paint(new THREE.IcosahedronGeometry(0.065, 0).translate(0, 0.94, -0.02), cHeadgearAccent),
    );
  } else {
    upperParts.push(paint(new THREE.IcosahedronGeometry(0.175, 0).translate(0, 0.73, 0), cHeadgear));
  }

  const upper = mergedMesh(upperParts);
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.08, 0.07), goggleMat);
  goggles.position.set(0, 0.71, 0.148);
  upperGroup.add(upper, goggles);

  // Arms (+ ski poles for skiers; free balance arms for snowboarders)
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.27, 0.5, 0);
    const armParts: THREE.BufferGeometry[] = [
      paint(new THREE.BoxGeometry(0.11, 0.5, 0.12).translate(0, -0.25, 0), cJacket),
    ];
    if (!isBoard) {
      armParts.push(paint(new THREE.CylinderGeometry(0.016, 0.016, 1.15, 4).rotateX(0.35).translate(0, -0.62, -0.12), cPole));
    }
    arm.add(mergedMesh(armParts));
    arm.rotation.x = -0.35;
    if (isBoard) arm.rotation.z = side * 0.35;
    arms.push(arm);
    upperGroup.add(arm);
  }
  body.add(upperGroup);

  let clock = 0;
  let lastRoll = 0;
  const pose = (activity: Activity, dt: number, trick?: TrickFrame | null) => {
    clock += dt;
    arms.forEach((a, i) => (a.rotation.z = isBoard ? (i ? 1 : -1) * 0.35 : 0));
    hips.forEach((h) => (h.rotation.z = 0));
    body.rotation.y = 0;
    upperGroup.rotation.x = 0;
    lastRoll = 0;
    if (trick && trick.pose !== "ride") {
      body.rotation.y = trick.bodyYaw;
      body.position.y = 0;
      if (trick.pose === "slide") {
        body.rotation.x = 0.1;
        body.rotation.z = 0;
        legs.rotation.x = 0;
        arms.forEach((a, i) => {
          a.rotation.x = -0.3;
          a.rotation.z = (i ? 1 : -1) * 1.05;
        });
      } else {
        body.rotation.x = 0.3 + trick.grab * 0.35;
        body.rotation.z = 0;
        legs.rotation.x = -0.25 - trick.grab * 0.45;
        arms.forEach((a, i) => (a.rotation.x = i === 1 ? -0.6 - trick.grab * 0.9 : -0.6));
        if (trick.spread > 0) {
          const k = trick.spread;
          body.rotation.x = 0.3 * (1 - k) + 0.05 * k;
          legs.rotation.x = -0.25 * (1 - k);
          if (!isBoard) hips.forEach((h, i) => (h.rotation.z = (i ? 1 : -1) * 0.75 * k));
          arms.forEach((a, i) => {
            a.rotation.x = -0.6 * (1 - k) - 0.2 * k;
            a.rotation.z = (i ? 1 : -1) * 2.3 * k;
          });
        }
      }
      return;
    }
    if (activity === "run") {
      // Keep skis/board flush with the snow (body.rotation.x = 0) while upper body leans into the fall line
      body.rotation.x = 0;
      upperGroup.rotation.x = isBoard ? 0.2 : 0.32;
      body.rotation.y = trick?.bodyYaw ?? 0;
      lastRoll = trick ? trick.roll : Math.sin(clock * 4) * 0.28;
      body.rotation.z = lastRoll;
      // Slight lift proportional to carve edge angle so the downhill ski/board edge stays cleanly above the snow
      body.position.y = 0.03 + Math.abs(lastRoll) * 0.16;
      legs.rotation.x = 0;
      arms.forEach((a, i) => (a.rotation.x = -0.5 + Math.sin(clock * 4 + i) * 0.1));
    } else if (activity === "lift") {
      body.rotation.set(0, 0, 0);
      body.position.y = 0;
      legs.rotation.x = -1.35;
      arms.forEach((a) => (a.rotation.x = -0.9));
    } else if (activity === "skin") {
      body.rotation.set(0.15, 0, 0);
      legs.rotation.x = Math.sin(clock * 3) * 0.3;
      arms.forEach((a, i) => (a.rotation.x = -0.35 + Math.sin(clock * 3 + i * Math.PI) * 0.4));
    } else {
      body.rotation.set(0, 0, 0);
      body.position.y = 0.02;
      legs.rotation.x = 0;
      arms.forEach((a) => (a.rotation.x = -0.2));
    }
  };

  /** Keeps the contact shadow glued to the snow beneath the skier (shrinking softly as airtime grows). */
  const setGroundY = (groundY: number, visible = true) => {
    contactShadow.visible = visible;
    if (!visible) return;
    const airM = Math.max(0, root.position.y - groundY);
    contactShadow.position.y = (groundY - root.position.y) / scale + 0.04;
    const sc = Math.max(0.4, 1 - airM / (5 * scale));
    contactShadow.scale.setScalar(sc);
    shadowMat.opacity = Math.max(0.1, SHADOW_OPACITY * sc);
  };

  return {
    object: root,
    /** world-space height of the figure, for placing a marker above it */
    height: 1.7 * scale,
    /** current carving roll angle (radians), for triggering powder spray puffs */
    carveRoll: () => lastRoll,
    pose,
    setGroundY,
    dispose: () => {
      root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      bodyMat.dispose();
      goggleMat.dispose();
      shadowMat.dispose();
    },
  };
}
