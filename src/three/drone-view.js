import { DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createDroneModel } from './drone-model.js';
import { createSurface } from './surface.js';

function settle(current, target, blend, threshold = .001) {
  const next = current + (target - current) * blend;
  return Math.abs(next - target) < threshold ? target : next;
}

export function mountDrone(canvas, { context, onReady, onLost, onInspectPoints }) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(31, 1, .1, 40);
  camera.position.set(3.35, 2.65, 10);
  camera.lookAt(0, -.35, 0);
  camera.updateMatrixWorld();
  const { root, hull, rotors, payload, updateRotors } = createDroneModel();
  scene.add(root, new HemisphereLight(0xe1edff, 0x8294ab, 2.12));
  function light(color, intensity, position) {
    const lamp = new DirectionalLight(color, intensity);
    lamp.position.set(...position);
    scene.add(lamp);
  }
  light(0xfff5e7, 2.85, [-3.8, 5.5, 4.7]);
  light(0x83b5ff, 2.1, [3, 2.2, -5]);

  let targetX = 0, targetY = 0, inspect = false, first = true, split = 0, baseZoom = 1;
  let clock = 0, motionUntil = 1.8, hoverMotion = 0;
  const restPayload = payload.position.clone();
  const restRotors = rotors.map(rotor => rotor.position.clone());
  // Monitoring callouts mark illustrative regions on the existing cassette, not extra hardware.
  const anchors = [
    [hull, new Vector3(-.195, -.153, 1.121)],
    [hull, new Vector3(.24, .315, -.18)],
    [rotors[1], new Vector3(0, .082, 0)],
    [payload, new Vector3(-.47, -.08, .844)],
    [payload, new Vector3(.03, -.23, .83)],
    [payload, new Vector3(.64, -.12, .43)],
  ];
  const projected = anchors.map(() => new Vector3());
  const poseX = () => (inspect ? 0 : targetY * .065);
  const poseY = () => (inspect ? 0 : targetX * .12);
  const surface = createSurface(canvas, {
    context, scene, camera, onLost,
    animate: () => split !== Number(inspect) || hoverMotion > 0 || (!inspect && (clock < motionUntil
      || root.rotation.x !== poseX() || root.rotation.y !== poseY())),
    resize(aspect) {
      camera.aspect = aspect;
      baseZoom = Math.min(1.23, aspect * .9);
      camera.updateProjectionMatrix();
    },
    draw(time, reduced, delta) {
      clock = time;
      const poseBlend = reduced ? 1 : -Math.expm1(-delta * 9);
      const splitBlend = reduced ? 1 : -Math.expm1(-delta * 13);
      const active = !reduced && !inspect && time < motionUntil;
      hoverMotion = settle(hoverMotion, Number(active), poseBlend, .003);
      split = settle(split, Number(inspect), splitBlend, .004);
      const assembled = 1 - split;
      const newZoom = baseZoom * (1 - split * .19);
      if (camera.zoom !== newZoom) {
        camera.zoom = newZoom;
        camera.updateProjectionMatrix();
      }
      // Static inspection keeps the callouts readable and allows the surface to sleep.
      root.rotation.x = settle(root.rotation.x, reduced ? 0 : poseX() * assembled, assembled ? poseBlend : 1);
      root.rotation.y = settle(root.rotation.y, reduced ? 0 : poseY() * assembled, assembled ? poseBlend : 1);
      root.position.y = Math.sin(time * 1.08) * .026 * hoverMotion * assembled;
      hull.position.y = .28 * split;
      payload.position.set(restPayload.x, restPayload.y - .44 * split, restPayload.z + .22 * split);
      rotors.forEach((rotor, i) => {
        const { x, y, z } = restRotors[i];
        rotor.position.set(x + Math.sign(x) * .08 * split, y + .28 * split, z + Math.sign(z) * .08 * split);
        rotor.rotation.y += delta * (i === 0 || i === 3 ? 5.4 : -5.4) * hoverMotion * assembled;
      });
      updateRotors();
      if (split || inspect) {
        root.updateMatrixWorld(true);
        anchors.forEach(([part, local], i) => projected[i].copy(local).applyMatrix4(part.matrixWorld).project(camera));
        onInspectPoints(projected);
      }
      if (first) { first = false; queueMicrotask(onReady); }
    },
  });
  return {
    point(x, y, over = true) {
      if (inspect) return;
      targetX = x;
      targetY = y;
      motionUntil = over ? clock + .85 : clock;
      surface.wake();
    },
    inspect(value) {
      inspect = value;
      targetX = targetY = 0;
      motionUntil = clock;
      surface.invalidate();
    },
    dispose: surface.dispose,
  };
}
