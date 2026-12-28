import { createHero } from './hero.js';

const $ = (id) => document.getElementById(id);
const el = Object.fromEntries(['value', 'unit', 'pitch', 'reset', 'hint', 'power', 'status',
  'mic', 'out', 'route', 'timbre', 'test', 'conflict', 'closeVoicemod',
  'setup', 'setupTitle', 'setupText', 'setupGo', 'setupClose', 'credit', 'monitor', 'bypass'].map((id) => [id, $(id)]));

const VIRTUAL = /cable|voicemeeter|virtual|voicemod/i;
const CABLE = /^(?!.*16 ?ch).*\(VB-Audio Virtual Cable\)/i;
const hasCable = () => [...el.out.options].some((o) => CABLE.test(o.text) || /voicemeeter/i.test(o.text));

const saved = JSON.parse(localStorage.getItem('ajustes') ?? '{}');
const OFF = 'Apagado: las demás apps no reciben tu voz cambiada. Pulsa Activar.';

const setLevel = createHero($('hero'));
let inputs = [];
let live = null;
let testing = false;
let setupSeen = saved.setupSeen ?? false;

const settings = () => ({ semitones: Number(el.pitch.value), follow: Number(el.timbre.value), bypass: el.bypass.checked });

function save() {
  localStorage.setItem('ajustes', JSON.stringify({
    semitones: Number(el.pitch.value), follow: Number(el.timbre.value), mic: el.mic.value, out: el.out.value, monitor: el.monitor.checked, setupSeen,
  }));
}

function showPitch() {
  const st = Number(el.pitch.value);
  const text = Math.abs(st).toLocaleString('es');
  el.value.textContent = st > 0 ? `+${text}` : st < 0 ? `−${text}` : '0';
  el.value.classList.toggle('long', el.value.textContent.length > 3);
  el.timbre.style.setProperty('--fill', `${(el.timbre.value / el.timbre.max) * 100}%`);
  el.unit.textContent = Math.abs(st) === 1 ? 'semitono' : 'semitonos';
  el.pitch.setAttribute('aria-valuetext', `${st} semitonos`);
  el.hint.textContent = st === 0 ? 'Tu voz sale sin cambios.'
    : Math.abs(st) <= 5 ? 'Zona natural: aquí el cambio suena más creíble.'
    : 'Cambio fuerte: puede notarse el efecto.';
  live?.node.port.postMessage(settings());
}

function showStatus(text, error = false) {
  el.status.textContent = text;
  el.status.classList.toggle('error', error);
}

async function listDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const fill = (select, kind, wanted) => {
    let list = devices.filter((d) => d.kind === kind && d.deviceId !== 'communications');
    if (kind === 'audioinput') {
      const real = list.filter((d) => !VIRTUAL.test(d.label));
      if (real.length) list = real;
    }
    select.replaceChildren(...list.map((d) =>
      new Option(d.deviceId === 'default' ? 'Predeterminado de Windows' : d.label, d.deviceId)));
    if (list.some((d) => d.deviceId === wanted)) select.value = wanted;
    return list;
  };
  fill(el.mic, 'audioinput', el.mic.value || saved.mic);
  const outs = fill(el.out, 'audiooutput', el.out.value || saved.out);
  if (!el.out.dataset.ready) {
    el.out.dataset.ready = '1';
    const virtual = outs.filter((d) => VIRTUAL.test(d.label) && d.deviceId !== 'default');
    const cable = virtual.find((d) => CABLE.test(d.label)) ?? virtual[0];
    if (cable && !outs.some((d) => d.deviceId === saved.out)) el.out.value = cable.deviceId;
  }
  showRoute();
  checkVoicemod();
}

function virtualMic() {
  const chosen = el.out.selectedOptions[0]?.text ?? '';
  const driver = chosen.match(/\(.*\)/)?.[0];
  return inputs.find((d) => driver && d.label.includes(driver))?.label ?? chosen.replace(/\binput\b/i, 'Output');
}

