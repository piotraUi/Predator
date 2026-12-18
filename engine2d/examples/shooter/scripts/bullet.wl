// Pocisk znika po opuszczeniu ekranu.

func update(dt) {
  if self.y < -20 or self.y > screen_height() + 20 or self.x < -20 or self.x > screen_width() + 20 {
    self.destroy()
  }
}
