{
const $ = id => document.getElementById(id);
const M = window.Mediabunny;
if (M && window.MediabunnyMp3Encoder) MediabunnyMp3Encoder.registerMp3Encoder();
const downloads = window.claude?.use ? claude.use('downloads') : null;

const TOOLS = {
  mp3: { pick: 'Choose a video', hint: 'MP4, MOV, WebM, or a sound file', accept: 'video/*,audio/*', go: 'Make MP3' },
  compress: { pick: 'Choose a video', hint: 'MP4, MOV or WebM', accept: 'video/*', go: 'Make it smaller' },
  vertical: { pick: 'Choose a video', hint: 'MP4, MOV or WebM', accept: 'video/*', go: 'Make vertical video' },
  thumbnail: { pick: 'Choose a picture', hint: 'JPG, PNG or WebP', accept: 'image/*', go: 'Make thumbnail' },
};
const BITRATE = { 1080: 5e6, 720: 2.5e6, 360: 8e5 };
let tool, file, meta, fileUrl, outUrl, job;

const value = name => document.querySelector(`input[name=${name}]:checked`).value;
const even = n => Math.max(2, Math.round(n / 2) * 2);
const mb = bytes => bytes < 1e6 ? Math.max(1, Math.round(bytes / 1e3)) + ' KB' : (bytes / 1e6).toFixed(1) + ' MB';
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

// The part of a w × h picture kept when it fills a box; pos is 0 to 1 along the side that is cut.
function cropRect(w, h, boxW, boxH, pos) {
  const scale = Math.min(w / boxW, h / boxH), width = boxW * scale, height = boxH * scale;
  return { left: (w - width) * pos, top: (h - height) * pos, width, height };
}

function compressPlan() {
  const short = Math.min(+value('res'), Math.min(meta.w, meta.h)), scale = short / Math.min(meta.w, meta.h);
  const step = [360, 720, 1080].find(s => short <= s);
  // Never above 70% of the original's rate, so the new file is really smaller.
  const rate = Math.min(BITRATE[step], file.size * 8 / meta.seconds * 0.7) * value('care');
  return { width: even(meta.w * scale), height: even(meta.h * scale), rate: Math.max(1e5, Math.round(rate)) };
}

function box() {
  if (tool === 'vertical') return value('vsize') === '1080' ? [1080, 1920] : [720, 1280];
  return tool === 'thumbnail' ? value('tsize').split('x').map(Number) : [meta.w || 16, meta.h || 9];
}

function clearResult() {
  if (outUrl) URL.revokeObjectURL(outUrl);
  outUrl = null;
  $('done').hidden = true;
  $('msg').textContent = '';
}

function stopJob() {
  const old = job;
  job = null;
  old?.cancel?.();
  $('busy').hidden = true;
}

function refresh() {
  const t = TOOLS[tool], shaped = tool === 'vertical' || tool === 'thumbnail';
  document.querySelectorAll('[data-tool]').forEach(e => { e.hidden = e.dataset.tool !== tool; });
  document.querySelectorAll('#tabs a').forEach(a => a.hash === '#' + tool ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('fitting').hidden = !shaped;
  $('posbox').hidden = value('fit') !== 'cover';
  $('pick').textContent = t.pick;
  $('hint').textContent = t.hint;
  $('file').accept = t.accept;
  $('drop').hidden = !!meta;
  $('view').hidden = !meta;
  $('go').hidden = !!job;
  $('go').disabled = !meta;
  $('go').textContent = meta ? t.go : 'Choose a file first';
  if (!meta) return;

  const [w, h] = box(), el = $('frame').firstChild;
  $('frame').style.cssText = meta.w ? `aspect-ratio:${w}/${h};width:min(100%,${Math.round(400 * w / h)}px)` : 'width:100%;height:54px';
  el.style.objectFit = shaped ? value('fit') : 'contain';
  el.style.objectPosition = `${$('pos').value}% ${$('pos').value}%`;
  let about = [file.name, mb(file.size), meta.w && `${meta.w} × ${meta.h}`, meta.seconds && clock(meta.seconds)].filter(Boolean).join(', ');
  if (tool === 'compress') {
    const p = compressPlan();
    about += `. New file: ${p.width} × ${p.height}, about ${mb((p.rate + 128e3) * meta.seconds / 8)}`;
  }
  $('about').textContent = about;
}

function forget() {
  stopJob();
  clearResult();
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  file = meta = fileUrl = null;
  $('frame').replaceChildren();
  $('file').value = '';
}

function openTool() {
  const next = TOOLS[location.hash.slice(1)] ? location.hash.slice(1) : tool || 'mp3';
  if (next === tool) return;
  const picture = t => t === 'thumbnail';
  if (picture(next) !== picture(tool) || (meta && !meta.w && next !== 'mp3')) forget();
  stopJob();
  clearResult();
  tool = next;
  refresh();
}

async function load(f) {
  forget();
  refresh();
  if (!f) return;
  $('msg').textContent = 'Opening…';
  const url = URL.createObjectURL(f), token = fileUrl = url;
  let found, el, input;
  try {
    if (tool === 'thumbnail') {
      el = new Image();
      el.alt = 'Your picture';
      el.src = url;
      await el.decode();
      found = { w: el.naturalWidth, h: el.naturalHeight };
    } else {
      input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS });
      const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
      if (tool !== 'mp3' && !video) throw new Error('no video');
      found = { seconds: await input.computeDuration(), audio: !!audio, w: video ? await video.getDisplayWidth() : 0, h: video ? await video.getDisplayHeight() : 0 };
      el = document.createElement(video ? 'video' : 'audio');
      el.src = url;
      el.controls = true;
      el.playsInline = true;
    }
  } catch (e) {
    console.warn(e);
    if (fileUrl === token) { forget(); refresh(); $('msg').textContent = "This file couldn't be opened. Try an MP4 video, or a JPG or PNG picture."; }
    return;
  } finally {
    input?.dispose();
  }
  if (fileUrl !== token) return; // another file was chosen meanwhile
  file = f;
  meta = found;
  $('frame').replaceChildren(el);
  $('msg').textContent = tool === 'mp3' && !meta.audio ? 'This video has no sound, so there is nothing to save as MP3.' : '';
  refresh();
}

