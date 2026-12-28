// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

import ProgressBar from 'progress';
import { ByteReader, RingQueue } from './utils.js';
import { packNoteAttrs, getTrack } from './components.js';

const DEFAULT_TEMPO = {
  index: 0,
  tick: 0,
  value: 500000,
  time: 0,
  bpm: 120,
  msPerTick: 0,
  ticksPerMs: 0,
};

const DEFAULT_TIME_SIG = {
  tick: 0,
  time: 0,
  numerator: 4,
  denominator: 4,
};

function fail(msg) {
  console.log(`Error: Invalid or unsupported MIDI file${msg ? `: ${msg}` : ''}`);
  process.exit(0);
}

function checkTrackEvents(br, dst) {
  let lastEventType = 0;

  while (true) {
    if (br.readVLQ() < 0) fail('invalid variable-length quantity');

    const eventTypeByte = br.readUint8();
    if (eventTypeByte < 0) fail('unexpected EOF');

    if (eventTypeByte === 0xF0 || eventTypeByte === 0xF7) {
      lastEventType = 0;
      const dataLen = br.readVLQ();
      if (dataLen < 0 || !br.discard(dataLen)) fail('unexpected EOF');
    } else if (eventTypeByte === 0xFF) {
      lastEventType = 0;
      const metaType = br.readUint8();
      if (metaType < 0) fail('unexpected EOF');
      const dataLen = br.readVLQ();
      if (dataLen < 0) fail('invalid variable-length quantity');

      switch (metaType) {
        case 0x00:
        case 0x59:
          if (dataLen < 2) fail('invalid meta event');
          break;
        case 0x20:
          if (dataLen < 1) fail('invalid meta event');
          break;
        case 0x2F:
          if (dataLen !== 0) fail('invalid end of track');
          return;
        case 0x51:
          if (dataLen < 3) fail('invalid tempo event');
          break;
        case 0x54:
          if (dataLen < 5) fail('invalid SMPTE offset');
          break;
        case 0x58:
          if (dataLen < 4) fail('invalid time signature');
          break;
      }

      if (!br.discard(dataLen)) fail('unexpected EOF');
    } else {
      let status;
      if (eventTypeByte < 0x80) {
        status = lastEventType;
        if (!br.unread()) fail('unexpected EOF');
      } else {
        status = eventTypeByte;
        if (status >= 0xF0) fail('invalid event');
        lastEventType = status;
      }

      switch (status >> 4) {
        case 0x9: {
          const key = br.readUint8();
          if (key < 0 || key > 0x7F) fail('invalid note key');
          const velocity = br.readUint8();
          if (velocity < 0 || velocity > 0x7F) fail('invalid note velocity');
          if (velocity > 0) dst[key]++;
          break;
        }
        case 0x8:
        case 0xA:
        case 0xB:
        case 0xE:
          if (!br.discard(2)) fail('unexpected EOF');
          break;
        case 0xC:
        case 0xD:
          if (!br.discard(1)) fail('unexpected EOF');
          break;
        default:
          fail('invalid event');
      }
    }
  }
}

function parseTrackEvents(br, midiData, trackIndex, dst) {
  const keyBuffers = new Array(128);
  for (let i = 0; i < 128; i++) keyBuffers[i] = new RingQueue(64);

  let absTicks = 0;
  let lastEventType = 0;
  const keys = midiData.keys;

  while (true) {
    const delta = br.readVLQ();
    if (delta < 0) fail('invalid variable-length quantity');
    absTicks = (absTicks + delta) >>> 0;

    const eventTypeByte = br.readUint8();
    if (eventTypeByte < 0) fail('unexpected EOF');

    if (eventTypeByte === 0xF0 || eventTypeByte === 0xF7) {
      lastEventType = 0;
      const dataLen = br.readVLQ();
      if (dataLen < 0 || !br.discard(dataLen)) fail('unexpected EOF');
    } else if (eventTypeByte === 0xFF) {
      lastEventType = 0;
      const metaType = br.readUint8();
      if (metaType < 0) fail('unexpected EOF');
      const dataLen = br.readVLQ();
      if (dataLen < 0) fail('invalid variable-length quantity');

      switch (metaType) {
        case 0x2F:
          br.discard(dataLen);
          return absTicks;
        case 0x51: {
          const value = br.readUint24();
          if (value < 0) fail('unexpected EOF');
          br.discard(dataLen - 3);
          if (value === 0) fail('invalid tempo value');
          midiData.tempos.push({
            index: 0,
            tick: absTicks,
            value,
            time: 0,
            bpm: 6e7 / value,
            msPerTick: 0,
            ticksPerMs: 0,
          });
          break;
        }
        case 0x58: {
          const nn = br.readUint8();
          const dd = br.readUint8();
          if (nn < 0 || dd < 0) fail('unexpected EOF');
          midiData.timeSigs.push({
            tick: absTicks,
            time: 0,
            numerator: nn,
            denominator: 1 << dd,
          });
          br.discard(dataLen - 2);
          break;
        }
        default:
          if (!br.discard(dataLen)) fail('unexpected EOF');
      }
    } else {
      let status;
      if (eventTypeByte < 0x80) {
        status = lastEventType;
        if (!br.unread()) fail('unexpected EOF');
      } else {
        status = eventTypeByte;
        if (status >= 0xF0) fail('invalid event');
        lastEventType = status;
      }

      switch (status >> 4) {
        case 0x8: {
          const key = br.readUint8();
          if (key < 0 || key > 0x7F) fail('invalid note key');
          if (!br.discard(1)) fail('unexpected EOF');
          const buffer = keyBuffers[key];
          if (buffer.len > 0) {
            const pos = buffer.pop();
            keys[key].endTick[pos] = absTicks;
            dst[key]++;
          }
          break;
        }
        case 0x9: {
          const key = br.readUint8();
          if (key < 0 || key > 0x7F) fail('invalid note key');
          const velocity = br.readUint8();
          if (velocity < 0) fail('unexpected EOF');
          const buffer = keyBuffers[key];
          if (velocity > 0) {
            const k = keys[key];
            const pos = k.writePos++;
            k.startTick[pos] = absTicks;
            k.attrs[pos] = packNoteAttrs(velocity, status, trackIndex);
            buffer.push(pos);
          } else if (buffer.len > 0) {
            const pos = buffer.pop();
            keys[key].endTick[pos] = absTicks;
            dst[key]++;
          }
          break;
        }
        case 0xA:
        case 0xB:
        case 0xE:
          if (!br.discard(2)) fail('unexpected EOF');
          break;
        case 0xC:
        case 0xD:
          if (!br.discard(1)) fail('unexpected EOF');
          break;
        default:
          fail('invalid event');
      }
    }
  }
}

