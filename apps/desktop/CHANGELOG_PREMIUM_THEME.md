# Premium Dark Theme Updates
## Desktop App Transformation - December 2026

This document tracks all changes made to transform the NotchAI desktop app into a premium, Apple-inspired dark experience with a **Crimson × Burgundy** color palette.

---

## 🎨 Core Design System Changes

### **1. Color Palette Update** (`base.css`)

#### Before (Amber/Yellow Theme):
```css
--accent: #ffb547    /* Amber */
--accent-2: #ff7a1a  /* Orange */
```

#### After (Crimson/Burgundy Theme):
```css
--accent: #C72C55         /* Rich Crimson */
--accent-2: #F05A7E       /* Bright Crimson */
--accent-ink: #FFFFFF     /* White text on crimson */
--crimson: #C72C55        /* Alias */
--burgundy: #110A0E       /* Deep burgundy surface */
--wine: #9E1744          /* Dark wine accent */
```

#### Text & Surface Updates:
```css
--text: #F7F3F5                       /* Soft white (was #f4f4f6) */
--text-2: rgba(247, 243, 245, 0.68)   /* Enhanced contrast */
--text-3: rgba(247, 243, 245, 0.42)   /* Muted text */
--line: rgba(255, 255, 255, 0.09)     /* Refined borders */
--line-2: rgba(255, 255, 255, 0.15)   /* Prominent borders */
--fill: rgba(255, 255, 255, 0.05)     /* Lighter fills */
```

---

## 💎 Component Updates

### **2. Primary Buttons** (`base.css`)

#### Before:
- Flat accent color background
- Simple color-mix hover

#### After:
```css
background: linear-gradient(135deg, #C72C55 0%, #9E1744 100%);
box-shadow: 0 4px 12px -4px rgba(199, 44, 85, 0.4);
```
- **Crimson-to-wine gradient**
- **Soft crimson glow shadow**
- **Brightens on hover** with enhanced glow

---

### **3. Studio Window** (`studio.css`)

#### Main Background:
- **Before**: `#0b0b0f` (Blue-tinted dark)
- **After**: `#080608` (Pure near-black)

#### Sidebar:
- **Before**: `#0f0f14` (Blue-grey)
- **After**: `#110A0E` (Deep burgundy)

#### Brand Mark (Logo):
```css
background: linear-gradient(180deg, #0A0809 0%, #000 100%);
box-shadow: 
  0 0 0 1px rgba(255, 255, 255, 0.1),
  0 6px 16px -2px rgba(199, 44, 85, 0.6),
  0 10px 24px -4px rgba(240, 90, 126, 0.4);
```
- Multi-layer **crimson glow** effect
- Resembles actual notch appearance

---

### **4. Onboarding Tour** (`studio.css`)

#### Background Gradients:
```css
background:
  radial-gradient(1000px 600px at 78% 28%, rgba(199, 44, 85, 0.18), transparent 70%),
  radial-gradient(800px 500px at 25% 65%, rgba(143, 35, 69, 0.12), transparent 70%),
  #080608;
```
- **Multi-layer ambient burgundy glows**
- **Creates atmospheric depth**
- **Matches screenshot aesthetic**

#### Mock Screens:
- **Before**: Blue-ish gradient `#1b2236 → #14121f`
- **After**: Burgundy gradient `#1B1017 → #110A0E → #1A0E16`

#### Mock Lens (Camera):
- **Before**: Blue glow `rgba(120, 140, 255, 0.4)`
- **After**: Crimson glow `rgba(199, 44, 85, 0.5)`

---

### **5. Notch Glows** (`notch.css`)

#### Voice Activity Glow:
```css
background:
  radial-gradient(60% 90% at 50% 120%, rgba(199, 44, 85, 0.85), transparent 70%),
  radial-gradient(90% 60% at 50% 130%, rgba(240, 90, 126, 0.60), transparent 75%);
```
- **Dual-layer crimson radial gradients**
- **Brightens with voice level**
- **Screen blend mode** for luminous effect

#### Outer Glow:
```css
background: radial-gradient(closest-side, rgba(199, 44, 85, 0.75), transparent);
filter: blur(16px);
```
- **Crimson halo** around active notch
- **Enhanced blur** for atmosphere

---

### **6. UI Cards & Surfaces** (`studio.css`)

#### Settings Cards:
- **Before**: `#111117` (Cold grey)
- **After**: `rgba(27, 16, 23, 0.4)` (Warm burgundy with transparency)

