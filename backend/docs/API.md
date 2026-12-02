# WorkStudio Backend API

Base path: `/api`. Except the provider callback described below, requests use UTF-8 JSON (`Content-Type: application/json`). Success envelopes are `{"data":...}`; errors are `{"error":{"code":"...","message":"...","details":...}}`. `details` is optional. Timestamp fields use ISO 8601 UTC; date-only and clock-time inputs use the facility timezone. Currency amounts are decimal strings in responses. All responses use `Cache-Control: no-store`. Local examples use development HTTP on loopback; use HTTPS in deployment.

## Authentication endpoints

| Method | Path | Authentication | Success |
| --- | --- | --- | --- |
| GET | /api/health | Public | 200 database reachable; 503 unavailable |
| POST | /api/auth/register | Public, IP limited | 201 account created |
| GET | /api/auth/verify-email?token=TOKEN | Single-use email token | 200 confirmed |
| POST | /api/auth/verify-email | Single-use email token in JSON | 200 confirmed |
| POST | /api/auth/resend-verification | Public, IP limited | 202 generic confirmation |
| POST | /api/auth/login | Public, account/IP limited | 200 Bearer token and own profile |
| POST | /api/auth/logout | Active Bearer token | 200 current session invalidated |
| GET | /api/auth/me | Active Bearer token | 200 own profile, including nullable phone |
| PATCH | /api/auth/me | Active Bearer token | 200 updated own profile |
| GET | /api/admin/session | Active administrator Bearer token | 200 administrator's own profile |

`/api/admin/session` returns the authenticated administrator's own profile. No public user-ID lookup endpoint is exposed. Unverified clients can log in and read their profile, but must confirm their email before creating bookings.

## Register

`POST /api/auth/register`:

```json
{"name":"QA Client","email":"qa.client@example.com","password":"WorkStudio-example-password!"}
```

Name is required, trimmed, 1-100 characters. Email is trimmed, normalized to lowercase, validated, and limited to 254 characters. Password is at least 8 characters and at most 72 UTF-8 bytes; whitespace is significant. Unknown properties, including `role`, are rejected with 400. No plaintext password/hash is returned.

201 in the selected development preview mode:

```json
{
  "data": {
    "user": {
      "id": "11111111-1111-4111-8111-111111111111",
      "name": "QA Client",
      "email": "qa.client@example.com",
      "role": "CLIENT",
      "emailVerifiedAt": null,
      "createdAt": "2026-10-29T10:00:00.000Z"
    },
    "emailDelivery": {
      "status": "development_preview",
      "message": "No email was sent. Open this development-only link to verify.",
      "verificationUrl": "http://127.0.0.1:3000/api/auth/verify-email?token=REPLACE_WITH_64_HEX_CHARACTERS"
    }
  }
}
```

The example UUID/date are illustrative. SMTP mode returns `accepted_by_smtp` or `failed` with an explanation, never a preview link. A failed email send does not roll back the account; use resend. Duplicate email, including case variants, returns 409 `EMAIL_ALREADY_REGISTERED`. Invalid fields return 400 `VALIDATION_ERROR`.

## Verify email and resend

Open the supplied GET confirmation URL, or send:

`POST /api/auth/verify-email`:

```json
{"token":"COPY_THE_64_CHARACTER_HEX_TOKEN_FROM_THE_LINK"}
```

200: `{"data":{"message":"Your email address has been confirmed."}}`.

Malformed tokens return 400 `VALIDATION_ERROR`; unknown/consumed tokens return 400 `INVALID_VERIFICATION_TOKEN`; an expired or concurrently replaced/consumed token returns 400 `EXPIRED_VERIFICATION_TOKEN`. Verification is atomic, single-use, and sets the user's verification timestamp. GET returns JSON; it does not render or redirect to a frontend page.

`POST /api/auth/resend-verification`:

```json
{"email":"qa.client@example.com"}
```

202: `{"data":{"message":"If this address belongs to an unverified account, a new confirmation link has been requested."}}`.

Preview mode (including the Render demonstration) additionally includes `data.emailDelivery.verificationUrl` for existing unverified accounts. In SMTP mode the response is generic even if delivery failed; failures are logged without token/recipient data. Existing confirmed and unknown accounts also receive the generic response. A successful resend replaces the prior token, so use the latest email/link. No registration retry is necessary.

## Login

`POST /api/auth/login`:

```json
{"email":"qa.client@example.com","password":"WorkStudio-example-password!"}
```

200:

```json
{
  "data": {
    "accessToken": "JWT_RETURNED_BY_LOGIN",
    "tokenType": "Bearer",
    "expiresAt": "2026-10-29T18:00:00.000Z",
    "idleTimeoutSeconds": 1800,
    "user": {
      "id": "11111111-1111-4111-8111-111111111111",
      "name": "QA Client",
      "email": "qa.client@example.com",
      "role": "CLIENT",
      "emailVerifiedAt": "2026-10-29T10:01:00.000Z",
      "createdAt": "2026-10-29T10:00:00.000Z"
    }
  }
}
```

Wrong email or password: 401 `INVALID_CREDENTIALS`, with the same message for both. Unknown fields or malformed bodies return 400. A correct password does not bypass an active account block. Account throttling: 429 `LOGIN_TEMPORARILY_LIMITED`, `Retry-After` header, and `error.details.retryAfterSeconds`. IP throttling returns 429 `TOO_MANY_REQUESTS`.

## Protected routes and logout

Use `Authorization: Bearer JWT_RETURNED_BY_LOGIN`. Tokens must not be supplied as query parameters, request-body fields or cookies. Roles in request bodies or JWT payload alterations never grant authority.

`GET /api/auth/me` returns `{"data":{"user":{...}}}` with the same public user fields shown above. It returns only the authenticated user's profile; no password hash or other clients' data is exposed. Additional query fields cannot select a different user.

`GET /api/admin/session` returns that same envelope for administrators. A client receives 403 `FORBIDDEN`. An unauthenticated request receives 401.

`POST /api/auth/logout` with JSON `{}` and the Bearer header returns:

```json
{"data":{"message":"This session has been signed out."}}
```

Reusing that token on any protected endpoint then returns 401 `UNAUTHENTICATED`, including a repeated logout. Other login sessions remain valid. Missing, altered, expired, inactive or logged-out tokens return 401 and `WWW-Authenticate: Bearer`. JWT algorithm, signature, issuer, audience, expiry and required claims are checked before the live database session check. There are no refresh tokens.

## Health and common errors

`GET /api/health`: 200 `{"data":{"status":"ok","database":"reachable"}}`. Once running, loss of database connectivity returns 503 `DATABASE_UNAVAILABLE`. Normal server startup checks database connectivity and the User, Booking and Payment tables.

- 400: field validation, invalid JSON, invalid/expired verification token, or insecure production transport.
- 401: invalid credentials, missing/invalid/inactive token.
- 403: role denied or disallowed browser origin.
- 404: unknown route.
- 409: duplicate registration, catalog-name conflicts, booking conflicts, stale versions, or idempotency conflicts.
- 413: JSON body larger than 16 KB; provider callbacks have the separate 64 KB/form limits described below.
- 415: missing/wrong JSON Content-Type or unsupported compression/encoding.
- 429: IP or account limit; observe Retry-After.
- 500: unexpected server/database failure; internal details are logged safely and never returned.
- 503: database unavailable on health check or temporary resource contention.

Validation error example:

```json
{"error":{"code":"VALIDATION_ERROR","message":"Check the submitted fields.","details":[{"field":"password","message":"Too small: expected string to have >=8 characters"}]}}
```

Use error codes as the stable application contract; human-readable validation messages may change with Zod. CORS allows only configured origins and the Content-Type/Authorization/Idempotency-Key headers. Production CORS configuration permits HTTP only for exact localhost/127.0.0.1 hostnames; other origins require HTTPS. Ports are part of the explicit allowlist and no wildcard is supported. CORS is not authentication; Android and non-browser clients still need Bearer tokens.

## PowerShell walkthrough

Run the backend first with the configured database, then execute these requests in a separate PowerShell terminal. These are manual examples, not an automated test suite.

