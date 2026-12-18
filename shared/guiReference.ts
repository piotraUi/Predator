// Opis systemu GUI dla AI (narzędzie list_gui_components) i dla pomocy w edytorze: klasy, właściwości, modyfikatory, zachowania.
import { COMPONENTS } from "./guiComponents.ts";
import { THEMES } from "./guiThemes.ts";
import { ICON_NAMES } from "./guiIcons.ts";
import { GUI_FONTS } from "./guiFonts.ts";

const PROPERTIES = {
  common: "Position, Size (UDim2: [xScale, xOffsetPx, yScale, yOffsetPx]), AnchorPoint [x,y], Rotation, Visible, ZIndex, LayoutOrder, ClipsDescendants, AutomaticSize (None/X/Y/XY), BackgroundColor3 '#rrggbb', BackgroundTransparency 0-1, BorderSizePixel, Active (blocks clicks behind), Interactable, Tooltip (text on hover), Tags (space separated, for the style sheet), AutoHide (seconds, then hides), ReportHover (MouseEnter/MouseLeave events for scripts)",
  text: "TextLabel / TextButton / TextBox: Text, TextColor3, TextSize (px), TextScaled (fit the box, use UITextSizeConstraint), TextWrapped, TextXAlignment (Left/Center/Right), TextYAlignment, Font (see fonts), Bold, Italic, RichText (<b> <i> <u> <s> <br/> <font color size face> <mark color> <stroke>), TextStrokeTransparency, TextStrokeColor3, TextTruncate ('AtEnd'), LineHeight. TextBox: PlaceholderText, MultiLine, TextEditable.",
  image: "ImageLabel / ImageButton: Image ('icon:heart' built-in vector, or an attached picture), ImageColor3 (tints icons and pictures), ImageTransparency, ScaleType (Stretch, Fit, Crop, Tile, Slice with SliceCenter {L,T,R,B} and SliceScale for 9-slice frames), Pixelated, FlipX, HoverImage, PressedImage (ImageButton).",
  scrolling: "ScrollingFrame: CanvasSize, AutomaticCanvasSize (Y for lists), ScrollBarThickness, ScrollingEnabled. CanvasGroup: GroupTransparency (fades the whole group).",
};

const MODIFIERS = {
  UICorner: "CornerRadius {Scale, Offset} - rounded corners (Scale 0.5 = pill)",
  UIStroke: "Color, Thickness, Transparency, ApplyStrokeMode (Border = outline of the frame, Contextual = outline of the letters on text). A UIGradient INSIDE the stroke makes a gradient outline.",
  UIGradient: "Color [{t, c}], Transparency [{t, v}], Rotation (90 = top to bottom), ApplyTo 'Text' (gradient letters). It MULTIPLIES the element's BackgroundColor3: use white to dark gray stops on a colored background for a glossy look.",
  UIShadow: "Color, Transparency, Blur, OffsetX, OffsetY, Spread, Inset - drop shadow; with a bright Color and OffsetY 0 it is a glow",
  UIBlur: "Radius - blurs the game behind a semi-transparent panel (glass)",
  UIPattern: "Kind (Stripes, Dots, Grid, Checker, Diagonal), Color, Transparency, Size, Angle - pattern over the background",
  UIPadding: "PaddingLeft/Right/Top/Bottom {Scale, Offset}",
  UIScale: "Scale - scales the element and its content",
  UIListLayout: "FillDirection, Padding, HorizontalAlignment, VerticalAlignment, SortOrder (LayoutOrder/Name), Wraps, HorizontalFlex / VerticalFlex (None, Fill, SpaceBetween, SpaceAround, SpaceEvenly)",
  UIFlexItem: "FlexMode (None, Grow, Shrink, Fill), GrowRatio, ShrinkRatio, ItemLineAlignment - inside a UIListLayout",
  UIGridLayout: "CellSize, CellPadding, FillDirection, FillDirectionMaxCells, alignment - rows and columns of equal cells (inventories, shops)",
  UIPageLayout: "CurrentPage - shows one child at a time",
  UITableLayout: "Padding, FillEmptySpaceColumns - rows (children) with cells (their children) in common columns",
  UIAspectRatioConstraint: "AspectRatio, AspectType, DominantAxis - keeps the shape on every screen",
  UISizeConstraint: "MinSize, MaxSize in px - keeps windows from getting too small / huge",
  UITextSizeConstraint: "MinTextSize, MaxTextSize - for TextScaled",
  UIState: "State (Hover, Pressed, Focus, Selected, Disabled) + Props {BackgroundColor3, BackgroundTransparency, TextColor3, ImageColor3, Scale, Rotation, OffsetX, OffsetY, Brightness, StrokeColor, Text, Image} - looks while that state is on; several allowed",
  UIAnimation: "Show (Fade, Pop, Zoom, Bounce, SlideUp, SlideDown, SlideLeft, SlideRight, Flip), Duration, Delay, Easing (Linear, Quad, Cubic, Sine, Quart, Expo, Back, Spring, Elastic, Bounce), Loop (Pulse, Breathe, Float, Spin, Wiggle, Shake, Glow), LoopDuration, Transition (seconds: smooth state / tween changes)",
  UISound: "Click, Hover - 'click', 'hover', 'toggle', 'pop', 'open', 'close', 'success', 'error', 'coin', 'pixel'; Volume",
};