function compareNotes(startTick, attrs, i, j) {
  const ds = startTick[i] - startTick[j];
  if (ds !== 0) return ds;
  return getTrack(attrs[i]) - getTrack(attrs[j]);
}

function swapNotes(startTick, endTick, attrs, i, j) {
  let t = startTick[i];
  startTick[i] = startTick[j];
  startTick[j] = t;

  t = endTick[i];
  endTick[i] = endTick[j];
  endTick[j] = t;

  t = attrs[i];
  attrs[i] = attrs[j];
  attrs[j] = t;
}

function sortKeyNotes(key) {
  const len = key.startTick.length;
  if (len <= 1) return;

  const { startTick, endTick, attrs } = key;
  const stack = [[0, len - 1]];

  while (stack.length > 0) {
    let [lo, hi] = stack.pop();
    while (lo < hi) {
      if (hi - lo < 16) {
        for (let i = lo + 1; i <= hi; i++) {
          const s = startTick[i];
          const e = endTick[i];
          const a = attrs[i];
          const tr = getTrack(a);
          let j = i - 1;
          while (j >= lo && (startTick[j] > s || (startTick[j] === s && getTrack(attrs[j]) > tr))) {
            startTick[j + 1] = startTick[j];
            endTick[j + 1] = endTick[j];
            attrs[j + 1] = attrs[j];
            j--;
          }
          startTick[j + 1] = s;
          endTick[j + 1] = e;
          attrs[j + 1] = a;
        }
        break;
      }

      const mid = (lo + hi) >>> 1;
      if (compareNotes(startTick, attrs, mid, lo) < 0) swapNotes(startTick, endTick, attrs, lo, mid);
      if (compareNotes(startTick, attrs, hi, lo) < 0) swapNotes(startTick, endTick, attrs, lo, hi);
      if (compareNotes(startTick, attrs, mid, hi) < 0) swapNotes(startTick, endTick, attrs, mid, hi);

      const pivotStart = startTick[hi];
      const pivotTrack = getTrack(attrs[hi]);
      let i = lo;
      let j = hi - 1;

      while (true) {
        while (startTick[i] < pivotStart || (startTick[i] === pivotStart && getTrack(attrs[i]) < pivotTrack)) i++;
        while (j >= lo && (startTick[j] > pivotStart || (startTick[j] === pivotStart && getTrack(attrs[j]) > pivotTrack))) j--;
        if (i >= j) break;
        swapNotes(startTick, endTick, attrs, i, j);
        i++;
        j--;
      }

      swapNotes(startTick, endTick, attrs, i, hi);

      if (i - lo < hi - i) {
        if (i + 1 < hi) stack.push([i + 1, hi]);
        hi = i - 1;
      } else {
        if (lo < i - 1) stack.push([lo, i - 1]);
        lo = i + 1;
      }
    }
  }
}

function normalizeEvents(list, defaultEvent) {
  if (list.length === 0) {
    list.push({ ...defaultEvent });
    return;
  }
  list.sort((a, b) => a.tick - b.tick);
  if (list[0].tick > 0) {
    list.unshift({ ...defaultEvent });
  }
}

export function findEventByTick(list, tick, index = 0) {
  let event = null;
  for (let i = index; i < list.length; i++) {
    if (list[i].tick > tick) break;
    event = list[i];
  }
  return event;
}

