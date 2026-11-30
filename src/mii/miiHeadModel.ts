import * as THREE from 'three';
import { createMiiFaceTexture } from './faceRenderer';
import {
  createMiiFacePatch,
  createMiiHairGeometry,
  createMiiHeadGeometry,
  createMiiNoseGeometry,
  miiHairColor,
} from './miiHead';
import { type MiiFaceSpec, SKIN_PALETTE } from './miiSpec';

/**
 * The canonical head assembly shared by the site and arena editors: head, hair and nose meshes
 * plus the drawn face patch, in the game's head-local frame — centred at the origin, facing -Z.
 * Materials match the in-game bodies, which vertex-color their merged parts into a single-sided
 * MeshStandardMaterial of roughness 0.7, so the editors preview exactly what the games render.
 *
 * The face texture needs a DOM canvas; headless callers (tests) get the geometry only. Dispose
 * with disposeObjectTree: it releases the materials and, through material.map, the face texture.
 */
export function createMiiHeadModel(spec: MiiFaceSpec, textureSize = 128): THREE.Group {
  const group = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: SKIN_PALETTE[spec.skin], roughness: 0.7, metalness: 0 });
  group.add(new THREE.Mesh(createMiiHeadGeometry(spec), skin));
  const hairGeometry = createMiiHairGeometry(spec);
  if (hairGeometry) {
    const hair = new THREE.MeshStandardMaterial({ color: miiHairColor(spec), roughness: 0.7, metalness: 0 });
    group.add(new THREE.Mesh(hairGeometry, hair));
  }
  group.add(new THREE.Mesh(createMiiNoseGeometry(spec), skin));
  if (typeof document !== 'undefined') {
    const mount = createMiiFacePatch(spec);
    mount.object.position.y = 0;
    mount.setTexture(createMiiFaceTexture(spec, textureSize));
    group.add(mount.object);
  }
  return group;
}
