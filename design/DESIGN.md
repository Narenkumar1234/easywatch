---
name: EasyWatch Utility Engine
colors:
  surface: '#f9f9ff'
  surface-dim: '#d2daf0'
  surface-bright: '#f9f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f1f3ff'
  surface-container: '#e9edff'
  surface-container-high: '#e0e8ff'
  surface-container-highest: '#dbe2f9'
  on-surface: '#141b2c'
  on-surface-variant: '#40474f'
  inverse-surface: '#293041'
  inverse-on-surface: '#edf0ff'
  outline: '#707881'
  outline-variant: '#c0c7d1'
  surface-tint: '#006399'
  primary: '#00507d'
  on-primary: '#ffffff'
  primary-container: '#0369a1'
  on-primary-container: '#cbe4ff'
  inverse-primary: '#94ccff'
  secondary: '#525f73'
  on-secondary: '#ffffff'
  secondary-container: '#d6e3fb'
  on-secondary-container: '#586579'
  tertiary: '#005833'
  on-tertiary: '#ffffff'
  tertiary-container: '#007345'
  on-tertiary-container: '#97f5ba'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#cde5ff'
  primary-fixed-dim: '#94ccff'
  on-primary-fixed: '#001d32'
  on-primary-fixed-variant: '#004b74'
  secondary-fixed: '#d6e3fb'
  secondary-fixed-dim: '#bac7de'
  on-secondary-fixed: '#0f1c2d'
  on-secondary-fixed-variant: '#3b485a'
  tertiary-fixed: '#98f6bb'
  tertiary-fixed-dim: '#7cd9a1'
  on-tertiary-fixed: '#002110'
  on-tertiary-fixed-variant: '#00522f'
  background: '#f9f9ff'
  on-background: '#141b2c'
  surface-variant: '#dbe2f9'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
  headline-md:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '600'
    lineHeight: 20px
  headline-sm:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
  body-default:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  body-medium:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-mono:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-mono-bold:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
  label-mono-sm:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
  caption:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '400'
    lineHeight: 14px
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 0.75rem
  gutter-mobile: 0.5rem
  margin: 1rem
  margin-mobile: 0.75rem
  space-xs: 0.25rem
  space-sm: 0.375rem
  space-md: 0.5rem
  space-lg: 0.75rem
  space-xl: 1rem
---

## Brand & Style

This design system serves a precise browser-extension utility built for developers, QA engineers, and automated data monitoring power-users. The aesthetic prioritizes density, utilitarian clarity, and immediate legibility of technical telemetry over decorative ornamentation. 

Drawing from modern technical minimalism, the UI avoids expressive flourishes, skeuomorphic depth, or dramatic gradients. Visual rhythm is maintained strictly through structural 1px hairpins, distinct background surface tiers, and mono-spaced numerical readouts. The interface feels direct, surgical, responsive, and trustworthy—mirroring the operational ethos of developer devtools and system monitors.

## Colors

The palette provides clear semantic differentiation for live diff inspection, state monitoring, and operational readiness. Surface colors rely on cool neutral slates to avoid visual fatigue in dense technical tables.

### Light Mode Foundations
- **Base Canvas:** `#FFFFFF`
- **Surface Elevation:** `#F6F7F9`
- **Subtle Perimeter / Dividers:** `#E4E7EC`
- **Primary Text:** `#101828`
- **Muted Text / Secondary Labels:** `#475467`
- **Primary Brand / Action:** `#0369A1` (Hover: `#075985`, Soft Fill / Selection: `#E0F2FE`)

### Dark Mode Tokens (Contextual Inversion)
- **Base Canvas:** `#0D1117`
- **Surface Elevation:** `#161B22`
- **Subtle Perimeter / Dividers:** `#30363D`
- **Primary Text:** `#E6EDF3`
- **Muted Text / Secondary Labels:** `#8B949E`
- **Primary Accent / Action:** `#38BDF8` (Container Background: `#0C2A3D`, On-Accent Text: `#0D1117`)

### State & Diff Semantics
- **Changed / Pending Alert (Amber):** Light `#B54708` on `#FFFAEB` (Border: `#FEDF89`) | Dark `#FDB022` on `#2E1F05`
- **Removed / Stale / Error (Red):** Light `#B42318` on `#FEF3F2` (Border: `#FECDCA`) | Dark `#F97066` on `#2D1212`
- **Added / Success / Live (Green):** Light `#067647` on `#ECFDF3` (Border: `#A6F4C5`) | Dark `#47CD89` on `#0B2A1C`
- **Paused / Inactive (Neutral Gray):** Light `#475467` on `#F2F4F7` (Border: `#EAECF0`) | Dark `#8B949E` on `#21262D`

## Typography

Typography is split strictly into two roles:
1. **System & Structural Navigation (Inter):** Applied across global containers, section headers, instructions, button labels, and standard narrative elements. The base body scale is pinned at a compact 13px to preserve spatial efficiency within fixed-width extension popouts and side panels.
2. **Telemetry, Selectors & Telemetric Values (JetBrains Mono):** Applied exclusively to DOM selector paths (e.g., `#main > div.target`), HTTP status codes, remaining time countdowns, intervals, timestamps, diff views, and raw telemetry readouts. Tabular figures (`font-variant-numeric: tabular-nums`) must be enforced on all numerical timers to eliminate layout shifting during active countdowns.

