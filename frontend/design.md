# Collective interface direction

Source: extracted from the legacy CSS and the ratified interface contract.

Character: calm, friendly, precise collective bookkeeping for Team Infinity. A white sidebar with green pill navigation, a soft grey (#F4F6F5) workspace, white cards (22px radius, soft shadow, no borders), pastel round icon badges, pill buttons and Manrope throughout. Primary green #0C7F45 carries text (AA); brand green #16B364 is for fills only. Logo: Team Infinity infinity mark (components/finance/logo-mark.tsx).

## Build mandate

Preserve the legacy visual hierarchy without its Firebase or allocation logic. Use the tokens in `src/app/globals.css`. Shared pages show collective totals and individual contributions only. Forms explain external verification and server supplied attribution. Never imply that a preview submission saved a financial record.

## Composition and components

Desktop uses a fixed white sidebar, context header, page introduction and content panels; administrators get a floating "Add" pill. Mobile uses a bottom bar plus a labeled dialog menu reaching every page. The public landing page lives at "/" and sends approved signed-in users to /overview; its roadmap is edited in src/config/roadmap.ts. Authentication has a brand panel and focused labeled form. Tables scroll within their card; content must not overflow the viewport. Use shadcn Button and Base UI based dialog primitives, native labeled inputs and semantic tables.

## Responsive behavior

Start with one column. Add metric and form columns at medium widths. Sidebar appears at large widths. Minimum control height is 44px. Focus, dialogs, errors, loading and empty states are required. No external imagery or real roster assets. Manrope is self-hosted at build time through next/font (no runtime font service). Illustrations are inline SVG.

## Do and do not

Use exact decimal strings for display, explicit status text and subtle borders. Keep backend errors honest. No charts implying invented trends, no individual expense shares, no unconfirmed budgets, no fake sessions. Synthetic fixtures are only reachable through the server gated development preview.
