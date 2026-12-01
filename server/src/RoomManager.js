import { Room } from './Room.js';
import { randomCode } from './util.js';

export class RoomManager {
  constructor(io, { timing, maxRooms = 2_000 } = {}) {
    this.io = io;
    this.timing = timing;
    this.maxRooms = maxRooms;
    this.rooms = new Map();
  }

  get isFull() {
    return this.rooms.size >= this.maxRooms;
  }

  create() {
    let code;
    do code = randomCode(6);
    while (this.rooms.has(code));
    const room = new Room({
      io: this.io,
      code,
      timing: this.timing,
      onEmpty: () => this.rooms.delete(code),
    });
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    if (typeof code !== 'string') return undefined;
    return this.rooms.get(code.trim().toUpperCase());
  }

  closeAll() {
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
  }
}
