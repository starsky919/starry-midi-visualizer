// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

import { packRGBA, mixRGB } from './canvas.js';

export const NOTE_COLORS = [
  packRGBA(255, 0, 0),
  packRGBA(255, 95, 0),
  packRGBA(255, 191, 0),
  packRGBA(223, 255, 0),
  packRGBA(128, 255, 0),
  packRGBA(32, 255, 0),
  packRGBA(0, 255, 64),
  packRGBA(0, 255, 160),
  packRGBA(0, 255, 255),
  packRGBA(0, 160, 255),
  packRGBA(0, 64, 255),
  packRGBA(32, 0, 255),
  packRGBA(128, 0, 255),
  packRGBA(223, 0, 255),
  packRGBA(255, 0, 191),
  packRGBA(255, 0, 95),
  packRGBA(255, 128, 128),
  packRGBA(255, 159, 128),
  packRGBA(255, 191, 128),
  packRGBA(239, 255, 128),
  packRGBA(191, 255, 128),
  packRGBA(128, 255, 128),
  packRGBA(128, 255, 159),
  packRGBA(128, 255, 191),
  packRGBA(128, 255, 255),
  packRGBA(128, 191, 255),
  packRGBA(128, 128, 255),
  packRGBA(159, 128, 255),
  packRGBA(191, 128, 255),
  packRGBA(223, 128, 255),
  packRGBA(255, 128, 223),
  packRGBA(255, 128, 159),
];

const BLACK = packRGBA(0, 0, 0);
const WHITE = packRGBA(255, 255, 255);

export const WHITE_KEY_COLOR = WHITE;
export const BLACK_KEY_COLOR = packRGBA(32, 32, 32);
export const WHITE_KEY_BORDER = packRGBA(16, 16, 16);
export const WHITE_KEY_SHADOW = mixRGB(WHITE_KEY_COLOR, BLACK, 64);
export const BLACK_KEY_BORDER = mixRGB(BLACK_KEY_COLOR, BLACK, 128);

export const Colors = Uint32Array.from(NOTE_COLORS);
export const BorderColors = Uint32Array.from(NOTE_COLORS, c => mixRGB(c, BLACK, 128));
export const ShadowColors = Uint32Array.from(NOTE_COLORS, c => mixRGB(c, BLACK, 64));
export const HighlightColors = Uint32Array.from(NOTE_COLORS, c => mixRGB(c, WHITE, 96));

export function packNoteAttrs(velocity, channel, track) {
  return ((velocity & 0x7F) | ((channel & 0x0F) << 7) | ((track & 0xFFFF) << 11)) >>> 0;
}

export function getVelocity(attrs) {
  return attrs & 0x7F;
}

export function getChannel(attrs) {
  return (attrs >>> 7) & 0x0F;
}

export function getTrack(attrs) {
  return (attrs >>> 11) & 0xFFFF;
}

export function isBlackKey(key) {
  const j = key % 12;
  return j === 1 || j === 3 || j === 6 || j === 8 || j === 10;
}

export class RenderKey {
  constructor(keyCode, isBlack, x, width, height) {
    this.keyCode = keyCode;
    this.isBlack = isBlack;
    this.x = x;
    this.width = width;
    this.height = height;
    this.colorIndex = 0;
    this.pressed = false;
    this.hitCursor = 0;
    this.endCursor = 0;
  }
}