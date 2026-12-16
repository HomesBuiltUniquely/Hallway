# Booking announcement dedupe

## Problem
CRM delete/re-enter creates new booking rows and historically UUID announcement ids (`crm-booking-{uuid}`). Amount/branch text can drift (`₹20.97L` vs `₹20.63L`, `JP NAGAR` vs `JP_NAGAR`), so exact-content or numeric-id-only merges miss duplicates.

## Solution
- **Canonical id** prefers `crm-booking-lead-{type}-{id}-{ymd}` when CRM lead is known.
- **Story / customer collapse** groups the same deal by rep + customer (and lead id when present), even when INR or branch labels differ.
- **Newest CRM / newest DB copy** drives title/content.
- **Reactions/comments** merge onto the surviving row (latest reaction per viewer).
- **Feed + client collapse** keep one card; archive skips aliases for stories already live.
- **Reconcile** unions UUID / story / lead rows that share lead or customer keys.

## Ops

```bash
# Multiple CRM rows same lead this month
npm run merge-duplicate-booking-announcements -- --dry-run
npm run merge-duplicate-booking-announcements

# Orphan DB rows (Priti ×3 with 1 CRM row)
npm run reconcile-booking-announcements -- --dry-run
npm run reconcile-booking-announcements
```

After deploy: refresh home feed once; verify one card per deal and unified engagement counts.