```powershell
$api = "http://127.0.0.1:3000/api"
$registrationBody = @{
  name = "QA Client"
  email = "qa.client@example.com"
  password = "WorkStudio-example-password!"
} | ConvertTo-Json
$registration = Invoke-RestMethod "$api/auth/register" -Method Post -ContentType "application/json" -Body $registrationBody

# Development preview only: use the returned URL without printing the token.
$confirmation = Invoke-RestMethod $registration.data.emailDelivery.verificationUrl

$loginBody = @{
  email = "qa.client@example.com"
  password = "WorkStudio-example-password!"
} | ConvertTo-Json
$login = Invoke-RestMethod "$api/auth/login" -Method Post -ContentType "application/json" -Body $loginBody
$authHeaders = @{ Authorization = "Bearer " + $login.data.accessToken }
Invoke-RestMethod "$api/auth/me" -Headers $authHeaders
# A client should receive HTTP 403 here:
Invoke-RestMethod "$api/admin/session" -Headers $authHeaders
Invoke-RestMethod "$api/auth/logout" -Method Post -ContentType "application/json" -Body "{}" -Headers $authHeaders
# The logged-out token should now receive HTTP 401:
Invoke-RestMethod "$api/auth/me" -Headers $authHeaders
```

Use a new disposable email when repeating registration. Avoid sharing terminal output containing tokens, links or private user information.

## Booking rules

- Unpaid holds become **CANCELLED** with **PAYMENT_TIMEOUT** when their original deadline is reached. The default hold is 15 minutes, configurable with BOOKING_HOLD_MINUTES. There is no EXPIRED status.
- Tariffs are positive UAH hourly rates. New occurrences require positive whole-hour durations and save rate ? hours. The selected tariff name and amount are snapshotted at booking creation; later catalog edits do not reprice reservations.
- Only administrators can edit or cancel bookings. Clients can retrieve only their own bookings and notifications.
- Facility-local dates and hours are interpreted in the configured IANA timezone; booking instants are stored in UTC.
- The calendar defaults to the current month and supports explicit date bounds for day, week or month views.

## Facility configuration and request limits

Add or customize these environment variables in the ignored backend/.env:

```dotenv
FACILITY_TIME_ZONE=Europe/Kyiv
FACILITY_OPENING_HOURS='{"MON":{"open":"08:00","close":"22:00"},"TUE":{"open":"08:00","close":"22:00"},"WED":{"open":"08:00","close":"22:00"},"THU":{"open":"08:00","close":"22:00"},"FRI":{"open":"08:00","close":"22:00"},"SAT":{"open":"08:00","close":"22:00"},"SUN":{"open":"08:00","close":"22:00"}}'
BOOKING_HOLD_MINUTES=15
RESERVATION_SWEEP_INTERVAL_MS=1000
MAX_RECURRING_OCCURRENCES=366
AVAILABILITY_SUGGESTION_DAYS=14
```

Use single quotes around the JSON value in a dotenv file. Define all seven weekdays; use `null` for a closed day. Each open day has one same-day opening interval; overnight/multiple daily opening windows are not supported by the current configuration format. Missing or ambiguous local times around DST transitions are rejected; timestamps are never silently normalized. Opening hours use HH:mm and the facility timezone, not the browser/host timezone.

The sweep interval must be 100-1000 ms. MAX_RECURRING_OCCURRENCES is a configurable request-size safeguard. Calendar queries are limited to a 366-day range; paginated results allow pageSize 1-100. Availability suggestions search the configured number of following days and return at most three matching dates, explicitly reporting the search horizon.

## Data integrity and retention

| Model | Purpose |
| --- | --- |
| Workspace | Name/type/location/description, operational status, optional normalized map coordinates, version and logical deletion |
| Tariff | Name, Decimal(12,2) price, version and logical deletion |
| Booking | Client/workspace/tariff references, UTC interval, saved names/price, status, immutable hold deadline, cancellation reason, optional series, version |
| BookingSeries | Client, weekdays (Monday=1 through Sunday=7), date period and local occurrence times |
| AuditLog | Administrator/action/resource/timestamp/details, with optional idempotency request hash and original result |
| Notification | Durable client-owned booking/payment event and read timestamp |
| Payment | Per-booking attempt, saved tariff/amount, MOCK or LIQPAY_TEST references, immutable checkout metadata, result, completion time and client-scoped key |
| PaymentCallback | Append-only selected verified callback fields/hash and processing disposition; no signed payload or card data |

These models reference User records. Payment attempts reference an existing booking, tariff and client, store the snapshotted amount/currency/provider, and retain immutable completed results and idempotency metadata.

Database safeguards include:

- Case-insensitive unique names among non-deleted workspaces/tariffs, positive prices, interval and map-coordinate checks, foreign keys and query indexes.
- A PostgreSQL GiST exclusion constraint on workspaceId and the half-open UTC interval `[startsAt, endsAt)`, applying to PENDING_PAYMENT and CONFIRMED. Adjacent bookings are valid; overlapping active rows are rejected even if a writer bypasses the service.
- A trigger protecting the original tariff/price snapshot, creation time and payment deadline from later mutation. Edits never extend the payment hold.
- Terminal-status and permitted-transition checks; Cancelled bookings require a reason. Pending-to-Confirmed additionally requires a successful payment before the original deadline.
- Unique successful payment per booking, immutable completed payment records, and booking/tariff/owner/amount consistency checks.
- Triggers rejecting audit UPDATE, DELETE and TRUNCATE. No audit mutation endpoint exists. Production database-role/owner privileges still need appropriate operational management; these triggers are not a claim of protection from a database superuser.

Custom exclusion constraints, partial expression indexes and triggers are intentionally recorded in SQL rather than Prisma schema syntax. Preserve them when reviewing future migrations; do not replace migrations with db push.

Deletion is logical: deleted items disappear from the catalog and cannot be selected for new bookings, while foreign keys/history remain intact. Workspace deletion is refused while current/upcoming active bookings exist. Deleting an unused item permits reuse of its name. A tariff referenced by any payment attempt, including a failed attempt, cannot be deleted (409 TARIFF_HAS_PAYMENTS). An existing pending booking can still pay its saved amount after a tariff was logically deleted before any attempt existed; the referenced tariff row is retained.

## Administrator mutations and concurrency

Every administrator **mutation** also requires `Idempotency-Key: UUID`. Generate a new UUID for each new intended operation. Retrying exactly the same operation with the same key returns the original response without duplicate changes, audit records or notifications. Reusing the key for a different URL/body returns 409 IDEMPOTENCY_KEY_REUSED. Cached results describe the original action; GET the resource again for current status/version.

Administrator updates/deletes/status changes supply the latest `version`. A stale version returns 409 VERSION_CONFLICT and the current version; refresh and retry with a new operation key. Deletion, booking creation/edit/cancel, and Unavailable status changes require explicit confirmation as shown below.

Workspace rows are locked in UUID order for booking creation, edits, cancellations, status resolution and hold release. Conflict checks, price reads and saves share one transaction, with the exclusion constraint as the final guard. Failed operations leave no partially created booking/series or partially applied status resolution. Lock/contention timeouts return 503 RESOURCE_BUSY with Retry-After; retry administrator operations with their original idempotency key.

CORS allows GET/POST/PATCH/DELETE/OPTIONS and the Idempotency-Key header for configured origins. Interval availability, available-slots and notification polling reads have a dedicated 12,000 requests/minute per-IP limit, accommodating a shared coworking network; other request limits are listed below. Client-side authentication and privacy checks remain necessary regardless of CORS.

Non-polling requests are limited to 300 per 15 minutes per IP; login and confirmation requests share 100 per 15 minutes; registration and resend each allow 10 per hour. IP limits use process memory and reset on restart. Account login limits persist in PostgreSQL: by default, five failed attempts within a 15-minute inactivity window block login for 15 minutes. A successful login resets the counter. Session defaults are eight hours absolute expiry and 30 minutes inactivity; verification links expire after 24 hours. These values are configurable through .env.example.

## Catalog, booking and notification endpoints

All paths below are relative to `/api`.

