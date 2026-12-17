# Architecture

## Live operations

The Vite PWA polls the API every four seconds by default. A successful mutation invalidates staff queries or updates the patient record immediately. Requests use JSON and return a correlation ID. A failed refresh labels visible patient information as last known and disables mutations. The static service worker caches immutable assets and a separate offline page. Patient and staff data always go to the API.

AWS CloudFront reads the static site from a private S3 origin using OAC. API Gateway forwards the REST API to Lambda. Browser staff authentication uses the Cognito authorization code flow with PKCE and server-side ID token validation against the pool and app client. An admin-created user gets a `staff` or `admin` group and a `custom:facility_id`. The local server reuses API handlers with loopback-only signed development sessions. Build and account access are configured outside the code.

## DynamoDB data

| Partition             | Sort key       | Contents                                                                                                                          |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `FACILITY#pinebridge` | `STATE`        | Revision, token sequence, facility, departments, doctors, zones, seats, weather                                                   |
| `FACILITY#pinebridge` | `TOKEN#<uuid>` | Operational record, hashed private credential, idempotency fingerprint, seat list, forecast, occupancy counters and notifications |
| `FACILITY#pinebridge` | `AUDIT#<uuid>` | Staff actor, action, related entity and timestamp                                                                                 |

The repository reads one partition with strongly consistent Query pages. Revision reads before and after the query detect interleaved writes, including across pagination. The design uses no table scans or secondary indexes. A revision-conditional transaction writes only changed rows, using the state marker as the concurrency guard. A conflicted request reloads state and retries with bounded jitter. The check-in sequence advances in the same transaction as insertion. A unique UUID derives from the client idempotency key and an independent 256-bit random session credential scoped to the facility. The API stores a hash of that credential and an input fingerprint. Identical retries return the same persisted token.

An occupied seat maps to one token. A token's seat IDs, reservation status, and the matching zone inventory commit together. Calling a patient sets the doctor's current token in the same commit. Queue transitions validate current state before applying side effects. The consultation start releases waiting seats and the completion operation also checks for any remaining hold and frees the doctor.

The compact demo supports 48 active tokens, 250 retained tokens, 60 seats, 20 zones, 35 notifications per token, and 150 retained audit records. The write path can update at most all 48 active tokens plus one revision marker, a bounded retention batch, and staff audit changes. EventBridge runs once a minute and expires unconfirmed seats, restores eligibility after delays, creates deduplicated return reminders, refreshes weather when due, and removes retained records in bounded batches. The weather snapshot is retained with source, observation and fetch timestamps. Manual winter operation stays available through weather failures. Because demo analytics use retained records, cleaning expired data also reduces the analytics history.

A larger installation would separate reads for turn lookup, active queues, and archived analytics. Per-department scheduling revisions and per-seat/doctor conditions would reduce write contention. Shared facility resources would still need cross-department coordination. Production would need a tested migration, monitoring for failed jobs, stronger account controls and privacy review.

## Simulation

The experiment generates one seeded workload and reuses it for all three policies. Arrivals, service durations, doctor interruptions, group sizes, accessibility, sheltered alternatives and late-return behavior are held fixed. The physical baseline stays on site with FIFO seating. The virtual baseline provides an initial return estimate with FIFO seating. WarmWait applies its shared schedule and seating order. The same actual visit service durations and capacity apply across policies. See [test evidence and methodology](TESTING.md).
