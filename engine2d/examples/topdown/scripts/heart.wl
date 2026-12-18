// Serce przywraca jedno życie.

func on_collision(other) {
  if other.has_tag("player") and game.hearts < 3 {
    game.hearts += 1
    sfx("powerup")
    self.destroy()
  }
}