| Method | Path | Access |
| --- | --- | --- |
| GET | /workspaces | Public workspace catalog/map data |
| GET | /workspaces/:id | Public non-deleted workspace |
| GET | /workspaces/availability | Public availability, no client/booking identifiers |
| GET | /workspaces/:id/available-slots | Public free ranges for a required local date; no private booking data |
| GET | /tariffs | Authenticated Client or Administrator |
| GET | /admin/workspaces | Administrator |
| GET | /admin/workspaces/:id | Administrator |
| POST | /admin/workspaces | Administrator, idempotency key |
| PATCH | /admin/workspaces/:id | Administrator, key and version |
| DELETE | /admin/workspaces/:id | Administrator, key/version/confirmation |
| GET | /admin/workspaces/:id/affected-bookings | Administrator; affected private bookings and alternative desks |
| PATCH | /admin/workspaces/:id/status | Administrator, key/version; full resolution when Unavailable |
| GET | /admin/tariffs | Administrator |
| POST | /admin/tariffs | Administrator, key |
| PATCH | /admin/tariffs/:id | Administrator, key/version |
| DELETE | /admin/tariffs/:id | Administrator, key/version/confirmation |
| POST | /bookings | Authenticated email-verified Client |
| POST | /bookings/recurring/preview | Authenticated Client; target client must be email-verified |
| POST | /bookings/recurring | Authenticated email-verified Client, confirm=true |
| GET | /bookings/history | Client, own records only |
| GET | /bookings/calendar | Client, own current/upcoming active records |
| GET | /bookings/:id | Client, own record only; another client's reference returns 404 |
| GET | /bookings/:id/payments | Client, own booking attempts only |
| POST | /bookings/:id/mock-payments | Email-verified Client, own eligible booking, key; explicit non-production opt-in |
| POST | /bookings/:id/payments/liqpay | Email-verified Client, own eligible booking, key; explicit LiqPay test configuration |
| POST | /payments/liqpay/callback | Public provider form endpoint; cryptographically signed test result required |
| GET | /admin/bookings | Administrator; filtered/paginated list |
| GET | /admin/bookings/:id | Administrator |
| POST | /admin/bookings | Administrator, key; selected owner must be an email-verified Client |
| PATCH | /admin/bookings/:id | Administrator, key/version/confirmation |
| POST | /admin/bookings/:id/cancel | Administrator, key/version/confirmation |
| GET | /notifications | Client, own notifications |
| POST | /notifications/:id/read | Client, own notification; JSON {} |

There is no public administrator provisioning, client cancellation/edit, or direct booking-status assignment endpoint. There is no price or status field accepted from the client when creating a booking.

## Catalog and map-data examples

POST /admin/workspaces:

```json
{"name":"Desk A1","type":"Desk","location":"Main hall, zone A","description":"Desk next to the window","mapPosition":{"x":0.25,"y":0.40}}
```

The workspace is always created FREE, version 1. mapPosition is optional (or null to clear it), with x/y in [0,1] relative to the frontend team's floorplan. No physical measurements or rendering are assumed. IDs, location, status and optional coordinates are supplied; the React/Android teams provide the visual floorplan. A catalog update cannot change operational status.

PATCH /admin/workspaces/:id can contain any changed catalog fields plus version:

```json
{"version":1,"description":"Desk with a monitor","mapPosition":{"x":0.30,"y":0.40}}
```

POST /admin/tariffs:

```json
{"name":"Standard reservation","price":"150.00"}
```

JSON numeric prices are also accepted when representable with at most two decimal places. Values must be positive and fit Decimal(12,2). PATCH accepts name/price plus version. DELETE uses `{"version":1,"confirm":true}`. Names are trimmed and unique ignoring case among active catalog records.

## Availability for seat selection

`GET /workspaces/availability?date=2026-11-02&startTime=10:00&endTime=11:00`

date is YYYY-MM-DD in the facility timezone; clock values are HH:mm. Supply both startTime and endTime or neither. If supplying times, date is required. Invalid dates, reversed intervals, past dates and intervals outside configured hours are rejected. A same-day interval that has already ended is reported unavailable.

With date only, the response describes availability at opening time on a future date, or now during today's working hours. After closing or on a closed day it reports no current availability and suggests later dates. A currently blocked interval does not automatically imply the desk is unavailable for the whole day; request another interval.

Response excerpt:

```json
{
  "data": {
    "asOf":"2026-11-02T07:00:00.000Z",
    "date":"2026-11-02",
    "facility":{"timeZone":"Europe/Kyiv","openingHours":{"MON":{"open":"08:00","close":"22:00"}},"currency":"UAH"},
    "requestedInterval":{"startsAt":"2026-11-02T08:00:00.000Z","endsAt":"2026-11-02T09:00:00.000Z"},
    "workspaces":[{
      "id":"WORKSPACE_UUID","name":"Desk A1","status":"FREE","location":"Main hall, zone A",
      "mapPosition":{"x":0.25,"y":0.40},"available":true,
      "unavailableReason":null,"availableUntil":"2026-11-02T10:00:00.000Z"
    }],
    "suggestedDates":[],
    "suggestionSearchDays":14,
    "recommendedPollIntervalMs":1000,
    "message":null
  }
}
```

The real facility object contains all seven weekdays and workspace objects contain their remaining public catalog fields. availableUntil is the start of the next blocking booking or closing time, whichever is earlier; it is null for an unavailable requested interval.

UNAVAILABLE blocks every interval until changed. OCCUPIED blocks an interval including the current moment, but permits later free intervals. FREE does not override bookings. Pending Payment bookings block until their payment deadline; Confirmed bookings block their booked intervals. Cancelled/Completed bookings do not. Public responses contain no private client identities or booking references.

The API reads live database state and uses Cache-Control: no-store. Poll this endpoint every second while the selection screen is visible to meet the SRS two-second display target under normal conditions; stop polling when hidden. No WebSocket or UI rendering is implemented. Selecting/previewing a desk **does not reserve it**. Only successful confirmed POST creation creates a hold; always handle a subsequent 409 conflict even if the last availability response was free.

## Available time ranges for one workspace

`GET /api/workspaces/:id/available-slots?date=YYYY-MM-DD` is public and read-only. It returns the chronological free ranges for one non-archived workspace and one facility-local day. It complements `GET /workspaces/availability`, which continues to check a particular interval; neither endpoint creates a reservation.

| Parameter | Requirement |
| --- | --- |
| id (path) | Valid workspace UUID; unknown/archived workspaces return 404 |
| date (query) | Required real calendar date, YYYY-MM-DD, today or later in the facility timezone |
| Other query fields | Rejected; stepMinutes/duration/startTime/endTime are not parameters of this endpoint |

Example: `GET /api/workspaces/11111111-1111-4111-8111-111111111111/available-slots?date=2026-11-10`.

Illustrative 200 response for a future Tuesday, with 10:00-11:00 and 14:00-16:00 reserved:

```json
{
  "data": {
    "workspaceId": "11111111-1111-4111-8111-111111111111",
    "workspaceStatus": "FREE",
    "date": "2026-11-10",
    "timeZone": "Europe/Kyiv",
    "openingHours": {"open":"08:00","close":"22:00"},
    "asOf": "2026-11-09T10:17:25.500Z",
    "recommendedPollIntervalMs": 1000,
    "availableRanges": [
      {"startTime":"08:00","endTime":"10:00","startsAt":"2026-11-10T06:00:00.000Z","endsAt":"2026-11-10T08:00:00.000Z"},
      {"startTime":"11:00","endTime":"14:00","startsAt":"2026-11-10T09:00:00.000Z","endsAt":"2026-11-10T12:00:00.000Z"},
      {"startTime":"16:00","endTime":"22:00","startsAt":"2026-11-10T14:00:00.000Z","endsAt":"2026-11-10T20:00:00.000Z"}
    ],
    "unavailableReason": null,
    "message": null
  }
}
```

startTime/endTime are facility-local HH:mm; startsAt/endsAt are the corresponding UTC instants. Use UTC instants to order/compare times and the configured timezone for display. asOf is the server instant used for deadline and current-day checks.

Rules:

