# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Tech Stack

Next.js 16 (App Router) + React 19 + Tailwind CSS + Embla Carousel. Hebrew/RTL landing page for a musician.

## Development Commands

Run all commands from this directory (`react-app/`):

```bash
npm install --legacy-peer-deps  # Required — React 19 peer dependency warnings
npm run dev                     # Dev server at http://localhost:3001
npm run build                   # Production build
npm run lint                    # ESLint (flat config v9 format)
```

**Always use `--legacy-peer-deps`** with any `npm install` command.

## Critical Gotchas

### Tailwind `important: true` + Inline Styles

`tailwind.config.js` has `important: true`. When using inline `style` alongside Tailwind classes, all related CSS properties must go in the **same inline object** — otherwise the Tailwind class won't apply:

```jsx
// ✅ CORRECT — all background properties together in inline object
<section style={{ backgroundColor: 'rgba(255,255,255,0.96)', backgroundImage: '...', backgroundSize: '20px 60px' }}>

// ❌ WRONG — Tailwind bg-white/96 won't apply due to inline style specificity
<section className="bg-white/96" style={{ backgroundImage: '...' }}>
```

### Conditional Visibility — Use Classes, Not Inline Styles

```jsx
// ✅ CORRECT
className={`py-3 px-5 ${isTyping ? 'flex' : 'hidden'}`}

// ❌ WRONG — breaks with important: true
className="py-3 px-5 flex" style={{ display: isTyping ? 'flex' : 'none' }}
```

## Styling

- **Tailwind CSS** for all utility styling. Custom extensions in `tailwind.config.js`: colors (`primary` with `light`/`dark` shades, `accent` with a `light` shade), shadows (`musical`, `musical-glow`, `btn-primary`, `btn-primary-hover`, `btn-secondary`, `hero-video`), 5 custom animations (`musical-glow`, `particle-float`, `particle-glow`, `musical-breathe`, `musical-pulse`).
- **`app/globals.css`** (~330 lines) for complex effects that can't be done in Tailwind alone: nav underline animations, Hero particle blur/glow, Embla carousel styles, testimonials gradient background, musical note decorations.
- **No formatter configured** — ESLint only (flat config at `eslint.config.js`).

## RTL Layout

The site is Hebrew. `<html lang="he" dir="rtl">` is set in `app/layout.jsx`. Flexbox/Grid automatically reverse for RTL, text aligns right by default, Embla Carousel is configured with `direction: 'rtl'`. **Always test RTL behavior when modifying layouts.**

## File Structure

```
react-app/
├── app/
│   ├── layout.jsx          # Root layout — sets <html lang="he" dir="rtl">
│   ├── page.jsx            # Landing page (composes the sections below)
│   ├── globals.css         # ~330 lines of complex effects (see Styling)
│   ├── components/
│   │   ├── Hero.jsx, About.jsx, Services.jsx, Testimonials.jsx,
│   │   ├── VideoGallery.jsx, ContactForm.jsx, Navigation.jsx, Footer.jsx
│   │   ├── VideoPage.jsx   # LEGACY (Vite era) — unused, imports uninstalled packages
│   │   └── ui/             # Button.jsx, SectionHeader.jsx (shared primitives)
│   ├── data/videos.js      # Single source of video data (gallery + /video/[videoId] pages)
│   ├── utils/assets.js     # Asset path helpers
│   └── video/[videoId]/page.jsx  # Per-video static pages
├── public/                 # assets/, CNAME, robots.txt, sitemap.xml
├── tailwind.config.js      # important: true; custom colors/shadows/animations
├── next.config.js          # trailingSlash: true; headers() caches /assets/* for 1 week
└── eslint.config.js        # flat config v9
```

`public/CNAME` is likely a GitHub Pages leftover (unverified); Vercel doesn't use it.

## Components

Section components (and `ui/Button.jsx`) use the `'use client'` directive. Server components:
`layout.jsx`, `page.jsx`, `video/[videoId]/page.jsx`, and `ui/SectionHeader.jsx` (no
directive, but it renders as a client component when imported from one). Video pages use
`generateStaticParams()` for static generation at build time.

## Adding a Video

1. `app/data/videos.js` — add an entry. It gets a `/video/<id>` page automatically; include a
   `gallery` object (`title`, `description`, `alt`, `ariaLabel`) to also show it in the homepage
   gallery (`tadmit` has none because it plays in the Hero, whose URL is hardcoded in `Hero.jsx`).
2. `public/sitemap.xml` — add a `<url>` entry for `/video/<id>`

## Deployment

Vercel auto-deploys on every push to `main`. Custom domain `singwithalon.com` via Cloudflare DNS. No `vercel.json` needed — Vercel auto-detects Next.js.
