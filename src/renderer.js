// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

import { Canvas, parseColor } from './canvas.js';
import {
  Colors,
  BorderColors,
  ShadowColors,
  HighlightColors,
  WHITE_KEY_COLOR,
  BLACK_KEY_COLOR,
  WHITE_KEY_BORDER,
  WHITE_KEY_SHADOW,
  BLACK_KEY_BORDER,
  RenderKey,
  getChannel,
  getTrack,
  isBlackKey,
} from './components.js';
import { Counter } from './counter.js';

const COLOR_COUNT = Colors.length;

const WHITE_KEY_W = 60;
const KEYBOARD_W = WHITE_KEY_W * 75;
const OCTAVE_W = WHITE_KEY_W * 7;
const BLACK_KEY_W = Math.trunc(OCTAVE_W / 12);
const KEY_X_MAP = [0, 35, 60, 105, 120, 180, 215, 240, 280, 300, 345, 360];

const keyMap = new Uint8Array(128);
const keyX = new Int32Array(128);

{
  let idx = 0;
  for (let i = 0; i < 128; i++) {
    if (!isBlackKey(i)) keyMap[idx++] = i;
  }
  for (let i = 0; i < 128; i++) {
    if (isBlackKey(i)) keyMap[idx++] = i;
  }
  for (let i = 0; i < 128; i++) {
    keyX[i] = Math.trunc(i / 12) * OCTAVE_W + KEY_X_MAP[i % 12];
  }
}

export class Renderer {
  constructor(smv) {
    const {
      resolution,
      framerate,
      bgcolor,
      keyh,
      line,
      colormode,
      border,
      highlight,
      notespeed,
    } = smv.config;

    this.smv = smv;
    this.width = resolution[0];
    this.height = resolution[1];
    this.cav = new Canvas(this.width, this.height);

    this.framerate = framerate;
    this.bgColor = parseColor(bgcolor);
    this.keyh = keyh;
    this.hasLine = Boolean(line);
    this.lineColor = parseColor(line);
    this.colormode = colormode;
    this.border = border;
    this.highlight = highlight;
    this.notespeed = notespeed;
    this.keyboardY = this.height - this.keyh;
    this.lineWidth = Math.trunc(this.keyh / 20);
    this.borderWidth = Math.max(1, Math.round(this.width / 1920));
    this.shadowHIdle = Math.trunc(this.keyh / 20);
    this.shadowHPressed = Math.trunc(this.keyh / 35);
    this.pixelsPerTick = 0;

    this.allKeys = new Array(128);
    this.counter = new Counter(smv.config);
  }

  convert(val) {
    return Math.trunc(val * this.width / KEYBOARD_W);
  }

  initialize() {
    const blackKeyH = Math.trunc(this.keyh * 13 / 20);

    for (let i = 0; i < 128; i++) {
      const black = isBlackKey(i);
      const x = this.convert(keyX[i]) + (black ? this.borderWidth : 0);
      const h = black ? blackKeyH : this.keyh;
      this.allKeys[i] = new RenderKey(i, black, x, 0, h);
    }

    for (let i = 0; i < 127; i++) {
      const mod = i % 12;
      if (mod === 1 || mod === 3 || mod === 6 || mod === 8 || mod === 10) {
        this.allKeys[i].width = this.convert(BLACK_KEY_W);
      } else if (mod === 4 || mod === 11) {
        this.allKeys[i].width = this.allKeys[i + 1].x - this.allKeys[i].x - this.borderWidth;
      } else {
        this.allKeys[i].width = this.allKeys[i + 2].x - this.allKeys[i].x - this.borderWidth;
      }
    }
    this.allKeys[127].width = this.width - this.allKeys[127].x;

    this.cav.clear(this.bgColor);
    this.drawKeys();
  }