- The service reuses the configured weekly schedule and timezone helpers. A null weekday is closed; openingHours is null in its response. The schedule is currently operator-configured through FACILITY_OPENING_HOURS, not an administrator API.
- UNAVAILABLE returns no ranges. OCCUPIED excludes the current moment only; it has no inferred future release time and does not block later intervals or future days. FREE still checks bookings.
- CONFIRMED bookings and PENDING_PAYMENT bookings whose paymentDeadline is strictly after asOf block their UTC intervals. CANCELLED, COMPLETED and expired holds do not block. Recurring occurrences follow the same rules as single bookings.
- Relevant blocks are clipped to the permitted operating interval, sorted and merged, including adjacent/overlapping blocks. Subtract their union using half-open intervals [start,end); adjacent reservations never create a false gap.
- Today begins at the later of opening time and the next whole minute strictly after asOf. Past time is excluded. This also avoids presenting an OCCUPIED workspace as bookable at the current instant.
- Returned boundaries respect the existing HH:mm input precision: starts round up and ends round down to whole minutes; empty ranges are omitted. This matters for historical records with sub-minute timestamps. No 30/60-minute alignment or new duration rule is imposed.
- A repeatable-read transaction reads workspace status and booking intervals consistently. It selects only the booking start/end fields and never exposes booking IDs, owners, payment data or counts. It does not run lifecycle cleanup or mutate expired records.
- Responses use Cache-Control: no-store and the same 12,000/minute per-IP polling limit as interval availability. Poll only while the selection screen is active; an availability response is a snapshot, not a guaranteed hold. Booking creation still rechecks atomically and may return 409.

Clients choose a valid positive whole-hour start/end pair inside a returned range using the existing booking endpoint. A 30-minute Android selection step is optional UI behavior. This endpoint returns ranges rather than fixed-duration slots or every possible start/end combination. Historical booking snapshots and LiqPay agreed amounts are unchanged; new booking amounts use the hourly rate multiplied by a positive whole-hour duration.

Empty responses retain the same envelope/metadata, with availableRanges=[]:

| unavailableReason | Meaning |
| --- | --- |
| WORKSPACE_UNAVAILABLE | Operationally unavailable; this takes priority if the facility is also closed |
| FACILITY_CLOSED | Closed weekday, or no selectable operating time remains today |
| NO_AVAILABLE_RANGES | The remaining operating interval has no bookable gap |
| null | One or more ranges exist |

Errors retain the existing JSON error envelope: 400 VALIDATION_ERROR for missing/invalid/duplicate query fields or malformed UUID/date; 400 DATE_IN_PAST for a past local date; 400 INVALID_LOCAL_TIME for missing/ambiguous configured opening/closing times at a timezone transition; 404 WORKSPACE_NOT_FOUND for unknown or archived workspaces; 429 TOO_MANY_REQUESTS for the polling limit; 500 INTERNAL_ERROR for an unexpected database failure.

### Read-only PowerShell checks

Use a separately prepared **non-production QA dataset** and a local API instance. These commands do not seed data, create bookings, change statuses/settings or initiate payments. Replace every fixture UUID/date using the QA dataset; do not create these scenarios in production just to test this endpoint. Dates below assume the prototype daily 08:00-22:00 hours; adapt expected boundaries to the fixture schedule and choose future dates.

```powershell
# From backend/, with the local server already running:
$api = "http://127.0.0.1:3000/api"
$date = "2026-11-10" # Replace with a future facility-local date when repeating.
$ids = @{
  Empty = "REPLACE_WITH_EMPTY_WORKSPACE_UUID"
  One = "REPLACE_WITH_ONE_BOOKING_WORKSPACE_UUID"
  Several = "REPLACE_WITH_SEVERAL_BOOKINGS_WORKSPACE_UUID"
  Adjacent = "REPLACE_WITH_ADJACENT_BOOKINGS_WORKSPACE_UUID"
  Full = "REPLACE_WITH_FULL_DAY_WORKSPACE_UUID"
  Unavailable = "REPLACE_WITH_UNAVAILABLE_WORKSPACE_UUID"
  Archived = "REPLACE_WITH_ARCHIVED_WORKSPACE_UUID"
  ExpiredHold = "REPLACE_WITH_EXPIRED_HOLD_WORKSPACE_UUID"
}
function Get-FreeRanges([string]$id, [string]$day = $date) {
  (Invoke-RestMethod "$api/workspaces/$id/available-slots?date=$day").data
}

# 1. No bookings: one range covering all operating hours.
Get-FreeRanges $ids.Empty | ConvertTo-Json -Depth 6

# 2. One 10:00-11:00 blocking booking: 08:00-10:00, 11:00-22:00.
Get-FreeRanges $ids.One | ConvertTo-Json -Depth 6

# 3. Blocks 10:00-11:00 and 14:00-16:00: three ranges as in the example.
Get-FreeRanges $ids.Several | ConvertTo-Json -Depth 6

# 4. Adjacent 10:00-11:00 and 11:00-12:00: no gap at 11:00.
Get-FreeRanges $ids.Adjacent | ConvertTo-Json -Depth 6

# 5. Full operating interval reserved: [] and NO_AVAILABLE_RANGES.
Get-FreeRanges $ids.Full | ConvertTo-Json -Depth 6

# 6. UNAVAILABLE: [] and WORKSPACE_UNAVAILABLE.
Get-FreeRanges $ids.Unavailable | ConvertTo-Json -Depth 6

# 7. Archived: expect HTTP 404 WORKSPACE_NOT_FOUND.
Get-FreeRanges $ids.Archived

# 8. Today: no range starts in the past. Before opening, use opening time;
# after closing, expect an empty list. Test OCCUPIED here and on a future day.
try { $zone = [TimeZoneInfo]::FindSystemTimeZoneById("Europe/Kyiv") }
catch { $zone = [TimeZoneInfo]::FindSystemTimeZoneById("FLE Standard Time") }
$today = [TimeZoneInfo]::ConvertTime([DateTimeOffset]::UtcNow, $zone).ToString("yyyy-MM-dd")
Get-FreeRanges $ids.Empty $today | ConvertTo-Json -Depth 6

# 9. Expired unpaid hold as the only booking: full future interval is free,
# even if its database row still says PENDING_PAYMENT.
Get-FreeRanges $ids.ExpiredHold | ConvertTo-Json -Depth 6

# 10. A weekday set to null in the QA schedule: [] and FACILITY_CLOSED.
# Conditional: if no days are closed, do not alter production configuration.
$closedDate = "2026-11-15" # Replace with a future date closed in the QA schedule.
Get-FreeRanges $ids.Empty $closedDate | ConvertTo-Json -Depth 6

# 11. Impossible date: expect HTTP 400 VALIDATION_ERROR.
Get-FreeRanges $ids.Empty "2027-02-30"

# 12. Unknown valid UUID: expect HTTP 404 WORKSPACE_NOT_FOUND.
Get-FreeRanges ([Guid]::NewGuid().ToString())

# 13. Compare one returned range against the existing interval API.
$ranges = Get-FreeRanges $ids.Several
$range = $ranges.availableRanges | Select-Object -First 1
if ($range) {
  $query = "date=$date&startTime=$($range.startTime)&endTime=$($range.endTime)"
  $interval = (Invoke-RestMethod "$api/workspaces/availability?$query").data
  $interval.workspaces | Where-Object { $_.id -eq $ids.Several } |
    Select-Object id, status, available, unavailableReason
}

# 14. Booking/recurring/pricing/payment source and DB contracts remain unchanged:
# this local Git check should produce no output.
git diff --name-only -- prisma src/services/bookings.ts src/services/recurring.ts src/services/payments.ts src/services/liqpay.ts src/routes/bookings.ts src/validation/catalog.ts
# Optional existing protected GET smoke checks on QA ONLY (authentication touches its session).
# $qaHeaders = @{ Authorization = "Bearer REPLACE_WITH_QA_CLIENT_TOKEN" }
# Invoke-RestMethod "$api/bookings/history" -Headers $qaHeaders
# Invoke-RestMethod "$api/bookings/OWN_QA_BOOKING_UUID/payments" -Headers $qaHeaders
```

The API uses the configured facility timezone; the PowerShell today helper above assumes Europe/Kyiv and falls back to Windows FLE Standard Time when needed. Adjust the helper if the QA facility timezone differs. Successful read checks on pre-existing data do not replace QA tests of booking/payment mutations on an isolated database.

SRS v1.2 discrepancies and proposed separate corrections are tracked in [SRS-DISCREPANCIES.md](SRS-DISCREPANCIES.md).

## Booking and lifecycle examples

POST /bookings:

```json
{"workspaceId":"WORKSPACE_UUID","tariffId":"TARIFF_UUID","date":"2026-11-02","startTime":"10:00","endTime":"11:00","confirm":true}
```

