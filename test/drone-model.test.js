import test from 'node:test';
import assert from 'node:assert/strict';
import { createDroneModel } from '../src/three/drone-model.js';

test('the conceptual drone stays within the local viewport geometry budget', () => {
  const { root, rotors, payload } = createDroneModel();
  assert.equal(rotors.length, 4);
  assert.equal(new Set(rotors).size, 4);
  let triangles = 0, meshes = 0;
  const objects = new Set();
  root.traverse(object => {
    objects.add(object);
    if (!object.isMesh) return;
    meshes++;
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
  });
  assert.ok(rotors.every(rotor => objects.has(rotor)) && objects.has(payload));
  assert.ok(meshes <= 60, `${meshes} meshes`);
  assert.ok(triangles > 0 && triangles <= 10000, `${triangles} triangles`);
});
