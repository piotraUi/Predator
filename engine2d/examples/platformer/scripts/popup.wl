// Napis unoszący się i znikający.

var life = 0.6

func update(dt) {
  self.y -= 40 * dt
  life -= dt
  if life <= 0 { self.destroy() }
}