async function makePicture() {
  const [w, h] = box(), img = $('frame').firstChild, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = w;
  c.height = h;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  if (value('fit') === 'cover') {
    const r = cropRect(meta.w, meta.h, w, h, $('pos').value / 100);
    g.drawImage(img, r.left, r.top, r.width, r.height, 0, 0, w, h);
  } else {
    const s = Math.min(w / meta.w, h / meta.h);
    g.drawImage(img, (w - meta.w * s) / 2, (h - meta.h * s) / 2, meta.w * s, meta.h * s);
  }
  const blob = await new Promise(done => c.toBlob(done, 'image/jpeg', 0.92));
  if (!blob) throw new Error('no picture');
  return { blob, ext: 'jpg', tag: `${w}x${h}` };
}

async function makeMedia(mine) {
  const mp3 = tool === 'mp3', video = { codec: 'avc', forceTranscode: true, allowTransformationMetadata: false };
  let tag = '';
  if (mp3) {
    if (!meta.audio) throw Object.assign(new Error(), { say: 'This video has no sound, so there is nothing to save as MP3.' });
  } else if (tool === 'compress') {
    const p = compressPlan();
    Object.assign(video, { width: p.width, height: p.height, fit: 'fill', quality: new M.Quality({ bitrate: p.rate }) });
    tag = Math.min(p.width, p.height) + 'p';
  } else {
    const [width, height] = box(), fit = value('fit');
    Object.assign(video, { width, height, fit, quality: new M.Quality({ bitrate: width === 1080 ? 8e6 : 4e6 }) });
    if (fit === 'cover') {
      const r = cropRect(meta.w, meta.h, width, height, $('pos').value / 100);
      video.crop = { left: Math.round(r.left), top: Math.round(r.top), width: Math.floor(r.width), height: Math.floor(r.height) };
    }
    tag = '9x16';
  }
  if (!mp3 && !(await M.canEncodeVideo('avc', { width: video.width, height: video.height })))
    throw Object.assign(new Error(), { say: "This browser can't make MP4 videos. Open this page in the latest Chrome or Safari." });

  const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
  try {
    // shortcut: the new file is held in memory, stream it to disk if people bring videos of an hour or more
    const target = new M.BufferTarget();
    const output = new M.Output({ format: mp3 ? new M.Mp3OutputFormat() : new M.Mp4OutputFormat(), target });
    const conv = await M.Conversion.init({
      input, output, tracks: 'primary',
      video: mp3 ? { discard: true } : video,
      audio: mp3 ? { codec: 'mp3', numberOfChannels: 2, sampleRate: 44100, quality: new M.Quality({ bitrate: value('kbps') * 1000 }) } : {},
    });
    const lost = conv.discardedTracks.filter(d => d.reason !== 'discarded_by_user');
    if (!conv.isValid || lost.some(d => mp3 || d.track.type === 'video'))
      throw Object.assign(new Error(lost.map(d => d.reason).join()), { say: "This browser can't read the format of this file. Try the latest Chrome or Safari, or an MP4 (H.264) file." });
    if (job !== mine) return null;
    mine.cancel = () => conv.cancel();
    conv.onProgress = p => {
      if (job !== mine) return;
      $('bar').value = p;
      $('pct').textContent = `${Math.floor(p * 100)}% done. Keep this page open.`;
    };
    await conv.execute();
    return { blob: new Blob([target.buffer], { type: mp3 ? 'audio/mpeg' : 'video/mp4' }), ext: mp3 ? 'mp3' : 'mp4', tag, silent: lost.length > 0 };
  } finally {
    input.dispose();
  }
}