const BEHAVIORS = {
  Toggle: "Behavior 'Toggle', Value true/false; child named Knob moves. Event .Changed(player, value)",
  Slider: "Behavior 'Slider', Min, Max, Step, Value; children named Fill and Knob follow Value. Event .Changed(player, value)",
  Bar: "Behavior 'Bar', Min, Max, Value; child named Fill grows with Value (health, progress). Set Value from scripts.",
  Dropdown: "Behavior 'Dropdown' on a TextButton, Options 'a|b|c', Value; opens a list. Event .Changed",
  Tabs: "Behavior 'Tabs' on the container, Value = tab number; buttons with TabIndex n, pages with Page n",
  Drag: "Behavior 'Drag', DragTarget 'parent' (or 'self') - dragging this element moves the window",
  Tooltip: "Tooltip = 'text' shows a bubble on hover",
};

export function guiReference(topic?: string): Record<string, unknown> {
  const all: Record<string, unknown> = {
    guide: "GUI = tree of objects like Roblox: Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame, CanvasGroup + modifier children (UICorner, UIStroke...). Build with save_gui(tree) using components and theme roles; then render_gui to look at it. Sizes: Scale (fraction of the parent) + Offset (px): windows use Scale with UISizeConstraint, controls use px heights (buttons 44-56). Phones are about 844x390 landscape: nothing important outside x 0.03-0.97, buttons at least 44 px tall. Keep Predator's own interface free: top bar (top 56 px), chat (left top), leaderboard (right top), hotbar and health (bottom middle), touch joystick and jump (bottom corners).",
    components: COMPONENTS.map((c) => ({ id: c.id, name: c.name, category: c.category, desc: c.desc })),
    themes: THEMES.map((t) => ({ id: t.id, name: t.name, desc: t.desc, button: t.button, font: t.heading })),
    themeRoles: "bg, surface, surface2, primary, primaryText, accent, text, muted, success, danger, warn, stroke, shadow - use as bg / fg values; the theme fills in the real colors and changes when you switch theme",
    icons: ICON_NAMES,
    fonts: GUI_FONTS.map((f) => f.id),
    properties: PROPERTIES,
    modifiers: MODIFIERS,
    behaviors: BEHAVIORS,
    shortcuts: "On a tree node: pos/size [xs,xo,ys,yo], anchor [x,y], bg/fg (role or #hex), text, icon, corner px, padding px, list {dir,gap,h,v,wrap,hflex}, grid {cell,gap}, stroke, gradient, shadow, blur, pattern, aspect, hover/pressed/selected/focus {props}, anim {show,loop,duration,easing,transition}, sound {click,hover}, flex; everything else in props_json.",
  };
  const t = (topic ?? "").toLowerCase();
  if (!t) return all;
  const key = Object.keys(all).find((k) => k.toLowerCase().startsWith(t) || t.startsWith(k.toLowerCase()));
  return key ? { [key]: all[key] } : all;
}
