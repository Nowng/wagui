function distance(p: { x: number; y: number }): number {
  return Math.hypot(p.x, p.y);
}

class Vec {
  scale(k: number): Vec {
    return this;
  }
}