async function run() {
  if (!meta || job) return;
  clearResult();
  const mine = job = {};
  $('bar').value = 0;
  $('pct').textContent = 'Starting…';
  $('busy').hidden = false;
  refresh();
  try {
    const out = tool === 'thumbnail' ? await makePicture() : await makeMedia(mine);
    if (job !== mine || !out) return;
    const base = file.name.replace(/\.[^.]*$/, '') || 'file';
    outUrl = URL.createObjectURL(out.blob);
    const link = $('save');
    link.href = outUrl;
    link.download = `${base}${out.tag && '-' + out.tag}.${out.ext}`;
    link.blob = out.blob;
    $('dname').textContent = 'Your file is ready';
    $('dinfo').textContent = `${link.download}, ${mb(out.blob.size)}` + (tool === 'compress' ? ` (was ${mb(file.size)})` : '') + (out.silent ? ". The sound couldn't be kept in this browser." : '');
    $('done').hidden = false;
  } catch (e) {
    if (job !== mine) return;
    console.warn(e);
    $('msg').textContent = e.say || "That didn't work. Your device may be low on memory: close other tabs, or try a shorter video.";
  } finally {
    if (job === mine) { job = null; $('busy').hidden = true; refresh(); }
  }
}

$('file').addEventListener('change', e => load(e.target.files[0]));
$('change').addEventListener('click', () => { forget(); refresh(); });
$('stop').addEventListener('click', () => { stopJob(); refresh(); });
$('form').addEventListener('submit', e => { e.preventDefault(); run(); });
$('form').addEventListener('input', () => { stopJob(); clearResult(); refresh(); });
$('bench').addEventListener('dragover', e => { e.preventDefault(); $('bench').classList.add('drag'); });
$('bench').addEventListener('dragleave', () => $('bench').classList.remove('drag'));
$('bench').addEventListener('drop', e => { e.preventDefault(); $('bench').classList.remove('drag'); load(e.dataTransfer.files[0]); });
// On claude.ai the viewer's own save dialog is needed; anywhere else the plain download link works.
$('save').addEventListener('click', async e => {
  if (!downloads) return;
  e.preventDefault();
  const { download: filename, blob: data } = e.currentTarget;
  try {
    const d = await downloads;
    if (!d) throw new Error('unavailable');
    await d.save({ filename, data });
    $('msg').textContent = 'Saved.';
  } catch (err) {
    console.warn(err);
    $('msg').textContent = !err.code || /unavailable|not_|capability/.test(err.code)
      ? "Files can't be saved from here. Open this page in Chrome or Safari and try again."
      : "The file wasn't saved. Tap Save to try again.";
  }
});
document.querySelectorAll('#tabs a').forEach(a => a.addEventListener('click', e => {
  e.preventDefault(); // keeps the page from jumping
  history.replaceState(null, '', a.hash);
  openTool();
}));
addEventListener('hashchange', openTool);
openTool();
if (!M) $('msg').textContent = 'Part of this page did not load. Check your internet and reload.';
}
