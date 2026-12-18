// Ruchoma platforma: kursuje poziomo o props.range pikseli w obie strony.

var center_x = self.x
var center_y = self.y
var range_x = self.props.range_x or 0
var range_y = self.props.range_y or 0
var rate = self.props.rate or 1.2
var clock = self.props.phase or 0

func update(dt) {
  clock += dt * rate
  // Prędkość zamiast przeskoków: dzięki temu platforma zabiera gracza ze sobą
  var target_x = center_x + sin(clock) * range_x
  var target_y = center_y + sin(clock) * range_y
  self.vx = (target_x - self.x) / dt
  self.vy = (target_y - self.y) / dt
}