export function findEventByTime(list, ms, index = 0) {
  let event = null;
  for (let i = index; i < list.length; i++) {
    if (list[i].time > ms) break;
    event = list[i];
  }
  return event;
}

export function tickToMsByIndex(midiData, tick, index = 0) {
  const tempo = findEventByTick(midiData.tempos, tick, index);
  if (!tempo) {
    const msPerTick = DEFAULT_TEMPO.value / (1e3 * midiData.division);
    return [tick * msPerTick, 0];
  }
  return [tempo.time + (tick - tempo.tick) * tempo.msPerTick, tempo.index];
}

export function msToTickByIndex(midiData, ms, index = 0) {
  const tempo = findEventByTime(midiData.tempos, ms, index);
  if (!tempo) {
    const ticksPerMs = (1e3 * midiData.division) / DEFAULT_TEMPO.value;
    return [Math.round(ms * ticksPerMs), 0];
  }
  return [Math.round(tempo.tick + (ms - tempo.time) * tempo.ticksPerMs), tempo.index];
}

export function parseMidi(arrayBuffer) {
  const br = new ByteReader(arrayBuffer);
  const size = arrayBuffer.length;

  const sizeMB = Math.floor(size / 1024 / 1024 * 100) / 100;
  console.log(`File size: ${sizeMB < 1 ? '<1' : sizeMB}M (${size})`);

  if (br.readString(4) !== 'MThd') fail('invalid header');
  if (br.readUint32() !== 6) fail('invalid header');

  const type = br.readUint16();
  if (type < 0 || type > 1) fail(`type ${type}`);

  const trackCount = br.readUint16();
  if (trackCount < 0) fail('invalid header');

  const division = br.readUint16();
  if (division < 0) fail('invalid header');
  if (division & 0x8000) fail('unsupported SMPTE time division');
  if (division === 0) fail('invalid time division');

  const midiData = {
    size,
    type,
    trackCount,
    division,
    tempos: [],
    timeSigs: [],
    tracks: new Array(trackCount),
    keys: new Array(128),
    maxTick: 0,
    noteCount: 0,
  };

  const allocCounts = new Uint32Array(128);
  let offset = 14;

  const scanBar = new ProgressBar('Scanning tracks: :current / :total', {
    total: trackCount,
    stream: process.stdout,
  });

  for (let i = 0; i < trackCount; i++) {
    if (br.readString(4) !== 'MTrk') fail('invalid track');
    const trackLen = br.readUint32();
    if (trackLen < 0) fail('invalid track');

    offset += 8;
    if (trackLen > size - offset) fail('unexpected EOF');

    checkTrackEvents(br, allocCounts);

    midiData.tracks[i] = {
      index: i,
      size: trackLen,
      maxTick: 0,
      noteCount: 0,
    };

    offset += trackLen;
    scanBar.tick();
  }

  for (let k = 0; k < 128; k++) {
    const n = allocCounts[k];
    midiData.keys[k] = {
      startTick: new Uint32Array(n),
      endTick: new Uint32Array(n),
      attrs: new Uint32Array(n),
      noteCount: 0,
      writePos: 0,
    };
  }

  if (!br.seekStart(14)) fail('failed to seek');

  const parseBar = new ProgressBar('Loading tracks: :current / :total (Total notes so far: :notes)', {
    total: trackCount,
    stream: process.stdout,
  });

  const trackCounts = new Uint32Array(128);
  for (let i = 0; i < trackCount; i++) {
    br.discard(8);
    trackCounts.fill(0);

    const maxTick = parseTrackEvents(br, midiData, i, trackCounts);

    let trackNotes = 0;
    for (let k = 0; k < 128; k++) {
      const c = trackCounts[k];
      if (c > 0) {
        midiData.keys[k].noteCount += c;
        trackNotes += c;
      }
    }

    midiData.noteCount += trackNotes;
    if (maxTick > midiData.maxTick) midiData.maxTick = maxTick;
    midiData.tracks[i].maxTick = maxTick;
    midiData.tracks[i].noteCount = trackNotes;

    parseBar.tick({ notes: midiData.noteCount });
  }

  normalizeEvents(midiData.tempos, DEFAULT_TEMPO);
  let currentTime = 0;
  let prevMsPT = 0;
  let lastTick = 0;

  for (let i = 0; i < midiData.tempos.length; i++) {
    const tempo = midiData.tempos[i];
    tempo.index = i;
    tempo.msPerTick = tempo.value / (1e3 * division);
    tempo.ticksPerMs = (1e3 * division) / tempo.value;
    currentTime += (tempo.tick - lastTick) * prevMsPT;
    tempo.time = currentTime;
    prevMsPT = tempo.msPerTick;
    lastTick = tempo.tick;
  }

  normalizeEvents(midiData.timeSigs, DEFAULT_TIME_SIG);
  for (let i = 0; i < midiData.timeSigs.length; i++) {
    const ts = midiData.timeSigs[i];
    ts.time = tickToMsByIndex(midiData, ts.tick, 0)[0];
  }

  for (let k = 0; k < 128; k++) {
    sortKeyNotes(midiData.keys[k]);
  }

  return midiData;
}