# Premium Dark Design System
## NotchAI Desktop App - Apple-inspired Dark Theme

This document describes the premium dark theme applied to the NotchAI Electron desktop application.

## Color Palette

### Primary Colors (Crimson × Burgundy)
```css
--accent: #C72C55         /* Primary crimson */
--accent-2: #F05A7E       /* Bright crimson highlight */
--accent-ink: #FFFFFF     /* Text on crimson backgrounds */
--crimson: #C72C55        /* Alias for accent */
--crimson-bright: #F05A7E /* Alias for accent-2 */
--burgundy: #110A0E       /* Deep burgundy surface */
--wine: #9E1744           /* Dark wine accent */
```

### Text Colors
```css
--text: #F7F3F5                       /* Primary text (soft white) */
--text-2: rgba(247, 243, 245, 0.68)   /* Secondary text */
--text-3: rgba(247, 243, 245, 0.42)   /* Tertiary/muted text */
```

### Surfaces & Borders
```css
--line: rgba(255, 255, 255, 0.09)     /* Subtle borders */
--line-2: rgba(255, 255, 255, 0.15)   /* Prominent borders */
--fill: rgba(255, 255, 255, 0.05)     /* Light fill */
--fill-2: rgba(255, 255, 255, 0.08)   /* Medium fill */
--fill-3: rgba(255, 255, 255, 0.12)   /* Strong fill */
```

### Backgrounds
- **Studio body**: `#080608` (Near-black)
- **Sidebar**: `#110A0E` (Deep burgundy)
- **Notch**: `rgba(0, 0, 0, var(--notch-opacity))` (Pure black, translucent)

## Components

### Buttons

**Primary Button (Crimson Gradient)**
```css
.btn.primary {
  background: linear-gradient(135deg, #C72C55 0%, #9E1744 100%);
  box-shadow: 0 4px 12px -4px rgba(199, 44, 85, 0.4);
}
```

Features:
- Crimson to wine gradient
- Soft shadow with crimson glow
- White text
- Hover state brightens gradient

**Ghost Button**
```css
.btn.ghost {
  background: transparent;
  color: var(--text-2);
}
```

### Notch Styling

**Voice Glow (Crimson)**
```css
.inner-glow {
  background:
    radial-gradient(60% 90% at 50% 120%, rgba(199, 44, 85, 0.85), transparent 70%),
    radial-gradient(90% 60% at 50% 130%, rgba(240, 90, 126, 0.60), transparent 75%);
}
```

The notch glows crimson when listening, with:
- Dual radial gradients for depth
- Screen blend mode for luminous effect
- Animated opacity based on voice level
- Outer blur glow for atmosphere

### Onboarding Tour

**Background**
```css
.tour {
  background:
    radial-gradient(1000px 600px at 78% 28%, rgba(199, 44, 85, 0.18), transparent 70%),
    radial-gradient(800px 500px at 25% 65%, rgba(143, 35, 69, 0.12), transparent 70%),
    #080608;
}
```

Features:
- Multi-layered burgundy radial gradients
- Creates ambient atmospheric lighting
- Subtle enough not to distract from content

**Progress Dots**
- Active: `var(--accent)` (crimson)
- Completed: `color-mix(in srgb, var(--accent) 55%, transparent)`
- Inactive: `var(--fill-3)`

### Brand Mark (Logo)
```css
.brand-mark {
  background: linear-gradient(180deg, #0A0809 0%, #000 100%);
  box-shadow: 
    0 0 0 1px rgba(255, 255, 255, 0.1),
    0 6px 16px -2px rgba(199, 44, 85, 0.6),
    0 10px 24px -4px rgba(240, 90, 126, 0.4);
}
```

Features:
- Subtle gradient on black
- Multi-layer crimson glow
- Resembles actual notch appearance

## Accent Color Themes

Users can choose different accent colors:

```css
[data-accent="crimson"]  /* Default - Crimson/Burgundy */
[data-accent="rose"]     /* Rose pink */
[data-accent="violet"]   /* Purple */
[data-accent="cyan"]     /* Teal */
[data-accent="amber"]    /* Orange/Yellow */
```

**Default**: Crimson theme is the default premium experience

## Typography

- **Display**: Segoe UI Variable Display (Headlines)
- **Body**: Segoe UI Variable Text (Content)
- **Mono**: Cascadia Code (Technical/Code)

### Tour Headlines
```css
.tour h1 {
  font-size: 40px;
  line-height: 1.04;
  letter-spacing: -0.035em;
}
```

## Visual Effects

### Shadows
Multi-layer shadows create depth:
1. Inset highlight (subtle rim light)
2. Close shadow (depth)
3. Far shadow (ambient)
4. Crimson glow (accent)

### Transitions
- Smooth: `0.15s` for quick interactions
- Medium: `0.25s` for state changes
- Slow: `0.4s` for dramatic effects

### Glows
- Notch active: Crimson radial glow
- Buttons: Crimson box-shadow on hover
- Brand: Multi-layer crimson glow

## Accessibility

- **Contrast Ratios**: Text colors meet WCAG AA standards
- **Focus States**: Visible focus indicators
- **Reduced Motion**: Respects user preference
- **High Contrast**: Compatible with Windows high contrast mode

## Implementation Notes

1. **CSS Variables**: All colors defined in `base.css`
2. **Window Backgrounds**:
   - Studio: `#080608` (near-black)
   - Sidebar: `#110A0E` (burgundy)
   - Tour overlay: Gradient with crimson glows
3. **Notch Transparency**: Maintains translucency for screen-behind effect
4. **Platform Integration**: Uses Windows Segoe UI font family

## Design Philosophy

**Apple-Inspired Premium Dark**
- Minimal, sophisticated, spacious
- Soft shadows and glows (no harsh edges)
- Crimson accent for warmth and sophistication
- Deep burgundy for richness and depth
- Subtle gradients (never overwhelming)
- Glass effects where appropriate

**Consistency**
- Same crimson used across all accent elements
- Consistent spacing and border radius
- Unified shadow system
- Smooth, predictable animations

---

**Version**: 1.0  
**Last Updated**: December 2026  
**Design Language**: Apple-inspired Premium Dark  
**Default Accent**: Crimson (#C72C55)
