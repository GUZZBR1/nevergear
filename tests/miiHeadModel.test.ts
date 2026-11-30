import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMiiHeadModel } from '../src/mii/miiHeadModel';
import { miiHairColor } from '../src/mii/miiHead';
import { DEFAULT_MII_FACE_SPEC, SKIN_PALETTE } from '../src/mii/miiSpec';

// These run in the node environment, so the face patch (a DOM canvas texture) is absent and the
// assembly is pure geometry — the same guard the editors rely on in tests and workers.
describe('createMiiHeadModel', () => {
  it('assembles head, hair and nose with the in-game material: single-sided MeshStandardMaterial', () => {
    const head = createMiiHeadModel({ ...DEFAULT_MII_FACE_SPEC, hair: 1 });
    const meshes = head.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
    // No face patch without a DOM: exactly head, hair and nose.
    expect(meshes).toHaveLength(3);
    for (const mesh of meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(material.side).toBe(THREE.FrontSide);
      expect(material.roughness).toBe(0.7);
      expect(material.metalness).toBe(0);
    }
    const colors = meshes.map((mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex());
    expect(colors).toEqual([
      SKIN_PALETTE[DEFAULT_MII_FACE_SPEC.skin],
      miiHairColor(DEFAULT_MII_FACE_SPEC),
      SKIN_PALETTE[DEFAULT_MII_FACE_SPEC.skin],
    ]);
  });

  it('omits the hair mesh for a bald spec', () => {
    const head = createMiiHeadModel({ ...DEFAULT_MII_FACE_SPEC, hair: 0 });
    expect(head.children.filter((child) => child instanceof THREE.Mesh)).toHaveLength(2);
  });

  it('shares one skin material between the head and the nose so disposal stays simple', () => {
    const head = createMiiHeadModel({ ...DEFAULT_MII_FACE_SPEC, hair: 0 });
    const [headMesh, noseMesh] = head.children as THREE.Mesh[];
    expect(headMesh.material).toBe(noseMesh.material);
  });
});
