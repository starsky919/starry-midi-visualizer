// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class ByteReader {
  constructor(buf) {
    this.buf = buf;
    this.pos = 0;
  }

  get remaining() {
    return this.buf.length - this.pos;
  }

  unread() {
    if (this.pos <= 0) return false;
    this.pos--;
    return true;
  }

  seekStart(offset) {
    if (offset < 0 || offset > this.buf.length) return false;
    this.pos = offset;
    return true;
  }

  discard(n) {
    if (n < 0 || this.pos + n > this.buf.length) return false;
    this.pos += n;
    return true;
  }

  readUint8() {
    if (this.pos >= this.buf.length) return -1;
    return this.buf[this.pos++];
  }

  readUint16() {
    if (this.pos + 2 > this.buf.length) return -1;
    const v = (this.buf[this.pos] << 8) | this.buf[this.pos + 1];
    this.pos += 2;
    return v >>> 0;
  }

  readUint24() {
    if (this.pos + 3 > this.buf.length) return -1;
    const v = (this.buf[this.pos] << 16) | (this.buf[this.pos + 1] << 8) | this.buf[this.pos + 2];
    this.pos += 3;
    return v >>> 0;
  }

  readUint32() {
    if (this.pos + 4 > this.buf.length) return -1;
    const v = (
      (this.buf[this.pos] * 0x1000000) +
      ((this.buf[this.pos + 1] << 16) | (this.buf[this.pos + 2] << 8) | this.buf[this.pos + 3])
    );
    this.pos += 4;
    return v;
  }

  readString(len) {
    if (this.pos + len > this.buf.length) return null;
    let out = '';
    for (let i = 0; i < len; i++) {
      out += String.fromCharCode(this.buf[this.pos + i]);
    }
    this.pos += len;
    return out;
  }

  readVLQ() {
    let result = 0;
    for (let i = 0; i < 4; i++) {
      if (this.pos >= this.buf.length) return -1;
      const b = this.buf[this.pos++];
      result = (result << 7) | (b & 0x7F);
      if ((b & 0x80) === 0) return result >>> 0;
    }
    return -1;
  }
}

export class RingQueue {
  constructor(capacity = 64) {
    this.buf = new Uint32Array(capacity);
    this.head = 0;
    this.tail = 0;
    this.len = 0;
  }

  push(val) {
    if (this.len === this.buf.length) {
      const next = new Uint32Array(this.buf.length * 2);
      const first = this.buf.length - this.head;
      next.set(this.buf.subarray(this.head), 0);
      next.set(this.buf.subarray(0, this.head), first);
      this.buf = next;
      this.head = 0;
      this.tail = this.len;
    }
    this.buf[this.tail] = val;
    this.tail = (this.tail + 1) % this.buf.length;
    this.len++;
  }

  pop() {
    if (this.len === 0) return -1;
    const val = this.buf[this.head];
    this.head = (this.head + 1) % this.buf.length;
    this.len--;
    return val;
  }
}

const p0 = (num, length = 2) => num.toString().padStart(length, '0');

export function formatTime(ms) {
  let seconds = Math.abs(ms) / 1000;
  const s = Math.floor(seconds % 60);
  seconds = seconds / 60;
  const m = Math.floor(seconds);
  return p0(m) + ':' + p0(s);
}

export function formatDuration(ms) {
  let totalTenths = Math.round(ms / 100);
  let sign = '';
  if (totalTenths < 0) {
    totalTenths = -totalTenths;
    sign = '-';
  }
  const minutes = Math.floor(totalTenths / 600);
  const rem = totalTenths % 600;
  const seconds = Math.floor(rem / 10);
  const tenths = rem % 10;
  return `${sign}${p0(minutes, 2 - sign.length)}:${p0(seconds)}.${tenths}`;
}

export function formatOutput(...lines) {
  lines = lines.join('\n').split('\n');
  lines = lines.map(line => line.split('\t'));
  const lengths = [];
  for (let i = 0; i < Math.max(...lines.map(line => line.length)); i++) {
    lengths[i] = Math.max(...lines.map(line => line[i]?.length ?? 0));
  }
  return lines.map(line => {
    for (let i = 0; i < line.length - 1; i++) {
      line[i] = line[i].padEnd(lengths[i] + 2, ' ');
    }
    return line.join('');
  }).join('\n');
}