## Layout & Spacing

Because this system targets constrained viewports—specifically browser extension flyouts (typically 380px to 440px wide) and full-height DevTools sidepanels—layout density is high and outer framing is disciplined.

### Structure & Layout Grids
- **Extension Popup Viewport:** Fixed width constraints (380px–420px max). Spacing shifts to `margin-mobile` (12px) with horizontal component gaps pinned to `space-md` (8px).
- **Side Panel & Detached Dashboard:** Single-column stacked panels or 2-column split views (Inspector list on the left, configuration/diff comparison on the right).
- **Vertical Rhythm:** Stacked form controls, inspection rows, and telemetry indicators rely on a baseline unit of 4px. Element groups use `space-sm` (6px) or `space-md` (8px), whereas primary functional sections separate via `space-xl` (16px).

## Elevation & Depth

This design system avoids high-blur drop shadows, layered blur diffusions, and glowing skeuomorphic effects. Separation is primarily planar, handled through 1px solid boundaries and calibrated surface contrast.

### Flat Planar Separation
- Standard cards, table rows, and control fields sit directly on the background canvas (`#FFFFFF` in light mode, `#0D1117` in dark mode) and separate through a 1px border (`#E4E7EC` light, `#30363D` dark) or a surface shift (`#F6F7F9` light, `#161B22` dark).
- Inner grouped items (such as nested selector rules or interval steps) use structural indentation or a single hairline divider rather than elevation.

### Floating Components (Overlays, Dropdowns, Tooltips)
When elements must sit above the operational plane (contextual selector menus, toast alerts, action flyouts), use a controlled, localized shadow:
- **Light Mode Shadow:** `0 4px 12px rgba(0, 0, 0, 0.12)` accompanied by a 1px solid border (`#E4E7EC`).
- **Dark Mode Shadow:** `0 4px 12px rgba(0, 0, 0, 0.40)` accompanied by a 1px solid border (`#30363D`).

## Shapes

The geometric framework balances technical rigor with modern refinement through subtle edge rounding.

- **Containers & Cards:** Fixed `6px` radius (`rounded-lg` token mapping for component containers, monitoring target panels, diff viewports).
- **Interactive Controls (Inputs, Buttons, Dropdowns):** `4px` to `6px` radius (`rounded` to `rounded-lg`).
- **Telemetry & Status Chips:** Full pill radius (`9999px`) to create clear shape differentiation between status pills and actionable square-edged buttons.

## Components

### Buttons
- **Primary Action:** Solid background (`#0369A1` in light, `#38BDF8` in dark). Text is `#FFFFFF` in light, `#0D1117` in dark. Border is transparent. Hover uses state darkening (`#075985`) in light, opacity shift in dark.
- **Secondary / Outline:** Transparent background with 1px border (`#E4E7EC` light, `#30363D` dark). Text matches secondary color.
- **Ghost Utility:** Borderless, zero fill. Hover introduces `#F6F7F9` (light) or `#161B22` (dark).
- **Height & Padding:** Compact height of 28px for inline actions (6px horizontal padding) and 32px for primary layout CTAs (12px horizontal padding).

### Chips & Status Indicators
- **Form:** Pill-shaped (`rounded-full`), height 20px, inline padding of 8px.
- **Diff Changes (Amber):** Light text `#B54708`, background `#FFFAEB`, border 1px solid `#FEDF89`.
- **Added Content (Green):** Light text `#067647`, background `#ECFDF3`, border 1px solid `#A6F4C5`.
- **Removed Content (Red):** Light text `#B42318`, background `#FEF3F2`, border 1px solid `#FECDCA`.
- **Idle / Inactive (Gray):** Light text `#475467`, background `#F2F4F7`, border 1px solid `#EAECF0`.

### Form Inputs & Selectors
- **Base Input:** Height 30px, 1px border (`#E4E7EC` light / `#30363D` dark). Background is `#FFFFFF` (light) or `#0D1117` (dark).
- **Focus State:** 1px border turns to primary accent (`#0369A1` light / `#38BDF8` dark) without outer diffusion or heavy focus ring glows.
- **Code & Target Path Inputs:** Must employ `label-mono` typography, with optional syntax highlighting for CSS/XPath selectors.

### Toggle Switches & Checkboxes
- **Toggle Switch:** Compact scale (32px width, 18px height). Checked background `#0369A1` (light) or `#38BDF8` (dark). Slider indicator thumb is a solid 14px white circle.
- **Checkboxes:** 14px x 14px square, radius 3px. Checked state shows high-contrast 1px Lucide-style check icon.

### Cards & Target Monitoring Rows
- **Card Shell:** Background `#FFFFFF` (light) or `#161B22` (dark), 1px solid border, 6px radius.
- **List Row Layout:** Tight 10px-12px vertical padding. Left-aligned target title and selector; right-aligned tabular timer badge, diff delta badge, and quick-action menu (pause, refresh now, delete).

### Diff Presentation View
- **Split / Inline Viewport:** Monospace 12px text (`JetBrains Mono`). Added lines utilize the green semantic tint across the full row background with a `+` gutter token. Deleted lines utilize the red semantic tint with a `-` gutter token.