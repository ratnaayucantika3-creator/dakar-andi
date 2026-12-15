# DESIGN.md — One BSM Corporate Blue Design System

## 1. Brand & Aesthetic Direction
- **Identity:** One BSM Workforce & PKWT Console (`PT Bintang Service Management` — `one.bsmos.co.id`, *"Service By Heart"*)
- **Navigation Shell:** Persistent left corporate sidebar (`264px` desktop, collapsible to `78px` icon rail, slide-over drawer on mobile/tablet) paired with a slim translucent contextual topbar.
- **Visual Direction:** Alive, authoritative One BSM corporate blue pairing — rich Royal Navy sidebar (`#0B2A66` → `#0E3785`) contrasting cleanly against an airy Ice-Blue canvas (`#EEF4FC`) and crisp Pure White elevated panels (`#FFFFFF`) with subtle blue-tinted elevation shadows. Zero dead/flat black.

## 2. Color Tokens (Inspired by `one.bsmos.co.id`)
### Corporate Blue Light Mode (Default)
- **Sidebar:** `linear-gradient(180deg, #0B2A66 0%, #0E3785 52%, #092254 100%)`
- **Active Nav Pill:** `linear-gradient(90deg, #1565E8 0%, #0EA5E9 100%)`
- `--bg`: `#EEF4FC` (Ice-Blue Workspace Canvas)
- `--surface`: `#FFFFFF` (Crisp Elevated Panel)
- `--surface-2`: `#F5F9FF` (Soft Glacial Blue Table Header / Nested Card)
- `--surface-hover`: `#EAF2FE`
- `--line`: `#D6E2F5`
- `--line-strong`: `#B4C9EA`
- `--text`: `#0B1F44` (Deep Navy Ink)
- `--text-2`: `#334E73`
- `--text-3`: `#647DA3`
- `--brand-navy`: `#0B2A66`
- `--brand-blue`: `#0056D6`
- `--brand-cyan` / `--brand-sky`: `#0284C7` / `#0EA5E9`

### Deep Sapphire Navy Mode (Alternate Dark Theme)
- `--bg`: `#0C1B3A` (Rich Sapphire Navy — never flat black)
- `--surface`: `#12264E`
- `--surface-2`: `#173061`
- `--surface-hover`: `#1D3B75`
- `--line`: `rgba(147, 197, 253, 0.16)`
- `--line-strong`: `rgba(147, 197, 253, 0.30)`
- `--text`: `#F1F6FF`
- `--text-2`: `#BFD3F2`
- `--text-3`: `#83A3D4`

### Contract Status Semantics
- **Critical (`< 7 hari` / Expired):** `#DC2626` (Light bg `#FEF2F2`, Dark bg `rgba(220,38,38,0.20)`)
- **Warning (`7–30 hari`):** `#D97706` (Light bg `#FFFBEB`, Dark bg `rgba(234,179,8,0.18)`)
- **Safe (`> 30 hari`):** `#16A34A` (Light bg `#F0FDF4`, Dark bg `rgba(22,163,74,0.20)`)

## 3. Typography
- **Display / Headings:** `Outfit`, `Plus Jakarta Sans`, sans-serif (tight tracking `-0.02em`)
- **UI Body:** `Plus Jakarta Sans`, system-ui, sans-serif
- **Telemetry / IDs / Dates / Counts:** `JetBrains Mono`, ui-monospace, monospace (`tabular-nums`)