201 returns `data.booking` with id/reference, userId, workspaceId/workspaceName, tariffId/tariffName, amount, currency=UAH, date/startTime/endTime/timeZone, startsAt/endsAt (UTC), status=PENDING_PAYMENT, paymentDeadline, cancellationReason=null, version, timestamps and series information.

`paymentStatus` is null before any attempt. `paymentIntegrationAvailable` reports configured LiqPay test checkout or enabled local mock support. `paymentProvider` identifies a saved attempt or the available provider (LIQPAY_TEST preferred when both are enabled). See the payment contracts below.

The owner comes from the authenticated session. Unknown fields such as userId, amount, total, role, paymentStatus or status are rejected. The selected workspace and tariff must still exist in the catalog; the interval must be future, within opening hours and conflict-free. Identity/verification is rechecked in the transaction. Adjacent intervals are allowed.

| Transition | Behavior now |
| --- | --- |
| New client/admin booking -> PENDING_PAYMENT | Implemented; reserves immediately |
| PENDING_PAYMENT -> CANCELLED / PAYMENT_TIMEOUT | Implemented; deadline reached, interval released |
| PENDING_PAYMENT or CONFIRMED -> CANCELLED / ADMINISTRATOR | Implemented administrator action; history retained, notification written |
| CONFIRMED -> COMPLETED | Lifecycle worker applies this after endsAt and writes a notification |
| PENDING_PAYMENT -> CONFIRMED | Verified successful LiqPay test callback, or an explicitly enabled non-production mock attempt |
| CANCELLED or COMPLETED -> active | Forbidden; create a new booking through a new availability check |

By default, the worker runs every second, with an immediate sweep on startup, and safely settles expired holds and ended Confirmed bookings, with one durable notification per transition. Availability ignores an expired hold immediately, even before cleanup. Booking transactions clean up expired holds under the workspace lock before inserting a replacement. History/detail/calendar reads also refresh lifecycle state. Deadlines are fixed at creation and are not extended by editing or retries. Operational workspace status is never automatically changed by booking or expiry.

PATCH /admin/bookings/:id requires the full replacement workspace/date/time plus version and confirm=true. It ignores the booking itself when checking overlaps, preserves owner, price and deadline, and rejects terminal bookings. Moving an already ongoing booking to resolve workspace unavailability preserves its original interval; it is not a general ability to create a past booking.

POST /admin/bookings uses the same creation body plus userId. POST /admin/bookings/:id/cancel uses `{"version":1,"confirm":true}`. Changes write an audit event and durable notification in the same transaction.

## History, calendar and administrator filtering

- GET /bookings/history: optional fromDate, toDate (inclusive local dates), status, page (default 1), pageSize (default 25). Newest booking start first. Returns bookings, total, page, pageSize, and an empty-state message.
- GET /bookings/calendar: optional fromDate/toDate, default current month, maximum 366-day range. Returns fromDate, toDate, ordered current/upcoming PENDING_PAYMENT/CONFIRMED entries and empty-state message. Use explicit ranges for day/week/month navigation.
- GET /bookings/:id: full owned booking and recurring metadata; another client's ID returns 404.
- GET /admin/bookings: filters above plus userId, workspaceId and reference (UUID). Default fromDate is 30 days ago; sort by booking start ascending. To include older history, supply fromDate.
- GET /notifications: page/pageSize; newest first, with event/message/bookingId/readAt. POST /notifications/:id/read with {} is idempotent and cannot acknowledge another client's notification.

Only administrators can see other clients' booking data. No notification emails, native push messages or frontend notification widgets are claimed; the durable notification API is the implemented channel. Poll it while the client's app is active.

## Atomic Unavailable workflow

1. GET /admin/workspaces/:id/affected-bookings. It returns the current workspace/version and every current/upcoming active booking with free alternative workspaces for the same interval.
2. Collect an explicit CANCEL or REASSIGN decision for each booking. If alternatives became stale, refresh and choose again.
3. Submit one PATCH /admin/workspaces/:id/status with a new Idempotency-Key:

```json
{
  "version":3,
  "status":"UNAVAILABLE",
  "confirm":true,
  "resolutions":[
    {"bookingId":"FIRST_BOOKING_UUID","action":"REASSIGN","workspaceId":"ALTERNATIVE_UUID"},
    {"bookingId":"SECOND_BOOKING_UUID","action":"CANCEL"}
  ]
}
```

If any booking is missing, extra, duplicated or cannot be reassigned, nothing from this requested operation is saved. UNRESOLVED_BOOKINGS includes affected records and suggestions. A valid transaction moves/cancels every affected booking, sets Unavailable, records the root status action plus per-booking audit events, and notifies each affected client. Cancellation releases the interval and preserves history; refunds remain outside WorkStudio. Setting FREE or OCCUPIED requires version and status but no booking resolutions, and never changes existing bookings.

## Recurring bookings

POST /bookings/recurring/preview:

```json
{
  "workspaceId":"WORKSPACE_UUID","tariffId":"TARIFF_UUID",
  "fromDate":"2026-11-02","toDate":"2026-11-13",
  "weekdays":[1,3,5],"startTime":"10:00","endTime":"11:00"
}
```

Weekdays are Monday=1 through Sunday=7. Preview creates no hold. It returns canCreate, proposed occurrences, conflicts and alternative workspaces, totalAmount, currency, confirmationRequired and reservationCreated=false.

If conflicts exist, change the settings or explicitly accept an alternative for every conflicting date. Example additions:

```json
{"alternatives":[{"date":"2026-11-04","workspaceId":"ALTERNATIVE_UUID"}],"confirm":true}
```

Submit the full input plus accepted alternatives and confirm=true to POST /bookings/recurring. The server rechecks every date/workspace inside one transaction; it never automatically accepts a suggested alternative. Any conflict returns 409 RECURRING_CONFLICT with dates/options and creates no series/occurrences. Success returns series, all occurrences, totalAmount and UAH. Each occurrence has its own booking/reference/price snapshot and the same initial hold deadline, appears in history/calendar, and starts Pending Payment. Pay occurrences individually through LiqPay test checkout or the local mock endpoint; series-wide payment and automatic confirmation are not implemented.

## Catalog and booking error codes

| HTTP | Codes / meaning |
| --- | --- |
| 400 | VALIDATION_ERROR, INVALID_INTERVAL, INVALID_LOCAL_TIME, OUTSIDE_OPENING_HOURS, BOOKING_IN_PAST, DATE_IN_PAST, DATE_OUT_OF_RANGE, INVALID_PERIOD, INVALID_ALTERNATIVE_DATE, RECURRENCE_LIMIT, NO_OCCURRENCES, CONFIRMATION_REQUIRED, INVALID_REASSIGNMENT, UNEXPECTED_RESOLUTIONS |
| 401 | Existing UNAUTHENTICATED / INVALID_CREDENTIALS behavior |
| 403 | FORBIDDEN, EMAIL_NOT_VERIFIED |
| 404 | WORKSPACE_NOT_FOUND, TARIFF_NOT_FOUND, BOOKING_NOT_FOUND, CLIENT_NOT_FOUND, NOTIFICATION_NOT_FOUND |
| 409 | NAME_ALREADY_EXISTS, BOOKING_CONFLICT, WORKSPACE_UNAVAILABLE, WORKSPACE_OCCUPIED_NOW, VERSION_CONFLICT, IDEMPOTENCY_KEY_REUSED, WORKSPACE_HAS_BOOKINGS, UNRESOLVED_BOOKINGS, RECURRING_CONFLICT, BOOKING_TERMINAL, RESOURCE_IN_USE, TARIFF_HAS_PAYMENTS, BOOKING_CHANGED |
| 413/415/429 | Existing JSON-size, media-type and rate-limit errors |
| 503 | RESOURCE_BUSY with Retry-After; health retains DATABASE_UNAVAILABLE |

A missing/malformed Idempotency-Key is a 400 validation error. Availability uses the unavailableReason values WORKSPACE_UNAVAILABLE, WORKSPACE_OCCUPIED_NOW, BOOKING_CONFLICT, FACILITY_CLOSED or INTERVAL_IN_PAST rather than failing the entire catalog query for an unavailable individual desk.

## Mock payments

Mock payments are an explicit educational/demo substitute for the SRS LiqPay flow. They do not contact LiqPay, accept card data, transfer money, or establish real payment evidence.

