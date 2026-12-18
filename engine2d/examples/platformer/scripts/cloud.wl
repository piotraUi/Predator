// Tło przesuwa się wolniej niż poziom (paralaksa).

var base_x = self.x
var factor = self.props.factor or 0.6

func update(dt) {
  self.x = base_x + (camera_x() - screen_width() / 2) * factor
}
