# Design rules

Why the kit looks the way it does, which patterns mark a page as AI-generated, and the checklist every screen change should pass.

## 1. What reads as AI-generated

Anthropic's own guidance for Claude names the defaults to avoid, and designers describe the same tells. The most widely reported:

| Trait | How widely reported | Sources |
|---|---|---|
| Purple or indigo to blue gradients, especially on white | Very widely | Anthropic cookbook and skill; Tailwind's `bg-indigo-500` default; designer write-ups |
| Inter, Roboto or system fonts with no typographic decision | Very widely | Anthropic; NN/g field test |
| Identical rounded cards in threes, an icon in a tinted square on each | Very widely | Anthropic frontend-design skill ("the SaaS-card kit") |
| Large rounding and soft colored shadows everywhere | Widely | Several |
| Centered hero with a pill badge and one accented word | Widely | Anthropic skill, designer write-ups |
| Gradient-filled text | Widely | "Strong fingerprint" in pattern lists |
| Weightless copy: superlatives, invitations ending in an exclamation mark, arrows on buttons | Widely | Anthropic skill, designer write-ups |
| Big-number stat band with count-up | Moderately | Anthropic skill |
| Fade-up on every section, hover lift, endless loops | Moderately | Anthropic skill |
| Glassmorphism, blobs and orbs, AI-made illustrations | Occasionally to moderately | Pattern lists, NN/g |

Anthropic also warns about the next cliché after purple: cream backgrounds with a high-contrast serif and a terracotta accent, or near-black with one neon accent. Moving away from one default must not land on another.

Sources:

- Anthropic, Prompting for frontend aesthetics: https://platform.claude.com/cookbook/coding-prompting-for-frontend-aesthetics
- Anthropic, frontend-design skill: https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md
- Claude blog, Improving frontend design through skills: https://claude.com/blog/improving-frontend-design-through-skills
- NN/g, AI prototyping tools: https://www.nngroup.com/articles/ai-prototyping/

## 2. Research behind the rules

### Homogenization

- Doshi and Hauser, Science Advances 2024: AI-assisted stories were rated more creative one by one, but became more alike as a group. https://pubmed.ncbi.nlm.nih.gov/38996021/
- Wadinambiarachchi et al., CHI 2024: designers with AI image support fixated more on the first example and produced fewer, less varied ideas. https://arxiv.org/abs/2403.11164
- Goree et al., CHI 2021: website layouts were already converging before generative AI. https://vision.soic.indiana.edu/web-project
- Shin et al., 2026: frictionless generation worsens homogenization; deliberate review steps ("productive friction") counter it. https://arxiv.org/abs/2603.13036
- Imteyaz et al., 2026: 120 interfaces from five AI tools converged in appearance and layout. https://arxiv.org/abs/2607.22928

What this means: a better font or palette alone does not fix it. The fix is decisions taken from the product's own world (HRD-Net screens, attendance registers, official forms), written down before code, and checked in review. Section 4 is that check.

### Korean typography and accessibility

- KRDS (범정부 UI/UX 디자인 시스템): Pretendard GOV, body 17px (minimum 16px), line height 150% or more, letter spacing 0 for body text, weights 400 and 700, heading steps of 1.25 to 1.5, contrast 4.5:1 (3:1 for large text). https://www.krds.go.kr/html/site/style/style_03.html
- W3C KLREQ: Hangul breaks lines at word boundaries; `word-break: keep-all` is correct. https://www.w3.org/TR/klreq/
- USWDS: 45 to 90 characters per line, line height 1.5 or more. https://designsystem.digital.gov/components/typography/
- WCAG 2.2: 1.4.3 contrast, 1.4.11 non-text contrast, 2.2.2 pause moving content that lasts over 5 seconds, 2.4.11 focus not hidden by sticky headers, 2.5.8 target size 24px. https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/
- KWCAG 2.2 covers the same points for Korean public services, including a stop control for content that changes automatically.

### Design systems and information design