Set `MOCK_PAYMENTS_ENABLED=true` in the private .env and restart the server. The default is false. The mutation route is mounted only in development/test; production configuration with this flag enabled fails startup. Production cannot use mock payments. Payment-history reads remain available regardless of this flag.

### Simulate an attempt

`POST /api/bookings/:id/mock-payments`

Requires an active **email-verified Client** session, ownership of the booking, JSON content type, and `Idempotency-Key: UUID`.

```http
POST /api/bookings/BOOKING_UUID/mock-payments
Authorization: Bearer CLIENT_TOKEN
Content-Type: application/json
Idempotency-Key: 9d9a8210-499d-4430-9a9a-5b8127a00591

{"scenario":"success"}
```

Use `{"scenario":"failure"}` to simulate a declined attempt. Scenario is a mock-provider instruction; the server provider produces the stored result. Unknown fields are rejected. Never send amount, currency, userId, tariffId, status, card details or a provider transaction identifier. Amount/tariff/owner come from the saved booking, even after a tariff price change or logical deletion.

200 for a simulated success:

```json
{
  "data": {
    "payment": {
      "id": "PAYMENT_UUID",
      "bookingId": "BOOKING_UUID",
      "tariffId": "TARIFF_UUID",
      "amount": "150.00",
      "currency": "UAH",
      "provider": "MOCK",
      "providerReference": "SERVER_GENERATED_UUID",
      "providerPaymentId": null,
      "reconciliationRequired": false,
      "status": "SUCCEEDED",
      "createdAt": "2026-10-30T10:00:00.000Z",
      "completedAt": "2026-10-30T10:00:00.010Z"
    },
    "booking": {"id":"BOOKING_UUID","status":"CONFIRMED"}
  }
}
```

For failure, payment.status is FAILED and booking.status is PENDING_PAYMENT. Both results return HTTP 200 because the simulation completed; use payment.status to display success/failure. A failed attempt leaves the hold, price and original deadline unchanged. Retry with a **new** operation key before that deadline.

An eligible booking is owned by the caller, PENDING_PAYMENT, before its original paymentDeadline, and has not ended. Expired, Cancelled, Completed or already Confirmed bookings reject **new** attempts. Another owner's reference returns 404. A successful attempt saves the payment result, changes the booking to CONFIRMED, increments its version, and creates PAYMENT_SUCCEEDED notification in one transaction. Failure stores FAILED and creates PAYMENT_FAILED without modifying the booking/version. An initial PENDING payment record is finalized inside the same transaction; partially applied mock results are rolled back.

Reuse the same key for a network retry of the **same booking and scenario**. Simultaneous identical requests return the same original result and create one payment/notification. A key is scoped to the authenticated client across payment requests; changing booking or scenario with that key returns 409 IDEMPOTENCY_KEY_REUSED. A new key against a paid booking returns 409 BOOKING_NOT_PAYABLE. Even if the booking was later cancelled/completed, replay returns the original attempt result without restoring or modifying it. The response's booking status describes the original attempt: GET the booking afterward for its current state/version.

Concurrent distinct success attempts have at most one winner. Payment, expiry, booking edits/cancellation and workspace reassignment serialize under the existing workspace locks; eligibility is checked after waiting. A database unique index independently permits only one successful payment per booking. Cancellation never erases payment evidence or changes SUCCEEDED to FAILED. Refunds are outside this mock implementation.

### Payment history and booking fields

`GET /api/bookings/:id/payments` requires a Client session and returns only the caller's owned booking attempts, newest first:

```json
{"data":{"payments":[{"id":"PAYMENT_UUID","bookingId":"BOOKING_UUID","tariffId":"TARIFF_UUID","amount":"150.00","currency":"UAH","provider":"MOCK","providerReference":"SERVER_GENERATED_UUID","status":"FAILED","createdAt":"2026-10-30T10:00:00.000Z","completedAt":"2026-10-30T10:00:00.010Z"}]}}
```

No attempts returns an empty array. Raw request hashes and idempotency keys are never exposed.

Booking detail, history, calendar, and administrator responses expose:

- `paymentStatus`: null when no attempt exists; otherwise PENDING, SUCCEEDED, REQUIRES_REVIEW or FAILED (unresolved attempts first, then successful payment, then review/failure history). Failed attempts can be retried; a Cancelled/Completed booking can retain SUCCEEDED history.
- `paymentIntegrationAvailable`: whether sandbox LiqPay is configured or local mock operations are enabled.
- `paymentProvider`: provider of the selected recorded attempt, otherwise LIQPAY_TEST when configured, MOCK when enabled, or null.

These fields supplement the existing contract; booking status and payment status are separate. A payment can succeed while the booking is subsequently cancelled by an administrator. No automatic refund or real payment receipt is produced.

Each recurring occurrence is a separate booking with its own amount/deadline and payment attempts. Pay each occurrence ID separately with its own key. There is no series-wide charge or automatic confirmation of other occurrences. One failed/expired occurrence does not change paid occurrences.

### Payment errors

| HTTP | Code | Meaning / client action |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | Invalid scenario, unknown fields, or missing/malformed UUID key |
| 401 | UNAUTHENTICATED | Sign in again |
| 403 | FORBIDDEN / EMAIL_NOT_VERIFIED | Client role and verified email required |
| 404 | NOT_FOUND | Mock mutation disabled or unavailable |
| 404 | BOOKING_NOT_FOUND | Unknown booking or another client's reference |
| 409 | PAYMENT_WINDOW_EXPIRED | Hold cancelled with PAYMENT_TIMEOUT; create a new booking |
| 409 | BOOKING_NOT_PAYABLE | Booking is no longer eligible; GET current status |
| 409 | IDEMPOTENCY_KEY_REUSED | Use a new key for a genuinely different attempt |
| 409 | BOOKING_CHANGED | Workspace moved during the request; refresh and retry |
| 503 | RESOURCE_BUSY | Retry the same request/key after Retry-After |

## LiqPay test checkout (TC-11)

This is the official **test-key hosted-checkout protocol**, distinct from the local mock endpoint. No live-payment mode is provided. Obtain a merchant account and its **sandbox public/private key pair** from LiqPay. Both keys must begin with `sandbox_`; a live key, missing credentials or invalid public URLs yields 503 for payment operations, without preventing startup or health checks.

