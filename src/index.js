// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Writable } from 'node:stream';
import ProgressBar from 'progress';
import { sleep, formatTime, formatOutput } from './utils.js';
import { parseMidi, tickToMsByIndex, msToTickByIndex } from './midifile.js';
import { Renderer } from './renderer.js';

const pkgPath = path.resolve(import.meta.dirname, '../package.json');
const { version } = JSON.parse(await fs.readFile(pkgPath));

const barFormat = 'Progress: :pct% (:current of :total frames) Time spent: :time';

export class StarryMidiVisualizer {
  static VERSION = version;

  static defaultConfig = {
    resolution: [1920, 1080],
    framerate: 60,
    crf: 16,
    bgcolor: '#000000',
    keyh: 156,
    line: null,
    colormode: 'track',
    border: false,
    highlight: false,
    notespeed: 1,
    starttime: -1,
    duration: null,
    counter: false,
    font: 'monospace',
    fontfile: null,
    fontsize: 60,
    txcolor: '#FFFFFF',
    bdwidth: 2,
    bdcolor: '#000000',
  };

  constructor(config) {
    this.config = {
      ...StarryMidiVisualizer.defaultConfig,
      ...config,
    };
    this.fileLoaded = false;
    this.midiData = null;
    this.songTime = 0;
    this.currentTime = 0;
    this.currentTick = 0;
    this.lastTempoIndex = 0;
    this.renderer = new Renderer(this);
    this.renderer.initialize();
  }

  async loadFile(filePath) {
    const file = await fs.readFile(filePath);
    this.loadData(parseMidi(new Uint8Array(file)));
  }

  loadData(midiData) {
    this.midiData = midiData;
    this.songTime = tickToMsByIndex(this.midiData, this.midiData.maxTick, 0)[0];
    this.fileLoaded = true;
  }

  setTime(ms) {
    this.currentTime = ms;
    const [tick, tempoIndex] = msToTickByIndex(this.midiData, this.currentTime, this.lastTempoIndex);
    this.currentTick = tick;
    this.lastTempoIndex = tempoIndex;
  }

  addTime(ms) {
    this.setTime(this.currentTime + ms);
  }

  async render(filename) {
    if (!this.fileLoaded) {
      throw new Error('No file was loaded');
    }

    console.log('================');
    console.log(`StarryMidiVisualizer ${version}`);

    this.renderer.pixelsPerTick = this.renderer.height / 2 / this.midiData.division * this.config.notespeed;

    const startTimeMs = this.config.starttime * 1000;
    let totalTime = this.songTime - startTimeMs;
    if (this.config.duration && this.config.duration > 0) {
      totalTime = this.config.duration * 1000;
    } else if (startTimeMs < 0) {
      totalTime -= startTimeMs;
    }

    const frameStepMs = 1000 / this.config.framerate;
    const totalFrames = Math.ceil(totalTime / frameStepMs);

    console.log(formatOutput(
      `MIDI duration: ${formatTime(this.songTime)}\tTPQN: ${this.midiData.division}`,
      `Resolution: ${this.config.resolution.join('x')}\tFramerate: ${this.config.framerate}fps`,
      `Note speed: ${this.config.notespeed}\tKeyboard height: ${this.config.keyh}px`,
    ));
    console.log('================');

    for (let i = 0; i < 128; i++) {
      const key = this.renderer.allKeys[i];
      key.hitCursor = 0;
      key.endCursor = 0;
      key.pressed = false;
    }
    this.lastTempoIndex = 0;

    if (this.renderer.counter.enable) {
      this.renderer.counter.prepare(this.midiData, this.renderer.allKeys, startTimeMs, this.config.framerate);
    }

    this.setTime(startTimeMs);

    const ffmpeg = spawn('ffmpeg', [
      '-y',
      '-hide_banner',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgba',
      '-s', this.config.resolution.join('x'),
      '-r', String(this.config.framerate),
      '-i', '-',
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-tune', 'zerolatency',
      '-pix_fmt', 'yuv420p',
      '-crf', String(this.config.crf),
      filename,
    ], { detached: true });

    console.log('Rendering frames...');
    let rendering = true;
    const onSigint = () => { rendering = false; };
    process.on('SIGINT', onSigint);

    const startTime = Date.now();
    const renderProgress = new ProgressBar(barFormat, { total: totalFrames, stream: process.stdout });
    const frame = this.renderer.cav.toBuffer();
    let renderedFrames = 0;

    while (renderedFrames < totalFrames) {
      this.renderer.render(renderedFrames, this.currentTick);

      if (!ffmpeg.stdin.write(frame)) {
        await new Promise(resolve => ffmpeg.stdin.once('drain', resolve));
      }

      this.addTime(frameStepMs);
      renderedFrames++;

      const percent = Math.floor(renderedFrames / totalFrames * 1e4) / 1e2;
      renderProgress.tick({
        pct: percent.toFixed(2),
        time: formatTime(Date.now() - startTime),
      });
      await sleep(0);
      if (!rendering) break;
    }

    process.off('SIGINT', onSigint);
    if (!renderProgress.complete) renderProgress.terminate();

    ffmpeg.stderr.on('end', () => {
      console.log(`Completed. Saved to '${filename}'`);
    });
    ffmpeg.stdin.end();
  }
}

export default StarryMidiVisualizer;