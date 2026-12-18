// Krótko żyjąca iskra.

var life = self.props.life or 0.4

func update(dt) {
  life -= dt
  if life <= 0 { self.destroy() }
}