- GOV.UK: "Be consistent, not uniform"; credibility needs almost no decoration; its two-tone focus state passes contrast on any background. https://www.gov.uk/guidance/government-design-principles
- KRDS: carries the conventions that training institutions already use daily on 고용24.
- Stephen Few, Common Pitfalls in Dashboard Design: avoid decoration and overuse of color; give numbers context. https://www.perceptualedge.com/articles/Whitepapers/Common_Pitfalls.pdf
- Edward Tufte: maximize data ink, remove chartjunk.
- NN/g heuristics: match the real world, be consistent, show only what is needed. https://www.nngroup.com/articles/ten-usability-heuristics/

## 3. Tokens

| Token | Value | Note |
|---|---|---|
| Primary | `#1f4fbf` (hover `#173c94`) | White text 7.2:1. The same blue as the admin default |
| Ink | `#0f172a` to `#1c2330` | |
| Secondary text | `#475569` | 7.5:1 on white |
| Muted text | `#64748b` (public), `#5f6875` (admin) | 4.7:1 and 5.2:1. Never `#94a3b8` for text |
| Lines | `#e2e5ea` | |
| Surfaces | `#ffffff`, `#f6f7f9` | Flat, no gradient washes |
| Radius | 4, 8, 12 px | Buttons 8 px |
| Shadow | `0 1px 2px rgba(16, 24, 40, .06)` | One neutral shadow, no colored glow |
| Type | Pretendard, 400 and 700 | Body 16 to 17 px, line height 1.6, display letter spacing at most -0.02em |
| Focus | 3 px `#111827` outline plus 5 px white halo | Visible on any brand color |
| Brand text color | WCAG contrast pick between white and `#111827` | `inkFor` in `src/lib/util.ts` |

## 4. Review checklist

Run this before merging any change to a screen.

- [ ] No gradient as decoration, no gradient text
- [ ] Each section answers a real question an administrator has; no section exists only to fill a template
- [ ] Copy states something specific and checkable. No superlatives, no exclamation marks, no English labels over Korean headings, no arrows on buttons
- [ ] Korean copy reads like an official or business document: report-style noun endings (관리, 산정, 지원, 제공, 가능), no conversational or polite endings (~해요, ~하세요, ~드려요, ~합니다), no filler, no translationese (~를 위한, ~에 대한, ~을 통해)
- [ ] Korean copy has no middle dots, angle-bracket quotes, arrows or em dashes
- [ ] Numbers carry context (target, period, unit), and use tabular figures
- [ ] Text contrast 4.5:1 or more, large text and UI parts 3:1 or more
- [ ] Anything that moves on its own for more than 5 seconds can be paused, and pauses on hover and focus
- [ ] Content is visible without JavaScript
- [ ] Focus is visible and not hidden under the sticky header
- [ ] Works at 360 px wide with no sideways scrolling
- [ ] Not swapped for the next default (cream and serif with terracotta, or black with neon)

## 5. Applied, and open decisions

Applied across the landing page, intro deck, share image, logo and admin app:

- solid primary instead of the blue-to-violet gradient; no gradient text
- concrete hero headline; English section labels removed
- readable muted text; WCAG-based text color for institution brand colors (the default orange accent now gets dark text)
- two-tone focus ring and scroll padding under the sticky header
- pause button for the rotating institution screens, also paused on focus
- reveal-on-scroll only when scripts run, so content never stays hidden
- count-up stat band replaced by a five-step training flow (recruitment, attendance, allowance, completion, employment) that animates once and then stays still

Open, because they change the look the landing page was asked to have:

| Item | Audit finding | Option |
|---|---|---|
| Floating phone mockups in the hero | Fake miniature screens; administrators work on desktops | Replace with one real screenshot of the attendance grid and one of trainee check-in |
| Generated illustrations (`hero-blob`, `mint-blob`, `role-*.webp`) | AI-made textures and clay figures; purple blobs now clash with the solid blue | Remove, or use real screenshots |
| Endless decorative motion (blob drift, phone float, pulse) | Fails WCAG 2.2.2 without a stop control | Stop after one cycle, or remove |
| Centered hero layout | Generic hero | Left-aligned text with a screenshot on the right |
| Glass role cards | Card-kit pattern with glassmorphism | Plain ordered steps |
