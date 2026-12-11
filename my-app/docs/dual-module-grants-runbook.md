# Dual-module grants (Hallway)

## Eligibility

1. CRM `users.role` is admin-class (`ADMIN`, `SUPER_ADMIN`, `SALES_ADMIN`, `CRM_ADMIN`).
2. DesignMod `users.role` is `ADMIN`.
3. Same canonical email in both databases.
4. CRM `users.hallway_dual_module = 1` (explicit ops grant).
5. Active CRM user.

Hallway does **not** compare password hashes across databases. A single typed password is probed against **both** CRM and Design auth APIs.

## Onboard a new dual user (e.g. Dorothy)

1. Set CRM role `ADMIN`, DesignMod role `ADMIN`, align email (`dorothy@hubinterior.com`, CRM username `Dorothy`).
2. Grant flag — either run `npm run apply-crm-dual-grants` (bootstrap includes Dorothy), or SQL:
   ```sql
   UPDATE CRM.users
   SET hallway_dual_module = 1, hallway_dual_home_default = 'crm'
   WHERE LOWER(TRIM(email)) = 'dorothy@hubinterior.com'
     AND LOWER(TRIM(username)) = 'dorothy';
   ```
3. Run:
   ```bash
   npm run verify-dual-user -- dorothy@hubinterior.com
   ```
   Or call `POST /api/hallway/verify-dual-credentials` with `{ "identifier", "password" }`.
4. If `crmOk` is false, reset CRM password in CRM admin (or set a new shared password) and re-run until `passwordPairInSync` is true.
5. User signs into Hallway once; confirm `moduleStatus` CRM and Design are both `ok`.

## Grant before passwords match

You may set `hallway_dual_module = 1` before passwords align. The user gets dual UI but degraded login until both auths succeed (existing switcher re-auth flow).