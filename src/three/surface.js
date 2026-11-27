import { WebGLRenderer, SRGBColorSpace, ACESFilmicToneMapping } from 'three';

// One capped, demand-driven surface. No retained buffers, texture cache, or global render loop.
export function createSurface(canvas, { context, scene, camera, resize, draw, animate, onLost }) {
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  renderer.setClearColor(0x000000, 0);

  const antialias = context.getContextAttributes()?.antialias === true;
  const extension = context.getExtension('WEBGL_debug_renderer_info');
  const software = extension && /SwiftShader|llvmpipe|Software/i.test(context.getParameter(extension.UNMASKED_RENDERER_WEBGL));
  const accelerated = antialias && !software;
  const interval = accelerated ? 15 : 31;
  let drawingBudget = accelerated ? 650000 : 290000;
  let slowFrames = 0, qualityReduced = false;
  let visible = false, frame = 0, dirty = true, previous = 0, total = 0, lost = false;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }, { threshold: .01 });
  const resizer = new ResizeObserver(fit);

  function fit() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, accelerated ? 1.65 : 1.2, Math.sqrt(drawingBudget / (width * height))));
    renderer.setSize(width, height, false);
    resize(width / height);
    invalidate();
  }
  function invalidate() { dirty = true; sync(); }
  function sync() {
    if (!lost && visible && !document.hidden && (dirty || (!motion.matches && animate?.()))) {
      if (!frame) frame = requestAnimationFrame(render);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      slowFrames = 0;
    }
  }
  function render(now) {
    frame = 0;
    if (!visible || document.hidden || lost) return;
    const gap = now - previous;
    if (dirty || gap >= interval) {
      const delta = previous ? Math.min(gap / 1000, .08) : 0;
      if (!motion.matches) total += delta;
      slowFrames = previous && gap > (accelerated ? 33 : 49) ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      previous = now;
      dirty = false;
      draw?.(total, motion.matches, delta);
      renderer.render(scene, camera);
      canvas.framesRendered = (canvas.framesRendered ?? 0) + 1;
      canvas.renderStats = { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, antialias, accelerated };
      if (!qualityReduced && slowFrames >= 12 && !motion.matches) {
        qualityReduced = true;
        drawingBudget = accelerated ? 400000 : 200000;
        fit();
      }
    }
    sync();
  }
  function handleLoss(event) {
    event.preventDefault();
    lost = true;
    sync();
    onLost?.();
  }

  canvas.addEventListener('webglcontextlost', handleLoss);
  document.addEventListener('visibilitychange', sync);
  motion.addEventListener('change', invalidate);
  observer.observe(canvas);
  resizer.observe(canvas);
  fit();

  return {
    invalidate,
    wake: sync,
    dispose() {
      lost = true;
      sync();
      canvas.removeEventListener('webglcontextlost', handleLoss);
      document.removeEventListener('visibilitychange', sync);
      motion.removeEventListener('change', invalidate);
      observer.disconnect();
      resizer.disconnect();
      const disposable = new Set();
      scene.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
        if (object.geometry) disposable.add(object.geometry);
        if (object.material) for (const material of [].concat(object.material)) disposable.add(material);
      });
      for (const resource of disposable) resource.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