function showRoute() {
  if (VIRTUAL.test(el.out.selectedOptions[0]?.text ?? '')) {
    el.route.textContent = `En la app donde quieras usar esta voz, elige el micrófono «${virtualMic()}».`;
  } else if (hasCable()) {
    const cable = [...el.out.options].find((o) => CABLE.test(o.text) || /voicemeeter/i.test(o.text));
    el.route.textContent = `Así solo lo oyes tú. Para usarla en otras apps, envía la voz a «${cable.text}».`;
  } else {
    const button = Object.assign(document.createElement('button'), { className: 'link', textContent: 'instala el micrófono virtual' });
    button.onclick = openSetup;
    el.route.replaceChildren('Para usar esta voz en otras apps, ', button, '.');
  }
}

function setupStep(title, text, go, close) {
  el.setupTitle.textContent = title;
  el.setupText.textContent = text;
  el.setupGo.hidden = !go;
  el.setupGo.textContent = go;
  el.setupClose.hidden = !close;
  el.setupClose.textContent = close;
}

function openSetup() {
  setupStep('Un último paso para usar tu voz en otras apps',
    'Tu PC necesita un micrófono virtual para que los demás programas reciban tu voz cambiada. Ya viene incluido y se instala una sola vez. Windows te pedirá permiso: pulsa Sí.',
    'Instalar micrófono virtual', 'Ahora no');
  if (!el.setup.open) el.setup.showModal();
}

async function installCable() {
  setupStep('Instalando el micrófono virtual', 'Puede tardar un minuto. Si Windows pide permiso, pulsa Sí.', '', '');
  const result = await window.cable.install();
  if (result === 'ready') {
    await listDevices();
    const cable = [...el.out.options].find((o) => CABLE.test(o.text));
    if (cable) {
      el.out.value = cable.value;
      el.out.onchange();
      setupStep('Listo', `En la app donde quieras usar tu voz cambiada, elige el micrófono «${virtualMic()}». Solo tienes que hacerlo una vez en cada app.`, '', 'Entendido');
      return;
    }
  }
  if (result === 'ready' || result === 'restart') {
    setupStep('Reinicia el PC para terminar', 'El micrófono virtual ya está instalado. Reinicia el PC y abre de nuevo Vozkin.', '', 'Entendido');
  } else if (result === 'denied') {
    setupStep('Falta tu permiso', 'Sin él, Windows no puede instalar el micrófono virtual. Inténtalo otra vez y pulsa Sí.', 'Intentar otra vez', 'Ahora no');
  } else {
    setupStep('No se pudo instalar', 'Reinicia el PC e inténtalo otra vez.', 'Intentar otra vez', 'Ahora no');
  }
}

async function checkVoicemod() {
  const used = /voicemod/i.test(el.out.selectedOptions[0]?.text ?? '');
  el.conflict.hidden = !(used && await window.voicemod.running());
  el.route.hidden = !el.conflict.hidden;
}

async function start() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: el.mic.value ? { exact: el.mic.value } : undefined,
      channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    },
  });
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  try {
    await ctx.audioWorklet.addModule('worklet.js');
    await ctx.setSinkId(el.out.value === 'default' ? '' : el.out.value);
    const node = new AudioWorkletNode(ctx, 'pitch', {
      channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [2], processorOptions: settings(),
    });
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
    const tap = ctx.createMediaStreamDestination();
    node.connect(tap);
    const player = new Audio();
    player.srcObject = tap.stream;
    node.port.onmessage = ({ data }) => showLive(data);
    stream.getAudioTracks()[0].onended = () => { stop(); showStatus('El micrófono se ha desconectado.', true); };
    await ctx.resume();
    live = { ctx, stream, node, player, tap };
    applyMonitor();
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close();
    throw err;
  }
}

function stop() {
  if (!live) return;
  live.player.pause();
  live.player.srcObject = null;
  live.node.port.onmessage = null;
  live.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  live.ctx.close();
  live = null;
  setLevel(0);
  showPower();
  showStatus(OFF);
}

function showPower() {
  el.power.textContent = live ? 'Desactivar' : 'Activar';
  el.power.setAttribute('aria-pressed', String(!!live));
}

function applyMonitor() {
  if (!live) return;
  if (el.monitor.checked && !testing) live.player.play().catch(() => {});
  else live.player.pause();
}