  drawNotes(ki, currentTick, screenTop, frameIndex) {
    const keyCode = keyMap[ki];
    const midiKey = this.smv.midiData.keys[keyCode];
    const count = midiKey.noteCount;
    const rk = this.allKeys[keyCode];

    if (count === 0) {
      rk.pressed = false;
      return;
    }

    const { startTick, endTick, attrs } = midiKey;
    const cav = this.cav;
    const ppt = this.pixelsPerTick;
    const ky = this.keyboardY;
    const bw = this.borderWidth;
    const byTrack = this.colormode === 'track';
    const topInt = Math.trunc(screenTop);

    let hits = 0;
    while (rk.hitCursor < count) {
      if (startTick[rk.hitCursor] > currentTick) break;
      hits++;
      rk.hitCursor++;
    }

    while (rk.endCursor < count) {
      if (endTick[rk.endCursor] >= currentTick) break;
      rk.endCursor++;
    }

    let polyphony = 0;
    let rendered = 0;
    rk.pressed = false;

    for (let i = rk.endCursor; i < count; i++) {
      const s = startTick[i];
      const e = endTick[i];
      if (e === s) continue;

      const startY = s * ppt;
      if (startY > screenTop) break;

      const endY = e * ppt;
      const y = topInt - Math.trunc(endY);
      if (y >= ky) continue;

      rendered++;

      const bottomY = topInt - Math.trunc(startY);
      const h = bottomY > y ? bottomY - y : 1;

      const a = attrs[i];
      const colorIndex = (byTrack ? getTrack(a) : getChannel(a)) % COLOR_COUNT;
      let noteColor = Colors[colorIndex];

      if (bottomY >= ky) {
        polyphony++;
        rk.pressed = true;
        rk.colorIndex = colorIndex;
        if (this.highlight) {
          noteColor = HighlightColors[colorIndex];
        }
      }

      if (this.border) {
        if (h <= 2 * bw) {
          cav.fill(rk.x, y, rk.width, h, BorderColors[colorIndex]);
        } else {
          cav.fillBordered(rk.x, y, rk.width, h, bw, BorderColors[colorIndex], noteColor);
        }
      } else {
        cav.fill(rk.x, y, rk.width, h, noteColor);
      }
    }

    this.counter.addHits(frameIndex, hits);
    this.counter.polyphony += polyphony;
    this.counter.rendered += rendered;
  }

  drawWhiteKey(i) {
    const keyCode = keyMap[i];
    const rk = this.allKeys[keyCode];
    const keyColor = rk.pressed ? Colors[rk.colorIndex] : WHITE_KEY_COLOR;
    const shadowColor = rk.pressed ? ShadowColors[rk.colorIndex] : WHITE_KEY_SHADOW;
    const shadowH = rk.pressed ? this.shadowHPressed : this.shadowHIdle;

    this.cav.fill(rk.x, this.keyboardY, rk.width + 1, rk.height, keyColor);
    this.cav.fill(rk.x, this.height - shadowH, rk.width + 1, shadowH, shadowColor);

    if (rk.keyCode === 127) return;
    this.cav.fill(rk.x + rk.width, this.keyboardY, this.borderWidth, rk.height, WHITE_KEY_BORDER);
  }

  drawBlackKey(i) {
    const keyCode = keyMap[i];
    const rk = this.allKeys[keyCode];
    const keyColor = rk.pressed ? Colors[rk.colorIndex] : BLACK_KEY_COLOR;
    const bc = rk.pressed ? BorderColors[rk.colorIndex] : BLACK_KEY_BORDER;
    const bw = this.borderWidth;

    this.cav.fill(rk.x, this.keyboardY, rk.width, rk.height, bc);
    this.cav.fill(rk.x + bw, this.keyboardY, rk.width - 2 * bw, rk.height - bw, keyColor);

    if (!this.hasLine) {
      this.cav.fill(rk.x, this.keyboardY, rk.width, bw, WHITE_KEY_BORDER);
    }
  }

  drawKeys() {
    for (let i = 0; i < 75; i++) {
      this.drawWhiteKey(i);
    }
    const bw = this.borderWidth;
    this.cav.fill(0, this.keyboardY - (bw >> 1), this.width, bw, WHITE_KEY_BORDER);
    if (this.hasLine) {
      this.cav.fill(0, this.keyboardY - this.lineWidth + bw, this.width, this.lineWidth, this.lineColor);
    }
    for (let i = 75; i < 128; i++) {
      this.drawBlackKey(i);
    }
  }

  render(frameIndex, currentTick) {
    const screenTop = currentTick * this.pixelsPerTick + this.keyboardY;
    this.counter.resetFrame(frameIndex);

    this.cav.clear(this.bgColor);
    for (let i = 0; i < 75; i++) {
      this.drawNotes(i, currentTick, screenTop, frameIndex);
    }
    for (let i = 75; i < 128; i++) {
      this.drawNotes(i, currentTick, screenTop, frameIndex);
    }
    this.drawKeys();
    this.counter.draw(this.cav);
  }
}

export default Renderer;