#### Note Cards:
- **Before**: `#121218` (Blue-grey)
- **After**: `rgba(27, 16, 23, 0.6)` (Burgundy with glass effect)

#### Input Fields:
- **Before**: `#17171e` (Cold dark)
- **After**: `rgba(27, 16, 23, 0.5)` (Warm burgundy tone)

#### Welcome Banners:
- **Before**: `color-mix(in srgb, var(--accent) 10%, #111)`
- **After**: `rgba(199, 44, 85, 0.08)` with `rgba(199, 44, 85, 0.25)` border
- **Soft crimson tint** for accent areas

---

## 🎯 Accent Color Variants

Updated accent theme options:

```css
[data-accent="crimson"]  /* NEW DEFAULT - Premium crimson/burgundy */
[data-accent="rose"]     /* Existing - Rose pink */
[data-accent="violet"]   /* Existing - Purple */  
[data-accent="cyan"]     /* Existing - Teal */
[data-accent="amber"]    /* Previous default - Moved to option */
```

**Default Experience**: Now uses Crimson theme by default for premium feel

---

## ✨ Visual Enhancements

### Shadows:
- **Increased crimson glow intensity** in all shadow layers
- **Multi-layer approach**: inset highlight + depth shadow + ambient + crimson glow
- **Softer, more sophisticated** appearance

### Transparencies:
- **Burgundy surfaces** use alpha for depth
- **Layering creates glass-like effect**
- **Better light/dark balance**

### Borders:
- **Increased from 0.08 to 0.09** opacity for better definition
- **Prominent borders** at 0.15 (from 0.14)
- **Cleaner visual hierarchy**

---

## 📱 User-Visible Changes

### On First Launch:
1. **Onboarding tour** shows premium burgundy gradients
2. **Crimson-glowing** brand mark in sidebar
3. **Rich burgundy sidebar** background
4. **Soft crimson buttons** with gradients

### During Use:
1. **Voice activation** shows crimson glow (not blue/yellow)
2. **Settings cards** have warm burgundy tone
3. **All buttons** use crimson gradients
4. **Mock devices** in onboarding match premium aesthetic

### Interactive States:
1. **Hover**: Buttons brighten and increase glow
2. **Active/Listening**: Crimson radial glow intensifies
3. **Focus**: Crimson accent borders
4. **Selection**: Crimson highlights

---

## 🎬 Comparison

### Old Theme (Amber/Blue):
- Yellow/amber accent (#ffb547)
- Blue-grey backgrounds
- Cold, tech-focused aesthetic
- Flat colors

### New Theme (Crimson/Burgundy):
- Rich crimson accent (#C72C55)
- Warm burgundy backgrounds  
- Premium, Apple-inspired aesthetic
- Sophisticated gradients and glows

---

## 📂 Files Modified

1. ✅ `src/renderer/src/styles/base.css` - Core design system
2. ✅ `src/renderer/src/styles/studio.css` - Studio window, onboarding, settings
3. ✅ `src/renderer/src/styles/notch.css` - Notch effects and glows
4. ✅ `DESIGN_SYSTEM.md` - Complete design documentation
5. ✅ `CHANGELOG_PREMIUM_THEME.md` - This file

---

## 🚀 Testing Checklist

- [ ] Onboarding tour displays with burgundy gradients
- [ ] Voice activation shows crimson glow
- [ ] All buttons use crimson gradient
- [ ] Settings cards have burgundy backgrounds
- [ ] Mock screens in tour match theme
- [ ] Camera lens has crimson glow
- [ ] Sidebar shows deep burgundy
- [ ] Brand mark has crimson glow
- [ ] Text contrast meets accessibility standards
- [ ] Hover states work smoothly
- [ ] Focus indicators visible

---

## 💡 Design Philosophy

**Goals Achieved:**
- ✅ Premium, Apple-inspired dark aesthetic
- ✅ Warm, sophisticated color palette
- ✅ Consistent crimson accent throughout
- ✅ Soft glows and gradients (never harsh)
- ✅ Burgundy for richness and depth
- ✅ Glass-like surface effects
- ✅ Enhanced visual hierarchy

**Avoided:**
- ❌ Neon or oversaturated colors
- ❌ Harsh blue-tinted greys
- ❌ Flat, corporate aesthetics
- ❌ Excessive gradients
- ❌ Low contrast combinations

---

**Version**: 1.0  
**Date**: December 8, 2026  
**Theme**: Premium Dark - Crimson × Burgundy  
**Status**: ✅ Complete