Sources reviewed on 2026-11-01: [checkout](https://www.liqpay.ua/doc/api/internet_acquiring/checkout), [callback](https://www.liqpay.ua/doc/api/callback), [test keys/cards](https://www.liqpay.ua/uk/doc/api/testing). The current specification uses **version 7** and `base64(SHA3-256(private_key + data + private_key))`, with the binary digest. Older SHA-1/version-3 snippets remain on the official pages; this implementation follows the current prose and v7 signature example, with no automatic downgrade.

### Configuration and initiation

Configure LIQPAY_TEST_ENABLED=true, LIQPAY_PUBLIC_KEY and LIQPAY_PRIVATE_KEY. PUBLIC_API_URL must be a public HTTPS API origin; it determines the callback address. Optional LIQPAY_RESULT_URL is an HTTPS frontend return page without credentials, query or fragment. The return page is navigation only, never evidence that payment succeeded. Keep private keys and complete signed checkout/callback data out of logs, Git, storage and analytics.

`POST /api/bookings/:id/payments/liqpay` requires a verified Client Bearer token, an owned eligible PENDING_PAYMENT booking, an empty JSON object, and a UUID Idempotency-Key:

```http
POST /api/bookings/BOOKING_UUID/payments/liqpay
Authorization: Bearer CLIENT_TOKEN
Idempotency-Key: 359b80f0-07cf-43b3-9e56-0e096d493071
Content-Type: application/json

{}
```

200:

```json
{
  "data": {
    "payment": {
      "id":"PAYMENT_UUID","bookingId":"BOOKING_UUID","tariffId":"TARIFF_UUID",
      "provider":"LIQPAY_TEST","providerReference":null,"providerPaymentId":null,
      "amount":"150.25","currency":"UAH","status":"PENDING",
      "reconciliationRequired":false,"createdAt":"2026-11-01T10:00:00.000Z","completedAt":null
    },
    "booking":{"id":"BOOKING_UUID","status":"PENDING_PAYMENT"},
    "checkout":{
      "url":"https://www.liqpay.ua/api/3/checkout",
      "method":"POST",
      "fields":{"data":"BASE64_JSON","signature":"BASE64_SHA3_256"}
    }
  }
}
```

Submit the two returned fields as an HTML form POST (`application/x-www-form-urlencoded`) to checkout.url, opening LiqPay's hosted page. React/Android must use a browser/hosted checkout flow, not submit card details to WorkStudio. Form encoding must preserve base64 plus signs, slashes and padding; use a form encoder, not string concatenation.

The signed data contains the saved booking amount/currency, action=pay, version=7, the sandbox public key, order_id=`workstudio_PAYMENT_UUID`, server_url, optional result_url, language=uk, and the original payment deadline as UTC expired_date. No customer/card data or private key is included. The backend does not call the external checkout during initiation and does not claim provider acceptance at this point.

Same key/booking/provider returns the same pending attempt and checkout fields. A different key cannot create another pending LiqPay checkout for that booking (409 PAYMENT_ATTEMPT_PENDING). A failed finalized attempt can be retried with a new key before the original deadline. A finished attempt's key cannot reopen checkout. Reusing a key for another booking/provider returns IDEMPOTENCY_KEY_REUSED. Persist only the operation key/payment ID needed for retries, not signed checkout data. Do not rotate merchant keys while attempts are unresolved; saved public key/URLs are immutable, and a changed public key returns PAYMENT_CONFIGURATION_CHANGED.

Each recurring occurrence is paid separately using its booking ID and snapshotted price. No aggregate series charge or automatic confirmation is performed. Pending LiqPay attempts prevent a competing local mock confirmation.

### Callback contract

`POST /api/payments/liqpay/callback` is the only form-encoded API exception. LiqPay sends exactly `data` and `signature`. It uses cryptographic authentication, not a user Bearer token. Requests are bounded to 64 KB/two form parameters, data to 48,000 characters, and 600 requests/minute per IP. JSON callback bodies are rejected.

The server verifies the signature over the exact base64 data using constant-time comparison **before** decoding payment fields. It then checks v7/pay, sandbox merchant, saved attempt/order reference, provider payment ID, amount, UAH currency, tariff, owner and booking. Unknown fields (including card/customer tokens) are discarded. Only the payload hash, payment reference, provider status/transaction ID, receipt time and processing disposition are retained in append-only PaymentCallback records. No full signed payload is stored or logged.

After transaction commit, valid matched callbacks receive `200 {"data":{"received":true}}`. The response also acknowledges valid results requiring manual review; it does not imply booking confirmation.

| Verified provider result | Payment and booking behavior |
| --- | --- |
| success; booking still payable | Payment SUCCEEDED and booking CONFIRMED atomically; increment booking version; one PAYMENT_SUCCEEDED notification |
| error, failure or reversed while attempt pending | Payment FAILED; booking unchanged; one PAYMENT_FAILED notification; eligible new-key retry before the same deadline |
| Documented processing/authentication-wait statuses (including 3ds_verify) | Payment stays PENDING; no confirmation/deadline extension |
| success after timeout, cancellation, completion or loss of eligibility | Payment REQUIRES_REVIEW; booking remains terminal/unchanged; no successful-payment notification |
| Unknown status, including an unsupported legacy status | REQUIRES_REVIEW; no invented success |
| Identical callback again | Original record reused; no repeated confirmation/notification |
| Same terminal result with different delivery metadata | IGNORED callback record; completed payment unchanged |
| Contradictory result after a terminal payment (e.g. success after FAILED or reversed after SUCCEEDED) | Completed payment remains immutable; append REQUIRES_REVIEW observation; notify once per attempt |

Workspace/booking locks serialize callbacks with expiry, administrator changes, initiation and other payment requests. Eligibility is checked using database time. Database constraints independently prevent duplicate successful payments, competing pending checkouts and terminal booking resurrection. A deadline crossing during processing rolls back the incomplete transaction and returns 503 RESOURCE_BUSY; replay the same callback.

An unpaid booking still expires to CANCELLED/PAYMENT_TIMEOUT even if no callback arrives. An unresolved provider attempt can remain PENDING in payment history; absence of a provider result is not fabricated into failure.

### Reconciliation and history

The existing `GET /api/bookings/:id/payments` remains private to the owner. It additionally returns providerPaymentId and reconciliationRequired. The latter is true for REQUIRES_REVIEW payments or any contradictory callback requiring review; a historical FAILED or SUCCEEDED payment can therefore require review without changing its immutable financial result. Booking views expose PENDING/SUCCEEDED/REQUIRES_REVIEW/FAILED, and choose an unresolved attempt first, then a success, then review/failure history.

A reviewer compares the saved provider transaction/order IDs and callback metadata with the merchant dashboard. No automatic refund, manual financial-resolution API, live charge, status-query polling or signed-callback replay tool is supplied. Resolve the discrepancy operationally; never edit immutable history or reopen a released interval. If the user still needs a reservation, create a new booking through current availability checks. Initiation is blocked while an attempt/observation requires review.

| HTTP | Additional code / behavior |
| --- | --- |
| 400 | INVALID_PAYMENT_SIGNATURE, INVALID_PAYMENT_CALLBACK, PAYMENT_REFERENCE_MISMATCH; invalid proof/fields, no payment or booking mutation |
| 401/403 | Initiation uses normal UNAUTHENTICATED, FORBIDDEN, EMAIL_NOT_VERIFIED |
| 404 | PAYMENT_NOT_FOUND for a signed unknown attempt; initiation conceals other clients' bookings as BOOKING_NOT_FOUND |
| 409 | PAYMENT_ATTEMPT_PENDING, PAYMENT_ATTEMPT_FINISHED, PAYMENT_REQUIRES_REVIEW, PAYMENT_CONFIGURATION_CHANGED, PAYMENT_REFERENCE_MISMATCH, IDEMPOTENCY_KEY_REUSED, BOOKING_NOT_PAYABLE, PAYMENT_WINDOW_EXPIRED, BOOKING_CHANGED |
| 413/415/429 | Oversized/excess form parameters, wrong media type, or callback IP limit |
| 503 | PAYMENTS_DISABLED / PAYMENTS_NOT_CONFIGURED; other API functions stay available |
| 503 | RESOURCE_BUSY with Retry-After: retry the same initiation key or callback payload |

### QA procedure for TC-11

1. Apply migrations to the intended deployment database before deploying the updated application. Keep MOCK_PAYMENTS_ENABLED=false on Render.
2. Register a LiqPay merchant and configure its actual sandbox keys, LIQPAY_TEST_ENABLED=true, and PUBLIC_API_URL=https://workstudio-api.onrender.com. Use a reachable public HTTPS callback; localhost cannot receive provider callbacks.
3. Register/verify/login a client, choose a tariff and create a future booking. In preview email mode, use the returned confirmation link; no email is delivered.
4. Initiate checkout and submit the returned fields to LiqPay. Enter only LiqPay's documented test-card details **on its hosted page**.
5. After checkout, GET the booking/payment history until the signed provider callback is processed. Confirm amount, provider ID and status; the frontend return URL alone must never mark it paid.
6. Repeat with LiqPay's failure test case. The booking stays Pending Payment until retry success or original expiry. Exercise duplicate delivery, concurrent callbacks and late-result review in the offline suite without exposing a real private key.
7. Record the real sandbox result/schema for the merchant account. Automated tests use generated test-double keys and signed fixtures, not merchant transactions; they do not verify hosted checkout, callback delivery, merchant activation or availability.

## TC-08: sessions and frontend responsibilities

Backend behavior is complete: successful login creates a database-backed JWT session; wrong credentials return generic 401 INVALID_CREDENTIALS; protected endpoints validate JWT signature/expiry, stored absolute expiry, inactivity timeout and logout invalidation. Invalid/expired sessions return `401 {"error":{"code":"UNAUTHENTICATED",...}}`, with WWW-Authenticate: Bearer and **no HTTP redirect**. A valid Client calling an administrator operation receives 403 FORBIDDEN; an Administrator is permitted.

The inspected React code remains a demo: AuthPage calls a local onLogin handler without authenticating; App stores ws-demo-user in localStorage and exposes /admin without a role guard; services/api.ts throws generic errors and has no central 401 handler. TC-08's expired-session navigation is therefore **frontend work required**, not a backend redirect.

Frontend implementation contract:

- Authenticate with POST /auth/login; attach the returned Bearer token to protected requests. Load /auth/me (or /admin/session for the administrator app) on restoration; do not trust local role assertions.
- Centralize protected-request 401 handling: clear token/user/private cached state, stop polling, discard the failed action, and navigate once to /login with history replacement. Preserve only a validated internal return path if desired. Do not automatically replay a mutation after signing in.
- A 401 INVALID_CREDENTIALS from the login form displays the generic error on that form; it should not trigger a navigation loop.
- A protected-request 403 keeps the authenticated session and displays permission/verification guidance. Do not treat it as expired authentication.
- Guard administrator routes during initial loading and subsequent navigation; unauthenticated users go to /login and non-administrators see access denied. Server-side RBAC remains authoritative.
- Handle logout through POST /auth/logout and clear local state. Optional expiry timers improve UX; every server 401 still requires the central handler.

QA can test with a separate demonstration instance using short SESSION_TTL_MINUTES/SESSION_IDLE_MINUTES, then leave an administrator inactive and perform a protected action. Verify the API's 401 JSON first and navigation after frontend integration. Never change shared deployment timeouts just to run a test without coordinating with the team. Offline tests cover expired JWTs, valid JWTs with expired database sessions, idle timeout, logout, generic login errors, 401 without Location, and role 403/administrator success.

## Remaining integration scope

Live payments, refunds, automatic status reconciliation/polling, meeting rooms, client analytics, Google integrations and native/email booking notifications remain outside this implementation. Core durable notifications now include PAYMENT_REQUIRES_REVIEW. Email previews do not prove inbox ownership and are for the university demonstration, not real customer verification.

For Render configuration and deployment limitations, see [README](../README.md). Runnable requests are in [requests.http](requests.http).

## Temporary workspace occupancy and hourly pricing

All occupancy endpoints require an active Administrator Bearer session. POST and DELETE require a UUID Idempotency-Key. DELETE sends an empty JSON object. No client booking or payment is created.

| Method | Path | Result |
| --- | --- | --- |
| GET | /api/admin/workspaces/:id/occupancies | 200 data.occupancies: uncancelled intervals ending in the future, ordered by start |
| POST | /api/admin/workspaces/:id/occupancies | 201 data.occupancy; body date/startTime/endTime |
| DELETE | /api/admin/workspaces/:id/occupancies/:occupancyId | 200 data.occupancy with cancelledAt; only the interval on that workspace is cancelled |

Example POST body: {"date":"2027-01-15","startTime":"10:00","endTime":"11:30"}. An occupancy contains id, workspaceId, UTC startsAt/endsAt, createdAt and nullable cancelledAt. Dates use the configured facility timezone (Europe/Kyiv by default). Times must be 30-minute aligned, future, positive and inside configured opening hours (default 08:00-22:00). GET excludes ended intervals immediately. A past end is expiry; there is no separate stored expiry status or payment deadline.

Creation locks the workspace and checks bookings, active payment holds and occupancy. Database guards enforce booking/occupancy cross-table conflicts; an exclusion constraint also protects occupancy overlaps. Concurrent overlapping requests have at most one winner. Cancellation uses the same workspace lock. Both writes use the existing idempotency/audit transaction. A 400 INVALID_OCCUPANCY_INTERVAL indicates time-step validation; other interval/opening-hours errors retain existing codes. 401/403 deny anonymous/non-admin requests; 404 WORKSPACE_NOT_FOUND or OCCUPANCY_NOT_FOUND handles missing resources; 409 OCCUPANCY_CONFLICT/BOOKING_CONFLICT handles conflicts; 503 RESOURCE_BUSY is retryable using the same key.

The catalog derives Occupied for an interval including now. Availability and available-slots also check future occupancy intervals; booking and recurring conflict checks use the same source. Public responses expose no occupancy actor/customer data. Expiry requires no worker tick. Free does not cancel an interval; use DELETE. Unavailable remains an independent override. Legacy indefinite Occupied status writes remain backward compatible; the updated map uses timed occupancy instead.

For new reservations, amount = current selected tariff.price * durationHours. Duration must be a positive whole number of hours. Fractional duration returns 400 INVALID_BOOKING_DURATION for single and recurring requests (including preview). Starts need not be aligned to whole clock hours. Recurring totals sum occurrence amounts. Clients must not send amount, currency, unit or payment status. Tariff CRUD remains name/price plus version for updates, and labels now mean UAH/hour. Existing booking/payment snapshots are not migrated or recalculated; existing unpaid fractional-duration bookings can still be paid at their saved amount. Administrator replacement intervals must be whole-hour but retain the saved price. LiqPay initiation and callbacks are unchanged and use saved amounts.

QA: run npm test to migrate a fresh isolated database and exercise occupancy races, expiry/cancellation, recurring conflicts, hourly amounts and signed checkout data. Never seed shared Neon for verification. Shared deployments require manual npm run db:migrate before the new application starts. Update web/Android together and manually check map expiry/refresh, an occupancy ending on a half hour, fractional-duration errors and historical checkout amounts.

## Edit own profile

PATCH /api/auth/me requires the same active Bearer session as GET /api/auth/me. Both Client and Administrator accounts can edit their own profile; email verification is not required for profile editing. Identity is taken exclusively from the authenticated session.

Request (both fields are required):

```http
PATCH /api/auth/me
Authorization: Bearer YOUR_ACCESS_TOKEN
Content-Type: application/json

{"name":"Ivan Petrenko","phone":"+380 50 000 00 00"}
```

HTTP 200:

```json
{"data":{"user":{"id":"USER_UUID","name":"Ivan Petrenko","email":"ivan@example.com","role":"CLIENT","emailVerifiedAt":null,"phone":"+380 50 000 00 00","createdAt":"2026-12-01T10:00:00.000Z"}}}
```

Name uses registration validation: trimmed, 1-100 characters. Phone is required but nullable; a non-null value is trimmed and must be 8-20 characters using digits, spaces, parentheses, hyphens and an optional leading +, with at least one digit. This is format validation, not phone ownership verification. Send {"name":"Ivan Petrenko","phone":null} to remove the saved phone. Omission is invalid. No other fields are accepted: email, role, password, userId and account verification state cannot be changed here. Unknown fields or invalid values return 400 VALIDATION_ERROR with field details; missing/invalid/expired/revoked sessions return 401 UNAUTHENTICATED. Standard JSON content-type and rate-limit rules still apply. Invalid updates do not partially change the profile.

GET /api/auth/me includes phone, null for accounts without one. Existing fields/endpoints/roles are preserved, including createdAt. The shared safe serializer also adds phone to the authenticated administrator session check and self registration/login responses. No password hashes or private session fields are returned. Existing tokens remain usable; editing does not change email verification or invalidate other sessions. Web and Android should treat phone as optional/nullable when connecting to older deployments.

### Manual migration and Render deployment

Migration: 20261202000000_user_phone. It only adds nullable TEXT User.phone and does not backfill, reprice, delete or recreate accounts. Existing records receive null. No environment variable or new dependency is required.

The existing package script db:migrate is prisma migrate deploy, suitable for production migrations. After reviewing/committing through the team's normal workflow, use the revision containing both code and migration. With backend/ as Render's root directory, retain the existing build command npm ci && npm run build and start command npm start. Before starting the updated backend, run these manually in the intended environment using its configured DATABASE_URL (never paste credentials into documentation):

```sh
npm run db:status
npm run db:migrate
npm run db:status
```

Use Render's pre-deploy command npm run db:migrate when available, or its Shell/approved release job before manually deploying the reviewed revision. For services rooted at the repository root, prefix commands with cd backend. Adding the column before deployment is backward compatible with the older backend. Do not start the new generated Prisma client before this migration: User queries selecting phone will fail if the column is missing. Do not use migrate dev, migrate reset or db push in production. No production migration/deployment is performed by these repository edits.

After deployment, confirm /api/health, sign in, GET /auth/me and check phone is present/null. Exercise PATCH and null removal with an authorized QA account on an isolated environment before modifying real profiles. npm test creates/migrates/removes only a fresh isolated database and covers profile validation, persistence, ownership, administrator behavior and session expiry/revocation alongside booking/payment regressions.
