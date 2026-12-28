const CYAN = '79,220,240', ORANGE = '247,165,72', SAND = '196,196,158';
const W = 1100, H = 326, R = 137;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createHero(canvas) {
  const g = canvas.getContext('2d');
  let target = 0, level = 0, phase = 0, frame = 0, last = 0;

  function line(color, alpha, width, path) {
    g.strokeStyle = `rgba(${color},${alpha})`;
    g.lineWidth = width;
    g.beginPath();
    path();
    g.stroke();
  }

  function side(s) {
    const near = s < 0 ? CYAN : ORANGE, far = s < 0 ? ORANGE : CYAN;
    const mid = s < 0 ? Math.PI : 0;
    const ray = (angle, a, b) => {
      g.moveTo(Math.cos(angle) * a, Math.sin(angle) * a);
      g.lineTo(Math.cos(angle) * b, Math.sin(angle) * b);
    };
    for (const [r, alpha] of [[195, 0.3], [250, 0.22], [332, 0.36], [420, 0.24]]) {
      line(near, alpha, 2.5, () => g.arc(0, 0, r, mid - 0.95, mid + 0.95));
    }
    line(near, 0.75, 2.5, () => { for (let i = -13; i <= 13; i++) ray(mid + i * 0.062, 148, i % 4 ? 160 : 172); });
    line(near, 0.35, 2.5, () => {
      for (let i = 0; i < 16; i++) for (const v of [-1, 1]) ray(mid + v * (0.24 + i * 0.045), 262, i % 4 ? 278 : 296);
    });

    const swing = 0.62 + level * 0.75;
    g.shadowBlur = 10;
    for (const [center, height, color] of [[213, 66, near], [272, 58, SAND]]) {
      g.shadowColor = `rgba(${color},.6)`;
      line(color, 0.9, 5, () => {
        for (let i = -4; i <= 4; i++) {
          const wobble = 1 + level * 0.45 * Math.sin(phase * 1.7 + i * 1.9 + center);
          const h = Math.max(3, height * Math.exp(-i * i / 6) * (i % 2 ? 0.75 : 1) * swing * wobble);
          g.moveTo(s * (center + i * 10), -h);
          g.lineTo(s * (center + i * 10), h);
        }
      });
    }
    g.shadowBlur = 0;
    for (const [from, to, height] of [[326, 420, 68], [420, 505, 30]]) {
      for (let k = -6; k <= 6; k++) {
        const bend = level * 0.2 * Math.sin(phase + k * 0.5 + from);
        line(far, 0.6, 1.5, () => {
          for (let x = from; x <= to; x += 4) {
            const y = Math.sin((Math.PI * (x - from)) / (to - from)) ** 2 * height * swing * (k / 6 + bend);
            x === from ? g.moveTo(s * x, y) : g.lineTo(s * x, y);
          }
        });
      }
    }
    const fade = g.createLinearGradient(s * 490, 0, s * 550, 0);
    fade.addColorStop(0, `rgba(${far},.6)`);
    fade.addColorStop(1, `rgba(${far},0)`);
    g.strokeStyle = fade;
    g.beginPath();
    g.moveTo(s * 490, 0);
    g.lineTo(s * 550, 0);
    g.stroke();
  }

  function draw() {
    const scale = canvas.width / W;
    g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    g.clearRect(-W / 2, -H / 2, W, H);
    side(-1);
    side(1);

    const ring = g.createConicGradient(-Math.PI / 2, 0, 0);
    for (const [at, c] of [[0, ORANGE], [0.36, ORANGE], [0.5, SAND], [0.6, CYAN], [0.99, CYAN], [1, ORANGE]]) ring.addColorStop(at, `rgb(${c})`);
    g.shadowBlur = 0;
    g.fillStyle = '#13283a';
    g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    for (const [c, a] of [[ORANGE, -Math.PI / 2], [CYAN, Math.PI / 2]]) {
      g.shadowColor = `rgb(${c})`;
      g.shadowBlur = 22 + level * 30;
      line(c, 0.55, 6, () => g.arc(0, 0, R, a, a + Math.PI));
    }
    g.shadowBlur = 0;
    g.strokeStyle = ring; g.lineWidth = 7;
    g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke();
    const face = g.createLinearGradient(0, -110, 0, 110);
    face.addColorStop(0, '#2c4a5e'); face.addColorStop(1, '#1b3042');
    g.fillStyle = face; g.strokeStyle = '#5f8ba3'; g.lineWidth = 3;
    g.shadowColor = '#000a'; g.shadowBlur = 14;
    g.beginPath(); g.arc(0, 0, 111, 0, 7); g.fill();
    g.shadowBlur = 0; g.stroke();
  }

  function tick(now) {
    frame = 0;
    if (now - last >= 30) {
      last = now;
      level += (target - level) * (target > level ? 0.5 : 0.15);
      if (level < 0.005 && !target) level = 0;
      phase += 0.12 + level * 0.25;
      draw();
    }
    if (level || target) schedule();
  }
  const schedule = () => { frame ||= requestAnimationFrame(tick); };

  new ResizeObserver(() => {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
    draw();
  }).observe(canvas);

  return (value) => {
    if (still) return;
    target = value;
    schedule();
  };
}