let shownF0 = 0, lastText = 0;
function showLive({ peak, f0, ratio, latency }) {
  const db = 20 * Math.log10(peak + 1e-6);
  setLevel(Math.min(1, Math.max(0, (db + 50) / 45)));
  if (f0) shownF0 = shownF0 ? shownF0 * 0.85 + f0 * 0.15 : f0;
  if (testing || performance.now() - lastText < 250) return;
  lastText = performance.now();
  const { ctx } = live;
  const ms = Math.round((latency + ctx.baseLatency + ctx.outputLatency) * 1000);
  const to = el.bypass.checked ? shownF0 : shownF0 * ratio;
  const voice = shownF0 ? `Tu voz ${Math.round(shownF0)} Hz, sale a ${Math.round(to)} Hz` : 'Habla para probar';
  showStatus(`${voice}. Retardo aproximado ${ms} ms.`);
}

function explain(err) {
  if (err.name === 'NotAllowedError') return 'Windows bloquea el micrófono. Permítelo en Configuración > Privacidad y seguridad > Micrófono.';
  if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') return 'No encuentro ese dispositivo. Elige otro de la lista.';
  if (err.name === 'NotReadableError') return 'Otra app tiene ocupado el micrófono. Ciérrala o elige otro.';
  return `No se pudo activar: ${err.message}`;
}

async function turnOn() {
  el.power.disabled = true;
  shownF0 = 0;
  try {
    await start();
  } catch (err) {
    showStatus(explain(err), true);
  }
  el.power.disabled = false;
  showPower();
}

async function recordTest() {
  el.test.disabled = true;
  try {
    if (!live) await turnOn();
    if (!live) return;
    testing = true;
    applyMonitor();
    const recorder = new MediaRecorder(live.tap.stream);
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((r) => { recorder.onstop = r; });
    recorder.start();
    for (let s = 5; s > 0; s--) {
      showStatus(`Habla ahora. Grabando: ${s}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (recorder.state !== 'inactive') recorder.stop();
    await done;
    showStatus('Así te oyen los demás.');
    const url = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
    const audio = new Audio(url);
    const ended = new Promise((r) => { audio.onended = audio.onerror = r; });
    await audio.play();
    await ended;
    URL.revokeObjectURL(url);
  } catch (err) {
    showStatus(`No se pudo hacer la prueba: ${err.message}`, true);
  } finally {
    testing = false;
    el.test.disabled = false;
    applyMonitor();
    if (!live) showStatus(OFF);
  }
}

el.closeVoicemod.onclick = async () => {
  el.closeVoicemod.disabled = true;
  const still = await window.voicemod.close();
  el.closeVoicemod.disabled = false;
  await listDevices();
  if (still) showStatus('No pude cerrar Voicemod. Ciérralo desde su icono junto al reloj.', true);
  else if (live) { stop(); await turnOn(); }
};
setInterval(checkVoicemod, 10000);

el.setupGo.onclick = installCable;
el.setupClose.onclick = () => el.setup.close();
el.setup.oncancel = (e) => { if (el.setupClose.hidden) e.preventDefault(); };
el.setup.onclose = () => { setupSeen = true; save(); };

el.test.onclick = recordTest;
el.timbre.oninput = () => { showPitch(); save(); };
el.power.onclick = () => (live ? stop() : turnOn());
el.pitch.oninput = () => { showPitch(); save(); };
el.reset.onclick = () => { el.pitch.value = 0; showPitch(); save(); };
el.bypass.onchange = showPitch;
el.monitor.onchange = () => { applyMonitor(); save(); };
for (const select of [el.mic, el.out]) {
  select.onchange = () => {
    showRoute();
    checkVoicemod();
    save();
    if (live) { stop(); turnOn(); }
  };
}
navigator.mediaDevices.ondevicechange = listDevices;

el.pitch.value = saved.semitones ?? 0;
el.timbre.value = saved.follow ?? 0.35;
el.monitor.checked = saved.monitor ?? false;
showPitch();
showStatus(OFF);
await listDevices();
await turnOn();
if (!hasCable() && !setupSeen) openSetup();
