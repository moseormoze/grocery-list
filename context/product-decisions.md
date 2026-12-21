# Product Decisions

Locked decisions. Do not revisit without a new Discovery cycle.

> Most of this file is **open** at project start. Fill in as Discovery cycles close.

## Platform & Stack
| Decision | Value |
|---|---|
| Platform | Mobile-first web app (PWA), not native |
| Locale | Hebrew-first, RTL. English is not in MVP. |
| Hosting | TBD — likely Vercel |
| Database | TBD — likely Neon.tech (PostgreSQL) or Supabase |
| Realtime sync | TBD (Postgres LISTEN/NOTIFY, Supabase Realtime, Pusher, etc.) |
| Cost target | Under $5/month |

## Product Shape
| Decision | Value |
|---|---|
| Sharing model | Two users per list (MVP). Multi-user / multi-list deferred. |
| Built-in list types | Supermarket, pharmacy, house, and vacation abroad. Vacation abroad is pre-populated once; the other types start empty. |
| Auth | TBD — must support inviting a partner |
| Item structure | TBD — name only, or name + qty + category? |
| Check-off behavior | Supermarket, pharmacy, and house lists use the existing trip flow. In vacation-abroad lists, checked means packed; checked items remain until manually changed or the list is deleted. |
| Supermarket categorization | Default to automatic for new items. An explicit choice wins. Otherwise use the household’s latest manual choice for the same name (after normalizing spaces), then a matching AI cache entry, then a fresh classification. Fall back to “other” without learning it. A manual correction affects future additions only. The 500 ms animation runs after a successful automatic save and must never delay it. See [evaluation](../specs/features/07-auto-categorization/ai-evaluation.md) and [release notes](../specs/features/07-auto-categorization/implementation-results.md). |
| Copy list for sharing | Copy only unchecked supermarket items, one per line, with the quantity when present. The button beside Edit copies plain text without changing the list. This replaces the original shopping-prompt idea. See [feature 08](../specs/features/08-shopping-prompt-export/brief.md). |
| Offline support | TBD — fully offline-first vs online-only |

## Visual & Interaction
| Decision | Value |
|---|---|
| Theme | TBD — defer to design tool (v0.dev) |
| Direction | RTL throughout |
| Font | TBD — must have strong Hebrew set (candidates: Rubik, Heebo, Assistant) |

## Open
| Question | Notes |
|---|---|
| Real-time vs eventual sync | What latency is acceptable? |
| Conflict resolution | What happens when both partners add "חלב" at the same second? |
| Item suggestions / autocomplete | Out of scope for MVP unless Discovery argues otherwise |
