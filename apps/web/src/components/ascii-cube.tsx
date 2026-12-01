import { useEffect, useRef } from "react";

type Vec = [number, number, number];
type Mat = [number, number, number, number, number, number, number, number, number];
type Axis = 0 | 1 | 2;

interface Cubie {
  position: Vec;
  orientation: Mat;
}

interface Move {
  axis: Axis;
  layer: number;
  direction: number;
}

const glyph = "#";
const font = "500 9px ui-monospace, monospace";
const cellHeight = 10;
const center = [0.6, 0.5] as const;
const scaleToPanel = 0.2;
const minOpacity = 0.15;
const maxOpacity = 1;
const bound = 2.7;
const half = 0.47;
const stickerEdge = 0.8;
const pitch = 0.6;
const restingYaw = Math.PI / 4;
const swayYaw = 0.35;
const swayPerSecond = 0.25;
const moveMs = 550;
const pauseMs = 350;
const frameMs = 50;
const maxPixelRatio = 2;
const light: Vec = [-0.5, 0.6, 0.65];
const lightLength = Math.hypot(...light);

function rotation(axis: Axis, angle: number): Mat {
  const c = Math.cos(angle);
  const s = Math.sin(angle);

  if (axis === 0) return [1, 0, 0, 0, c, -s, 0, s, c];
  if (axis === 1) return [c, 0, s, 0, 1, 0, -s, 0, c];

  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

function multiply(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function apply(m: Mat, v: Vec): Vec {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function applyTransposed(m: Mat, v: Vec): Vec {
  return [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
  ];
}

function ease(t: number) {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

function solvedCube() {
  const cubies: Cubie[] = [];

  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++)
        cubies.push({ position: [x, y, z], orientation: [1, 0, 0, 0, 1, 0, 0, 0, 1] });

  return cubies;
}

function randomMove(previous?: Move): Move {
  const axes = ([0, 1, 2] as const).filter((axis) => axis !== previous?.axis);

  return {
    axis: axes[Math.floor(Math.random() * axes.length)] ?? 0,
    layer: Math.floor(Math.random() * 3) - 1,
    direction: Math.random() < 0.5 ? -1 : 1,
  };
}

function inLayer(cubie: Cubie, move: Move) {
  return Math.round(cubie.position[move.axis]) === move.layer;
}

function commit(cubies: Cubie[], move: Move) {
  const quarter = rotation(move.axis, (move.direction * Math.PI) / 2).map(Math.round) as Mat;

  for (const cubie of cubies) {
    if (!inLayer(cubie, move)) continue;
    cubie.position = apply(quarter, cubie.position).map(Math.round) as Vec;
    cubie.orientation = multiply(quarter, cubie.orientation).map(Math.round) as Mat;
  }
}

export function AsciiCube({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cubies = solvedCube();
    let move = randomMove();
    let moveStart = performance.now();
    let cellWidth = 7;
    let color = "#fff";
    let frame = 0;
    let lastFrame = 0;
    let disposed = false;

    function twistAngle(now: number) {
      if (motion.matches) return 0;

      if (now - moveStart >= moveMs + pauseMs) {
        commit(cubies, move);
        move = randomMove(move);
        moveStart = now;
      }

      return ease(Math.min((now - moveStart) / moveMs, 1)) * move.direction * (Math.PI / 2);
    }

    function draw(now: number) {
      if (!canvas || !context) return;

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const cols = Math.ceil(width / cellWidth);
      const rows = Math.ceil(height / cellHeight);
      const scale = Math.min(width, height) * scaleToPanel;
      const originX = width * center[0];
      const originY = height * center[1];

      const yaw =
        restingYaw + (motion.matches ? 0 : Math.sin((now / 1000) * swayPerSecond) * swayYaw);

      const view = multiply(rotation(0, pitch), rotation(1, yaw));
      const twist = rotation(move.axis, twistAngle(now));

      const boxes = cubies.map((cubie) => {
        const moving = inLayer(cubie, move);

        const matrix = multiply(
          view,
          moving ? multiply(twist, cubie.orientation) : cubie.orientation,
        );

        const position = apply(view, moving ? apply(twist, cubie.position) : cubie.position);

        return { matrix, position, direction: applyTransposed(matrix, [0, 0, -1]) };
      });

      context.clearRect(0, 0, width, height);
      context.fillStyle = color;

      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = ((col + 0.5) * cellWidth - originX) / scale;
          const y = (originY - (row + 0.5) * cellHeight) / scale;

          if (x * x + y * y > bound * bound) continue;

          let nearest = Infinity;
          let level = 0;

          for (const box of boxes) {
            const origin = applyTransposed(box.matrix, [
              x - box.position[0],
              y - box.position[1],
              10 - box.position[2],
            ]);

            let enter = -Infinity;
            let exit = Infinity;
            let face = 0;
            let sign = 1;

            for (let axis = 0; axis < 3; axis++) {
              const start = origin[axis] ?? 0;
              const step = box.direction[axis] ?? 0;

              if (Math.abs(step) < 1e-9) {
                if (Math.abs(start) > half) exit = -Infinity;
                continue;
              }

              const near = Math.min((-half - start) / step, (half - start) / step);
              const far = Math.max((-half - start) / step, (half - start) / step);

              if (near > enter) {
                enter = near;
                face = axis;
                sign = step > 0 ? -1 : 1;
              }

              exit = Math.min(exit, far);
            }

            if (enter > exit || enter >= nearest) continue;
            nearest = enter;

            const hit = origin.map((value, axis) => value + (box.direction[axis] ?? 0) * enter);

            const edge = Math.max(...hit.filter((_, axis) => axis !== face).map(Math.abs)) / half;

            const diffuse =
              (sign *
                ((box.matrix[face] ?? 0) * light[0] +
                  (box.matrix[face + 3] ?? 0) * light[1] +
                  (box.matrix[face + 6] ?? 0) * light[2])) /
              lightLength;

            level = edge > stickerEdge ? 0 : 0.2 + 0.65 * Math.max(diffuse, 0);
          }

          if (level === 0) continue;

          context.globalAlpha = minOpacity + (maxOpacity - minOpacity) * level;
          context.fillText(glyph, (col + 0.5) * cellWidth, (row + 0.5) * cellHeight);
        }
      }

      context.globalAlpha = 1;
    }

    function resize() {
      if (!canvas || !context) return;

      const ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);

      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.font = font;
      context.textAlign = "center";
      context.textBaseline = "middle";
      cellWidth = context.measureText("M").width;
      color = getComputedStyle(canvas).color;
      draw(performance.now());
    }

    function tick(now: number) {
      frame = requestAnimationFrame(tick);
      if (now - lastFrame < frameMs) return;

      lastFrame = now;
      draw(now);
    }

    function startLoop() {
      cancelAnimationFrame(frame);
      if (motion.matches) draw(performance.now());
      else frame = requestAnimationFrame(tick);
    }

    const resizeObserver = new ResizeObserver(resize);
    const themeObserver = new MutationObserver(resize);

    resizeObserver.observe(canvas);
    themeObserver.observe(document.documentElement, { attributeFilter: ["class"] });
    motion.addEventListener("change", startLoop);

    void document.fonts.ready.then(() => {
      if (!disposed) resize();
    });

    startLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      motion.removeEventListener("change", startLoop);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
