// Spadające ulepszenie.

func update(dt) {
  if self.y > screen_height() + 20 { self.destroy() }
}

func on_collision(other) {
  if other.has_tag("player") {
    other.call("collect", self.props.kind)
    self.destroy()
  }
}
