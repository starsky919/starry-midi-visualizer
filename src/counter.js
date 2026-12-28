// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

import { createCanvas, registerFont } from 'canvas';
import { msToTickByIndex } from './midifile.js';

const CUSTOM_FONT_FAMILY = 'SMVCounterCustom';

export class Counter {
  constructor(config) {
    this.enable = Boolean(config.counter);
    this.font = config.font;
    this.fontfile = config.fontfile;
    this.fontSize = config.fontsize;
    this.textColor = config.txcolor;
    this.borderWidth = config.bdwidth;
    this.borderColor = config.bdcolor;
    this.padding = Math.round(this.fontSize / 4);

    this.noteCount = 0;
    this.polyphony = 0;
    this.rendered = 0;
    this.notesPerFrame = new Uint32Array(Math.max(1, Math.round(config.framerate)));

    this.maxW = config.resolution[0];
    this.maxH = config.resolution[1];
    this.cav = null;
    this.ctx = null;
    this.cachedPixels = null;
    this.lastDrawnCount = -1;

    if (this.enable) {
      if (this.fontfile) {
        registerFont(this.fontfile, { family: CUSTOM_FONT_FAMILY });
        this.font = CUSTOM_FONT_FAMILY;
      }
      this.initSurface(
        Math.min(this.maxW, Math.ceil(this.fontSize * 8 + this.padding * 2)),
        Math.min(this.maxH, Math.ceil(this.fontSize * 1.5 + this.padding * 2)),
      );
    }
  }

  initSurface(w, h) {
    this.cav = createCanvas(w, h);
    this.ctx = this.cav.getContext('2d');
    this.ctx.font = `${this.fontSize}px ${this.font}`;
    this.ctx.textBaseline = 'top';
    this.ctx.textAlign = 'left';
    this.lastDrawnCount = -1;
  }

  prepare(midiData, keys, startTimeMs, framerate) {
    if (startTimeMs < 0) return;

    const totalFrames = Math.round(framerate);
    let currentTime = startTimeMs - 1000;

    for (let frame = 0; frame < totalFrames; frame++) {
      const frameIndex = frame % this.notesPerFrame.length;
      this.notesPerFrame[frameIndex] = 0;

      const currentTick = msToTickByIndex(midiData, currentTime, 0)[0];
      let frameHits = 0;

      for (let keyCode = 0; keyCode < 128; keyCode++) {
        const midiKey = midiData.keys[keyCode];
        const rk = keys[keyCode];
        let hits = 0;

        while (rk.hitCursor < midiKey.noteCount) {
          if (midiKey.startTick[rk.hitCursor] > currentTick) break;
          hits++;
          rk.hitCursor++;
        }

        while (rk.endCursor < midiKey.noteCount) {
          if (midiKey.endTick[rk.endCursor] >= currentTick) break;
          rk.endCursor++;
        }

        frameHits += hits;
      }

      this.noteCount += frameHits;
      this.notesPerFrame[frameIndex] = frameHits;
      currentTime += 1000 / framerate;
    }
  }

  resetFrame(frameIndex) {
    this.notesPerFrame[frameIndex % this.notesPerFrame.length] = 0;
    this.polyphony = 0;
    this.rendered = 0;
  }

  addHits(frameIndex, hits) {
    this.noteCount += hits;
    this.notesPerFrame[frameIndex % this.notesPerFrame.length] += hits;
  }

  getNPS() {
    let sum = 0;
    for (let i = 0; i < this.notesPerFrame.length; i++) {
      sum += this.notesPerFrame[i];
    }
    return sum;
  }

  draw(targetCanvas) {
    if (!this.enable) return;

    if (this.noteCount !== this.lastDrawnCount) {
      const text = String(this.noteCount);
      const neededW = Math.min(this.maxW, Math.ceil(this.ctx.measureText(text).width + this.padding * 2 + this.borderWidth * 2));
      if (neededW > this.cav.width) {
        this.initSurface(neededW, this.cav.height);
      }

      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.cav.width, this.cav.height);

      if (this.borderColor && this.borderWidth > 0) {
        ctx.lineWidth = this.borderWidth;
        ctx.strokeStyle = this.borderColor;
        ctx.strokeText(text, this.padding, this.padding);
      }

      ctx.fillStyle = this.textColor;
      ctx.fillText(text, this.padding, this.padding);

      const img = ctx.getImageData(0, 0, this.cav.width, this.cav.height);
      this.cachedPixels = new Uint32Array(img.data.buffer, img.data.byteOffset, this.cav.width * this.cav.height);
      this.lastDrawnCount = this.noteCount;
    }

    if (this.cachedPixels) {
      targetCanvas.drawImage32(this.cachedPixels, this.cav.width, this.cav.height, 0, 0);
    }
  }
}

export default Counter;
