// Mały wektor 3D dla Studia (zamiast Vector3 z Babylona): tylko to, czego używają kamera, lot WASD i strzałki.
export class Vec3 {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}
  static Zero() {
    return new Vec3(0, 0, 0);
  }
  static Up() {
    return new Vec3(0, 1, 0);
  }
  static Cross(a: Vec3, b: Vec3) {
    return new Vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  set(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  clone() {
    return new Vec3(this.x, this.y, this.z);
  }
  add(o: Vec3) {
    return new Vec3(this.x + o.x, this.y + o.y, this.z + o.z);
  }
  subtract(o: Vec3) {
    return new Vec3(this.x - o.x, this.y - o.y, this.z - o.z);
  }
  scale(k: number) {
    return new Vec3(this.x * k, this.y * k, this.z * k);
  }
  addInPlace(o: Vec3) {
    this.x += o.x;
    this.y += o.y;
    this.z += o.z;
    return this;
  }
  subtractInPlace(o: Vec3) {
    this.x -= o.x;
    this.y -= o.y;
    this.z -= o.z;
    return this;
  }
  lengthSquared() {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length() {
    return Math.sqrt(this.lengthSquared());
  }
  normalize() {
    const l = this.length() || 1;
    this.x /= l;
    this.y /= l;
    this.z /= l;
    return this;
  }
}
